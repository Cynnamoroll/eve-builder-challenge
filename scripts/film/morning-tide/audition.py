"""
Harbor Guild — "Morning Tide" (Audition Theme)
==============================================
Score & Tempo Information:
  Title:        Morning Tide (Harbor Guild Audition Theme)
  Key:          D Major
  Meter:        6/8 (compound duple maritime lilt)
  Tempo:        Dotted quarter = 92 BPM (eighth note ~ 0.2174 s, bar ~ 1.304 s)
  Duration:     ~22.0 seconds (16 bars + pickup + natural decay)
  Form:         A (bars 1-4) - B (bars 5-8) - A (bars 9-12, exact repeat) - C (bars 13-16, cadence)
  Harmony:
    Bars  1-4  (A):  | D         | G         | D         | A  (breath) |
    Bars  5-8  (B):  | Bm7       | G         | D  -> Em  | A  (breath) |
    Bars  9-12 (A):  | D         | G         | D         | A  (breath) |
    Bars 13-16 (C):  | G         | D/F# -> Bm| Em -> A7  | D  (home)   |
  Instrumentation:
    01-solo.wav:               Warm wooden folk whistle / flute lead (solo)
    02-with-accompaniment.wav: Identical lead samples at identical fixed gain and timing,
                               supported by a softer lower plucked nylon acoustic guitar/lute.
  Mix Policy:
    Fixed gains, gentle edges, generous headroom, no per-mix normalization, no effects.
"""

import array
import math
import random
import sys
import wave

SAMPLE_RATE = 44100
BPM_DOTTED_QUARTER = 92.0
EIGHTH_SEC = 60.0 / (BPM_DOTTED_QUARTER * 3.0)
LEAD_IN_SEC = 0.24

# Fixed mix gains (identical lead level in both outputs; no per-mix normalization)
LEAD_GAIN = 0.62
ACCOMP_GAIN = 0.27

NOTE_MIDI = {
    "D2": 38, "E2": 40, "F#2": 42, "G2": 43, "A2": 45, "B2": 47,
    "C#3": 49, "D3": 50, "E3": 52, "F#3": 54, "G3": 55, "A3": 57, "B3": 59,
    "C#4": 61, "D4": 62, "E4": 64, "F#4": 66, "G4": 67, "A4": 69, "B4": 71,
    "C#5": 73, "D5": 74,
}


def midi_to_hz(midi_note):
    return 440.0 * (2.0 ** ((midi_note - 69.0) / 12.0))


def build_time_map():
    """Shared rubato / 6/8 maritime lilt timeline indexed by eighth-note tick (-1..97)."""
    # Subtle 6/8 sway pattern summing to exactly 6.000 per bar
    lilt = (1.015, 0.990, 0.995, 1.010, 0.992, 0.998)
    times = {-1: LEAD_IN_SEC}
    t = LEAD_IN_SEC
    for tick in range(-1, 97):
        step = EIGHTH_SEC
        if tick >= 0:
            step *= lilt[tick % 6]
        # Subtle breathing ease at half-cadence bars 4, 8, 12
        if tick in (20, 44, 68):
            step *= 1.06
        # Warm closing ritardando across bar 15 into bar 16
        elif tick == 86:
            step *= 1.03
        elif tick == 87:
            step *= 1.08
        elif tick == 88:
            step *= 1.15
        elif tick == 89:
            step *= 1.24
        elif tick >= 90:
            step *= 1.08
        t += step
        times[tick + 1] = t
    return times


def tick_to_sec(time_map, tick):
    base = int(math.floor(tick))
    frac = tick - base
    if frac == 0.0:
        return time_map[base]
    return time_map[base] + frac * (time_map[base + 1] - time_map[base])


