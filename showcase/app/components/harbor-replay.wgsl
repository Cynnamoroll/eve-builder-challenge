// PlaytestForge — Harbor Guild Interactive Playmat Flow Overlay (vgpu WGSL)
// Renders premultiplied-alpha animated water caustics, brass compass rose, and live
// Engine -> Played Card -> Coin Refund / Cargo Surge ribbons over the dusk harbor playmat.

struct Params {
  resolution_time: vec4f,   // xy = canvas px, z = elapsed seconds (0 under reduced motion), w = reducedMotion (0/1)
  p1_p2_cargo_coin: vec4f,  // x = p1Cargo/12, y = p2Cargo/12, z = activeCoin/10, w = selectedStepNorm (0..1)
  flow_metrics: vec4f,      // x = refundIntensity (0..1), y = cargoBurst (0..1), z = drawBurst (0..1), w = engineActive (0..1)
  accent_pointer: vec4f,    // x = guildIndex (0 smuggler, 1 merchant, 2 dockwarden), y = isPatched (0/1), z = pointerU, w = pointerV
}

@group(0) @binding(0) var<uniform> u: Params;

fn guild_glow(idx: f32) -> vec3f {
  if (idx < 0.5) {
    return vec3f(0.95, 0.48, 0.25); // Smuggler Lantern Amber-Crimson
  }
  if (idx < 1.5) {
    return vec3f(0.96, 0.76, 0.28); // Merchant Harbor Gold
  }
  return vec3f(0.20, 0.78, 0.72);   // Dockwarden Sea-Glass Teal
}

fn seg_dist(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
  return length(pa - ba * h);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let res = max(u.resolution_time.xy, vec2f(1.0, 1.0));
  let aspect = res.x / res.y;
  let t = u.resolution_time.z * (1.0 - u.resolution_time.w);

  // Confine GPU lighting gracefully inside the quiet central water lane (x: 14%-86%, y: 10%-90%)
  let mask_x = smoothstep(0.11, 0.20, uv.x) * smoothstep(0.89, 0.80, uv.x);
  let mask_y = smoothstep(0.08, 0.16, uv.y) * smoothstep(0.92, 0.84, uv.y);
  let basin_mask = mask_x * mask_y;

  let accent = guild_glow(u.accent_pointer.x);
  let brass = vec3f(0.95, 0.76, 0.34);
  let teal = vec3f(0.20, 0.78, 0.68);

  var glow_rgb = vec3f(0.0);
  var alpha = 0.0;

  // Gentle animated twilight water caustics in the central channel
  let w1 = sin(uv.x * 28.0 + uv.y * 9.0 - t * 1.25);
  let w2 = cos(uv.x * 21.0 - uv.y * 13.0 + t * 0.90);
  let caustic = smoothstep(0.68, 0.99, (w1 * 0.55 + w2 * 0.45) * 0.5 + 0.5) * basin_mask;
  glow_rgb += vec3f(0.42, 0.68, 0.74) * caustic * 0.14;
  alpha += caustic * 0.12;

  // Faint brass compass rose centered behind the selected card in the lane
  let focus_x = mix(0.26, 0.74, clamp(u.p1_p2_cargo_coin.w, 0.0, 1.0));
  let focus = vec2f(focus_x, 0.52);
  let cp = vec2f((uv.x - focus.x) * aspect, uv.y - focus.y);
  let r = length(cp);
  let ring1 = exp(-150.0 * pow(abs(r - 0.26), 2.0)) * basin_mask;
  let ring2 = exp(-100.0 * pow(abs(r - 0.44), 2.0)) * basin_mask;
  let ring_a = ring1 * 0.28 + ring2 * 0.12;
  glow_rgb += brass * ring_a;
  alpha += ring_a * 0.85;

  // Dynamic Engine Dock -> Active Card -> Cargo/Coin Hold flow ribbons
  let engine_pt = vec2f(0.17, 0.78);
  let card_pt = vec2f(focus_x, 0.50);
  let cargo_pt = vec2f(0.83, 0.78);

  let mid1 = vec2f(mix(engine_pt.x, card_pt.x, 0.48), 0.22 + 0.04 * sin(t * 1.5));
  let mid2 = vec2f(mix(card_pt.x, cargo_pt.x, 0.52), 0.24 - 0.04 * cos(t * 1.7));

  let d_eng = min(seg_dist(uv, engine_pt, mid1), seg_dist(uv, mid1, card_pt));
  let d_crg = min(seg_dist(uv, card_pt, mid2), seg_dist(uv, mid2, cargo_pt));

  let eng_power = (0.30 + 0.52 * u.flow_metrics.w + 0.45 * u.flow_metrics.x) * basin_mask;
  let crg_power = (0.26 + 0.60 * u.flow_metrics.y + 0.28 * u.flow_metrics.z) * basin_mask;

  let pulse1 = 0.74 + 0.26 * sin(uv.x * 26.0 - t * 4.2);
  let pulse2 = 0.74 + 0.26 * sin(uv.x * 22.0 - t * 4.8 + 1.1);

  let arc_eng = exp(-78.0 * d_eng) * eng_power * pulse1;
  let arc_crg = exp(-72.0 * d_crg) * crg_power * pulse2;

  let eng_col = mix(accent, brass, 0.58);
  let crg_col = mix(accent, teal, u.accent_pointer.y * 0.55 + 0.40);

  glow_rgb += eng_col * arc_eng * 0.78;
  glow_rgb += crg_col * arc_crg * 0.74;
  alpha += (arc_eng + arc_crg) * 0.62;

  // Traveling coin-refund lantern spark from Engine to Card
  let p_spark = fract(t * 0.52);
  let spark_xy = mix(mix(engine_pt, mid1, p_spark), mix(mid1, card_pt, p_spark), p_spark);
  let d_spark = length(vec2f((uv.x - spark_xy.x) * aspect, uv.y - spark_xy.y));
  let spark = exp(-68.0 * d_spark) * (0.28 + 0.72 * u.flow_metrics.x) * (1.0 - u.resolution_time.w * 0.55) * basin_mask;
  glow_rgb += brass * spark * 0.92;
  alpha += spark * 0.80;

  // Pointer lantern shimmer
  let ptr = u.accent_pointer.zw;
  let d_ptr = length(vec2f((uv.x - ptr.x) * aspect, uv.y - ptr.y));
  let ptr_glow = exp(-26.0 * d_ptr) * 0.16 * basin_mask;
  glow_rgb += brass * ptr_glow;
  alpha += ptr_glow * 0.60;

  let a = clamp(alpha, 0.0, 0.82);
  let rgb = clamp(glow_rgb, vec3f(0.0), vec3f(1.0));
  // Premultiplied alpha output
  return vec4f(rgb * a, a);
}