# Hand-written 16-bar melody: (start_tick, dur_ticks, note, dynamic, slur, phrase_end)
# Phrase A (bars 1-4) and Phrase A' (bars 9-12) are exact repetitions.
PHRASE_A = [
    (-1, 1.0, "A3",  0.66, False, False),  # Upbeat pickup
    # Bar 1 (D): buoyant maritime rise
    (0,  2.0, "D4",  0.80, False, False),
    (2,  1.0, "E4",  0.72, True,  False),
    (3,  2.0, "F#4", 0.84, False, False),
    (5,  1.0, "A4",  0.86, True,  False),
    # Bar 2 (G): wave-crest rhythmic hook (dotted quarter + 3 rippling eighths)
    (6,  3.0, "B4",  0.94, False, False),
    (9,  1.0, "A4",  0.80, True,  False),
    (10, 1.0, "G4",  0.76, True,  False),
    (11, 1.0, "F#4", 0.74, True,  False),
    # Bar 3 (D): playful harbor bounce
    (12, 2.0, "A4",  0.84, False, False),
    (14, 1.0, "F#4", 0.74, True,  False),
    (15, 2.0, "D4",  0.78, False, False),
    (17, 1.0, "F#4", 0.76, True,  False),
    # Bar 4 (A): half cadence + 2 eighths breathing room (ticks 21-22)
    (18, 3.0, "E4",  0.74, False, True),
]

PHRASE_B = [
    (23, 1.0, "F#4", 0.70, False, False),  # Breath pickup into Bar 5
    # Bar 5 (Bm7): warm relative minor lift
    (24, 2.0, "B4",  0.86, False, False),
    (26, 1.0, "A4",  0.78, True,  False),
    (27, 2.0, "F#4", 0.80, False, False),
    (29, 1.0, "A4",  0.86, True,  False),
    # Bar 6 (G): high summit D5 with the signature wave-crest hook
    (30, 3.0, "D5",  1.00, False, False),
    (33, 1.0, "B4",  0.84, True,  False),
    (34, 1.0, "A4",  0.80, True,  False),
    (35, 1.0, "G4",  0.78, True,  False),
    # Bar 7 (D -> Em): rocking sway
    (36, 2.0, "F#4", 0.82, False, False),
    (38, 1.0, "G4",  0.76, True,  False),
    (39, 2.0, "E4",  0.78, False, False),
    (41, 1.0, "G4",  0.82, True,  False),
    # Bar 8 (A): open dominant breath + 2 eighths rest (ticks 45-46)
    (42, 3.0, "A4",  0.84, False, True),
]

PHRASE_C = [
    (71, 1.0, "F#4", 0.72, False, False),  # Breath pickup into Bar 13
    # Bar 13 (G): ascending arch
    (72, 2.0, "G4",  0.84, False, False),
    (74, 1.0, "A4",  0.86, True,  False),
    (75, 2.0, "B4",  0.92, False, False),
    (77, 1.0, "D5",  0.96, True,  False),
    # Bar 14 (D/F# -> Bm): wave-crest hook returning home
    (78, 3.0, "A4",  0.92, False, False),
    (81, 1.0, "F#4", 0.80, True,  False),
    (82, 1.0, "E4",  0.76, True,  False),
    (83, 1.0, "D4",  0.74, True,  False),
    # Bar 15 (Em -> A7): cadential turn with ritardando
    (84, 2.0, "E4",  0.78, False, False),
    (86, 1.0, "G4",  0.80, True,  False),
    (87, 2.0, "F#4", 0.76, False, False),
    (89, 1.0, "E4",  0.70, True,  False),
    # Bar 16 (D): warm lingering tonic resolution
    (90, 5.0, "D4",  0.78, False, True),
]

LEAD_SCORE = (
    PHRASE_A
    + PHRASE_B
    + [(tk + 48, d, n, dyn, sl, pe) for (tk, d, n, dyn, sl, pe) in PHRASE_A]
    + PHRASE_C
)


def build_accompaniment_score():
    """Lower plucked guitar/lute arpeggio supporting harmony and 6/8 meter."""
    events = []  # (tick, extra_delay_sec, note, velocity, ring_sec, damp_tick)

    def add_pattern(bar_start_tick, pattern, damp_tick):
        for offset, note, vel in pattern:
            events.append((bar_start_tick + offset, 0.0, note, vel, 1.15, damp_tick))

    pat_D = [(0, "D2", 0.85), (1, "A2", 0.48), (2, "D3", 0.46),
             (3, "F#3", 0.62), (4, "D3", 0.45), (5, "A2", 0.42)]
    pat_G = [(0, "G2", 0.84), (1, "B2", 0.48), (2, "D3", 0.50),
             (3, "G3", 0.62), (4, "D3", 0.46), (5, "B2", 0.42)]
    pat_A_breath = [(0, "A2", 0.80), (1, "E3", 0.48), (2, "A3", 0.45), (3, "E3", 0.42)]
    pat_A_hi = [(0, "A2", 0.82), (1, "E3", 0.48), (2, "C#4", 0.46), (3, "E3", 0.42)]
    pat_Bm7 = [(0, "B2", 0.82), (1, "F#3", 0.48), (2, "A3", 0.48),
               (3, "B3", 0.56), (4, "A3", 0.46), (5, "F#3", 0.42)]

    # Bars 1-4 (Phrase A)
    add_pattern(0, pat_D, 6)
    add_pattern(6, pat_G, 12)
    add_pattern(12, pat_D, 18)
    add_pattern(18, pat_A_breath, 24)

    # Bars 5-8 (Phrase B)
    add_pattern(24, pat_Bm7, 30)
    add_pattern(30, pat_G, 36)
    add_pattern(36, [(0, "D2", 0.82), (1, "A2", 0.48), (2, "F#3", 0.48)], 39)
    add_pattern(39, [(0, "E2", 0.78), (1, "B2", 0.48), (2, "G3", 0.48)], 42)
    add_pattern(42, pat_A_hi, 48)

    # Bars 9-12 (Phrase A exact repeat)
    add_pattern(48, pat_D, 54)
    add_pattern(54, pat_G, 60)
    add_pattern(60, pat_D, 66)
    add_pattern(66, pat_A_breath, 72)

    # Bars 13-16 (Phrase C answering cadence: G -> D/F# -> Bm -> Em -> A7 -> D)
    add_pattern(72, pat_G, 78)
    add_pattern(78, [(0, "F#2", 0.84), (1, "D3", 0.48), (2, "A3", 0.50)], 81)
    add_pattern(81, [(0, "B2", 0.78), (1, "F#3", 0.48), (2, "D3", 0.45)], 84)
    add_pattern(84, [(0, "E2", 0.80), (1, "B2", 0.48), (2, "G3", 0.48)], 87)
    add_pattern(87, [(0, "A2", 0.80), (1, "E3", 0.48), (2, "G3", 0.44)], 90)

    # Bar 16: gentle rolled D-major chord resolving home
    for delay, note, vel, ring in (
        (0.000, "D2",  0.84, 1.85),
        (0.024, "A2",  0.54, 1.75),
        (0.048, "D3",  0.52, 1.65),
        (0.072, "F#3", 0.50, 1.55),
    ):
        events.append((90, delay, note, vel, ring, 97))

    return events


def render_lead_note(buf, t_start, t_end, midi_note, dyn, slur, phrase_end, is_final, rng):
    """Synthesize one articulate, non-buzzy wooden folk flute/whistle note."""
    f0 = midi_to_hz(midi_note)
    t_start = max(0.04, t_start + rng.uniform(-0.003, 0.003))

    if slur:
        t_end += 0.010
        attack = 0.024
        release = 0.14 if phrase_end else 0.042
    else:
        if (t_end - t_start) > 0.14 and not phrase_end:
            t_end -= 0.018
        attack = 0.020
        release = 0.38 if is_final else (0.14 if phrase_end else 0.036)

    dur = max(0.05, t_end - t_start)
    total_dur = dur + release
    start_idx = int(t_start * SAMPLE_RATE)
    n_samples = int(total_dur * SAMPLE_RATE)
    if start_idx + n_samples > len(buf):
        n_samples = len(buf) - start_idx
    if n_samples <= 0:
        return

    # Warm wooden harmonic profile: gentle roll-off, softer overtones in high register
    reg = max(0.0, min(1.0, (midi_note - 57.0) / 17.0))
    h1 = 1.00
    h2 = (0.30 + 0.12 * dyn) * (1.0 - 0.28 * reg)
    h3 = (0.085 + 0.045 * dyn) * (1.0 - 0.35 * reg)
    h4 = (0.022 + 0.015 * dyn) * (1.0 - 0.45 * reg)
    h5 = 0.005 * dyn * (1.0 - 0.50 * reg)
    tone_scale = 0.66 * dyn

    # Band-limited resonant embouchure chiff (active only during first 38 ms)
    f_chiff = min(2400.0, f0 * 2.0)
    r_chiff = 0.965
    w_chiff = 2.0 * math.pi * f_chiff / SAMPLE_RATE
    c_a1 = -2.0 * r_chiff * math.cos(w_chiff)
    c_a2 = r_chiff * r_chiff
    c_gain = (1.0 - r_chiff) * 0.5 * (0.016 if slur else 0.036) * dyn
    cy1 = 0.0
    cy2 = 0.0
    chiff_len = int(0.038 * SAMPLE_RATE)

    # Human phrasing parameters
    scoop_cents = -4.0 if slur else -11.5
    bloom_depth = 0.15 if slur else 0.45
    vib_rate = 5.05 + rng.uniform(-0.18, 0.18)
    vib_depth = 13.5 if not is_final else 11.0
    long_note = dur > 0.34
    sustain_span = max(0.01, dur - attack)

    inv_sr = 1.0 / SAMPLE_RATE
    two_pi = 2.0 * math.pi
    two_pi_sr = two_pi * inv_sr
    cents_to_ratio = 0.00057762265
    phase = rng.uniform(0.0, two_pi)

    # Precompute sustain level at release boundary for click-free continuity
    end_sustain = 1.0 - (0.14 if phrase_end else 0.0)

    for i in range(n_samples):
        t = i * inv_sr

        # Smooth raised-cosine attack, gentle breath swell, smooth release
        if t < attack:
            env = 0.5 - 0.5 * math.cos(math.pi * t / attack)
        elif t < dur:
            u = (t - attack) / sustain_span
            swell = (0.08 * math.sin(math.pi * u)) if long_note else 0.0
            taper = (0.14 * u) if phrase_end else 0.0
            env = 1.0 + swell - taper
        else:
            v = (t - dur) / release
            env = end_sustain * (0.5 + 0.5 * math.cos(math.pi * min(1.0, v)))

        # Pitch inflection: quick onset scoop + delayed smooth vibrato
        scoop = scoop_cents * math.exp(-t / 0.018) if t < 0.12 else 0.0
        if t > 0.14:
            vo = min(1.0, (t - 0.14) / 0.20)
            ve = vo * vo * (3.0 - 2.0 * vo)
            v_arg = two_pi * vib_rate * (t - 0.14)
            vib_c = vib_depth * ve * math.sin(v_arg)
            vib_amp = 1.0 + 0.028 * ve * math.sin(v_arg - 0.4)
        else:
            vib_c = 0.0
            vib_amp = 1.0

        freq = f0 * (1.0 + (scoop + vib_c) * cents_to_ratio)
        phase += two_pi_sr * freq
        if phase >= two_pi:
            phase -= two_pi

        # 5 warm harmonics via Chebyshev recurrence from one sin/cos pair
        s1 = math.sin(phase)
        c1 = math.cos(phase)
        s2 = 2.0 * s1 * c1
        c2 = 2.0 * c1 * c1 - 1.0
        s3 = s2 * c1 + c2 * s1
        s4 = 2.0 * s2 * c2
        c4 = 2.0 * c2 * c2 - 1.0
        s5 = s4 * c1 + c4 * s1

        bloom = (1.0 + bloom_depth * math.exp(-t / 0.016)) if t < 0.08 else 1.0
        tone = h1 * s1 + (h2 * bloom) * s2 + h3 * s3 + h4 * s4 + h5 * s5

        # Subtle attack-only wooden chiff
        if i < chiff_len:
            w_env = math.sin(math.pi * i / chiff_len)
            exc = rng.uniform(-1.0, 1.0) * w_env * w_env
            cy0 = exc - c_a1 * cy1 - c_a2 * cy2
            cy2 = cy1
            cy1 = cy0
            chiff = cy0 * c_gain
        elif i < chiff_len + 800:
            cy0 = -c_a1 * cy1 - c_a2 * cy2
            cy2 = cy1
            cy1 = cy0
            chiff = cy0 * c_gain
        else:
            chiff = 0.0

        buf[start_idx + i] += (tone * tone_scale * vib_amp) * env + chiff


def render_pluck(buf, t_start, midi_note, vel, ring_sec, damp_time, rng):
    """Synthesize one warm, lower nylon-string plucked note (fractional-delay Karplus-Strong)."""
    f0 = midi_to_hz(midi_note)
    t_start = max(0.02, t_start + rng.uniform(-0.002, 0.002))

    # Fractional delay tuned accurately to f0, compensating 0.5-sample averaging LP delay
    raw = (SAMPLE_RATE / f0) - 0.5
    n_delay = int(raw)
    frac = raw - n_delay
    if frac < 0.3:
        n_delay -= 1
        frac += 1.0
    ap_a = (1.0 - frac) / (1.0 + frac)

    # Warm finger-over-soundhole initial string shape (zero DC, smoothed)
    peak_pos = max(1, int(0.28 * n_delay))
    delay = [0.0] * n_delay
    for k in range(n_delay):
        if k < peak_pos:
            tri = k / peak_pos
        else:
            tri = (n_delay - k) / max(1, n_delay - peak_pos)
        delay[k] = (2.0 * tri - 1.0) + 0.10 * rng.uniform(-1.0, 1.0)

    mean_val = sum(delay) / n_delay
    for k in range(n_delay):
        delay[k] -= mean_val

    for _ in range(3):
        sm = [0.0] * n_delay
        for k in range(n_delay):
            sm[k] = 0.25 * delay[k - 1] + 0.5 * delay[k] + 0.25 * delay[(k + 1) % n_delay]
        delay = sm

    peak = max(abs(v) for v in delay) or 1.0
    norm = 0.78 / peak
    for k in range(n_delay):
        delay[k] *= norm

    # Natural string decay (bass sustains longer than upper strings)
    tau = 1.18 if midi_note <= 47 else (0.90 if midi_note <= 54 else 0.72)
    cos_comp = math.cos(math.pi * f0 / SAMPLE_RATE)
    loop_gain = min(0.9994, math.exp(-1.0 / (f0 * tau)) / cos_comp)

    damp_start = max(t_start + 0.12, damp_time + 0.025)
    damp_dur = 0.075
    end_time = min(t_start + ring_sec, damp_start + damp_dur)
    start_idx = int(t_start * SAMPLE_RATE)
    n_samples = int((end_time - t_start) * SAMPLE_RATE)
    if start_idx + n_samples > len(buf):
        n_samples = len(buf) - start_idx
    if n_samples <= 0:
        return

    attack_samples = int(0.003 * SAMPLE_RATE)
    damp_start_i = int((damp_start - t_start) * SAMPLE_RATE)
    damp_samples = max(1, int(damp_dur * SAMPLE_RATE))

    idx = 0
    prev_lp = delay[-1]
    prev_ap_in = 0.0
    prev_ap_out = 0.0
    body = 0.0
    dc_x = 0.0
    dc_y = 0.0
    body_alpha = 0.20  # ~1.7 kHz warm nylon body roll-off

    for i in range(n_samples):
        v0 = delay[idx]
        lp = loop_gain * 0.5 * (v0 + prev_lp)
        prev_lp = v0

        ap = ap_a * lp + prev_ap_in - ap_a * prev_ap_out
        prev_ap_in = lp
        prev_ap_out = ap
        delay[idx] = ap

        idx += 1
        if idx == n_delay:
            idx = 0

        body += body_alpha * (ap - body)
        dc_out = body - dc_x + 0.997 * dc_y
        dc_x = body
        dc_y = dc_out

        env = vel
        if i < attack_samples:
            env *= 0.5 - 0.5 * math.cos(math.pi * i / attack_samples)
        if i >= damp_start_i:
            u = min(1.0, (i - damp_start_i) / damp_samples)
            env *= 0.5 + 0.5 * math.cos(math.pi * u)

        buf[start_idx + i] += dc_out * env


def apply_gentle_edges(samples, fade_in_sec=0.020, fade_out_sec=0.080):
    n = len(samples)
    fi = min(n, int(fade_in_sec * SAMPLE_RATE))
    fo = min(n, int(fade_out_sec * SAMPLE_RATE))
    for i in range(fi):
        samples[i] *= 0.5 - 0.5 * math.cos(math.pi * i / fi)
    for i in range(fo):
        samples[n - 1 - i] *= 0.5 - 0.5 * math.cos(math.pi * i / fo)


def write_wav(filename, samples):
    pcm = array.array("h")
    scale = 32767.0
    for x in samples:
        if x > 0.999:
            x = 0.999
        elif x < -0.999:
            x = -0.999
        pcm.append(int(round(x * scale)))
    if sys.byteorder != "little":
        pcm.byteswap()
    with wave.open(filename, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm.tobytes())


def main():
    time_map = build_time_map()
    total_sec = time_map[96] + 0.45
    total_samples = int(total_sec * SAMPLE_RATE)

    lead_buf = [0.0] * total_samples
    accomp_buf = [0.0] * total_samples

    # Deterministic seeds for repeatable subtle human nuance
    lead_rng = random.Random(20260401)
    accomp_rng = random.Random(20260402)

    # 1. Render solo lead once
    last_idx = len(LEAD_SCORE) - 1
    for idx, (tk, dur_tk, note, dyn, slur, phrase_end) in enumerate(LEAD_SCORE):
        t0 = tick_to_sec(time_map, tk)
        t1 = tick_to_sec(time_map, tk + dur_tk)
        render_lead_note(
            lead_buf, t0, t1, NOTE_MIDI[note], dyn, slur, phrase_end, idx == last_idx, lead_rng
        )

    # 2. Render lower plucked accompaniment
    for tk, delay, note, vel, ring_sec, damp_tk in build_accompaniment_score():
        t0 = tick_to_sec(time_map, tk) + delay
        t_damp = tick_to_sec(time_map, damp_tk)
        render_pluck(accomp_buf, t0, NOTE_MIDI[note], vel, ring_sec, t_damp, accomp_rng)

    apply_gentle_edges(lead_buf)
    apply_gentle_edges(accomp_buf)

    # 3. Mix with fixed gains (exact same lead samples, timing, and gain in both files)
    solo_mix = [LEAD_GAIN * x for x in lead_buf]
    duo_mix = [LEAD_GAIN * l + ACCOMP_GAIN * a for l, a in zip(lead_buf, accomp_buf)]

    write_wav("01-solo.wav", solo_mix)
    write_wav("02-with-accompaniment.wav", duo_mix)


if __name__ == "__main__":
    main()
