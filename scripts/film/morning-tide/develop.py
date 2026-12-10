"""
Harbor Guild — "Morning Tide" (Developed Audio-Only Theme Audition)
===================================================================
Score & Arrangement Information:
  Title:        Morning Tide — Developed Seafaring Audition
  Key:          D Major
  Meter:        6/8 (lively compound duple maritime lilt)
  Tempo:        Dotted quarter = 103 BPM (eighth note ~ 0.1942 s, bar ~ 1.165 s)
  Length:       32 bars + pickup + expressive stop & closing ritard + natural tail (~39.6 s)
  Output:       morning-tide-developed.wav (44.1 kHz, 16-bit PCM mono, fixed gains, no clipping)
                morning-tide-developed.json (deterministic section notes & cue points)

Form & Cue Map (approximate timestamps, exact values recorded in JSON):
  Section I   — Head (Bars 1-8, ~0.24 s - 9.78 s):
    Bars  1-4 : Approved Morning Tide hook (audition.PHRASE_A) over rolling nylon pluck;
                tiny warm concertina/squeezebox wink in Bar 4's breath rest.
    Bars  5-8 : Familiar Bm7 -> G wave-crest (from audition.PHRASE_B), evolved to resolve
                smilingly home on D at Bar 8 with a gentle squeezebox lead-in to the Chorus.
    Harmony   : | D | G | D | A (wink) | Bm7 | G | D/F# -> A7 | D (lift) |

  Section II  — Lifted Chorus (Bars 9-16, ~9.78 s - 19.12 s):
    Bars  9-16: Original answering chorus reversing the Head's rhythm (nimble 1-1-1, 2-1
                skips), soaring up to E5 over a buoyant offbeat plucked jig-bounce and sparse
                squeezebox answers in the Bar 12 and Bar 16 rests.
    Harmony   : | G | D/F# | Em7 -> A7 | Bm (echo) | G | F#m7 -> Bm7 | Em7 -> A7 | D (glide) |

  Section III — Playful Sea-Breeze Bridge & Stop (Bars 17-24, ~19.12 s - 28.63 s):
    Bars 17-18: Texture thins for genuine contrast and space — quiet whistle calls answered
                in open air by warm concertina echoes over dry offbeat bass plucks.
    Bars 19-23: Walking bass and cascading thirds climbing eagerly toward the dominant.
    Bar  24   : Poised held C#5 over a single rolled A7 chord (~27.27 s), followed by a crisp
                ~0.48 s silent stop (~27.95 s - 28.43 s) and the lone solo A3 pickup (~28.43 s).
    Harmony   : | Bm | A | G -> D/F# | Em7 -> A7 | Bm7 -> F#m7 | G -> D/F# | Em7 -> A7 | A7 (STOP) |

  Section IV  — Developed Returning A & Finale (Bars 25-32, ~28.63 s - 39.59 s):
    Bars 25-28: Approved hook returns out of silence, then leaps joyfully upward in Bar 27
                (Bm7 -> G, D5-B4) before gliding into the closing arch.
    Bars 29-32: Beloved ascending cadence (from audition.PHRASE_C) warmly cushioned by
                soft squeezebox harmony, gentle ritardando, and a natural rolled-D tail.
    Harmony   : | D | G | Bm7 -> G | D/F# -> A7 | G | D/F# -> Bm7 | Em7 -> A7 | D (home) |

Mix Policy:
  Original wooden whistle and quiet nylon pluck remain the spine; one optional warm
  concertina/squeezebox color answers in rests and cushions key arrivals. Fixed gains,
  generous headroom, deterministic RNG seeds, no clipping, no per-mix normalization.
"""

import array
import json
import math
import random

import audition

SAMPLE_RATE = audition.SAMPLE_RATE
BPM_DOTTED_QUARTER = 103.0
EIGHTH_SEC = 60.0 / (BPM_DOTTED_QUARTER * 3.0)
LEAD_IN_SEC = 0.24
TOTAL_BARS = 32
TOTAL_TICKS = TOTAL_BARS * 6  # 192 eighth-note ticks
TAIL_SEC = 1.45

# Fixed mix gains (generous headroom, zero clipping; whistle + pluck remain the spine)
LEAD_GAIN = 0.58
ACCOMP_GAIN = 0.27
COLOR_GAIN = 0.17

# Extend approved pitch table cleanly with E5 for the lifted Chorus peak
NOTE_MIDI = dict(audition.NOTE_MIDI)
NOTE_MIDI["E5"] = 76


def build_time_map():
    """Shared 6/8 maritime lilt timeline indexed by eighth-note tick (-1..201)."""
    # Lively compound duple sway summing to exactly 6.000 per bar
    lilt = (1.018, 0.988, 0.994, 1.012, 0.990, 0.998)
    times = {-1: LEAD_IN_SEC}
    t = LEAD_IN_SEC
    for tick in range(-1, TOTAL_TICKS + 9):
        step = EIGHTH_SEC
        if tick >= 0:
            step *= lilt[tick % 6]

        # Subtle breathing eases at 4-bar phrase joints
        if tick in (20, 44, 68, 92):
            step *= 1.055
        # Expressive hold on Bar 24 C#5 (ticks 138-140) + crisp ~0.48 s silent stop (141-142)
        elif tick == 138:
            step *= 1.04
        elif tick == 139:
            step *= 1.14
        elif tick == 140:
            step *= 1.28
        elif tick == 141:
            step *= 1.25
        elif tick == 142:
            step *= 1.22
        elif tick == 143:
            step *= 1.04
        # Warm closing ritardando across Bar 31 into Bar 32
        elif tick == 182:
            step *= 1.04
        elif tick == 183:
            step *= 1.09
        elif tick == 184:
            step *= 1.16
        elif tick == 185:
            step *= 1.24
        elif tick >= 186:
            step *= 1.08

        t += step
        times[tick + 1] = t
    return times


def build_lead_score():
    """32-bar developed whistle melody reusing Morning Tide's approved hooks."""
    # Section I (Bars 1-8): Exact approved PHRASE_A + evolved PHRASE_B closing on D
    head_a = list(audition.PHRASE_A)
    head_b_opening = [ev for ev in audition.PHRASE_B if ev[0] < 36]
    head_b_close = [
        # Bar 7 (D/F# -> A7): buoyant harbor bounce turning homeward
        (36, 2.0, "F#4", 0.84, False, False),
        (38, 1.0, "A4",  0.86, True,  False),
        (39, 2.0, "G4",  0.80, False, False),
        (41, 1.0, "E4",  0.76, True,  False),
        # Bar 8 (D): smiling tonic landing + 3-eighth breath for squeezebox lead-in
        (42, 3.0, "D4",  0.80, False, True),
    ]

    # Section II (Bars 9-16): Lilting lifted Chorus answering the Head's rhythm
    chorus = [
        # Bar 9 (G): three nimble eighths + buoyant skip (inverts Head's wave-crest)
        (48, 1.0, "B4",  0.86, False, False),
        (49, 1.0, "A4",  0.78, True,  False),
        (50, 1.0, "B4",  0.84, True,  False),
        (51, 2.0, "D5",  0.96, False, False),
        (53, 1.0, "B4",  0.82, True,  False),
        # Bar 10 (D/F#): playful turn settling onto F#4
        (54, 1.0, "A4",  0.84, False, False),
        (55, 1.0, "B4",  0.80, True,  False),
        (56, 1.0, "A4",  0.78, True,  False),
        (57, 3.0, "F#4", 0.82, False, False),
        # Bar 11 (Em7 -> A7): sparkling sequential climb
        (60, 1.0, "G4",  0.82, False, False),
        (61, 1.0, "F#4", 0.76, True,  False),
        (62, 1.0, "G4",  0.82, True,  False),
        (63, 2.0, "A4",  0.88, False, False),
        (65, 1.0, "C#5", 0.92, True,  False),
        # Bar 12 (Bm): warm deceptive arrival + 3-eighth rest for squeezebox echo
        (66, 3.0, "B4",  0.90, False, True),
        # Bar 13 (G): radiant high crest reaching E5
        (72, 1.0, "B4",  0.88, False, False),
        (73, 1.0, "D5",  0.92, True,  False),
        (74, 1.0, "E5",  0.98, True,  False),
        (75, 2.0, "D5",  0.94, False, False),
        (77, 1.0, "B4",  0.84, True,  False),
        # Bar 14 (F#m7 -> Bm7): sweet folk modal answer
        (78, 2.0, "C#5", 0.90, False, False),
        (80, 1.0, "A4",  0.80, True,  False),
        (81, 2.0, "B4",  0.88, False, False),
        (83, 1.0, "D5",  0.94, True,  False),
        # Bar 15 (Em7 -> A7): crisp sailor's turn homeward
        (84, 1.0, "E5",  0.96, False, False),
        (85, 1.0, "D5",  0.86, True,  False),
        (86, 1.0, "B4",  0.82, True,  False),
        (87, 2.0, "C#5", 0.90, False, False),
        (89, 1.0, "A4",  0.82, True,  False),
        # Bar 16 (D): bright high tonic arrival + 3-eighth rest into Bridge
        (90, 3.0, "D5",  0.94, False, True),
    ]

    # Section III (Bars 17-24): Sparse call-and-response Bridge + poised Hold & Stop
    bridge = [
        # Bar 17 (Bm): quiet playful call (rests ticks 99-101 for squeezebox answer)
        (96,  1.0, "B4",  0.74, False, False),
        (97,  1.0, "A4",  0.70, True,  False),
        (98,  1.0, "F#4", 0.72, False, True),
        # Bar 18 (A): echoing call a step lower (rests ticks 105-107 for squeezebox)
        (102, 1.0, "A4",  0.72, False, False),
        (103, 1.0, "G4",  0.68, True,  False),
        (104, 1.0, "E4",  0.70, False, True),
        # Bar 19 (G -> D/F#): gliding back together in playful thirds
        (108, 2.0, "G4",  0.78, False, False),
        (110, 1.0, "B4",  0.82, True,  False),
        (111, 2.0, "A4",  0.80, False, False),
        (113, 1.0, "F#4", 0.76, True,  False),
        # Bar 20 (Em7 -> A7): gathering breeze
        (114, 1.0, "E4",  0.76, False, False),
        (115, 1.0, "F#4", 0.78, True,  False),
        (116, 1.0, "G4",  0.82, True,  False),
        (117, 3.0, "A4",  0.86, False, False),
        # Bar 21 (Bm7 -> F#m7): rising sea-swell
        (120, 2.0, "B4",  0.86, False, False),
        (122, 1.0, "D5",  0.92, True,  False),
        (123, 2.0, "C#5", 0.88, False, False),
        (125, 1.0, "A4",  0.80, True,  False),
        # Bar 22 (G -> D/F#): cascading thirds
        (126, 2.0, "B4",  0.86, False, False),
        (128, 1.0, "G4",  0.78, True,  False),
        (129, 2.0, "A4",  0.82, False, False),
        (131, 1.0, "F#4", 0.76, True,  False),
        # Bar 23 (Em7 -> A7): eager climb toward the stop
        (132, 1.0, "E4",  0.80, False, False),
        (133, 1.0, "F#4", 0.82, True,  False),
        (134, 1.0, "G4",  0.86, True,  False),
        (135, 2.0, "A4",  0.90, False, False),
        (137, 1.0, "B4",  0.94, True,  False),
        # Bar 24 (A7): held leading-tone C#5 -> crisp silent stop (ticks 141-142)
        (138, 3.0, "C#5", 0.94, False, True),
        # Lone cheeky solo pickup launching the returning A
        (143, 1.0, "A3",  0.70, False, False),
    ]

    # Section IV (Bars 25-32): Developed Returning A + enriched audition.PHRASE_C Finale
    return_a_head = [
        (tk + 144, dur, note, min(0.98, dyn + 0.03), sl, pe)
        for (tk, dur, note, dyn, sl, pe) in audition.PHRASE_A
        if 0 <= tk < 12
    ]
    return_a_dev = [
        # Bar 27 (Bm7 -> G): joyful upward reharmonized development (D5-B4!)
        (156, 2.0, "A4",  0.88, False, False),
        (158, 1.0, "F#4", 0.80, True,  False),
        (159, 2.0, "D5",  0.96, False, False),
        (161, 1.0, "B4",  0.86, True,  False),
        # Bar 28 (D/F# -> A7): playful dip feeding seamlessly into PHRASE_C's pickup (tick 167)
        (162, 2.0, "A4",  0.86, False, False),
        (164, 1.0, "F#4", 0.78, True,  False),
        (165, 2.0, "E4",  0.78, False, False),
    ]
    finale_c = [
        (tk + 96, dur, note, min(0.98, dyn + 0.02), sl, pe)
        for (tk, dur, note, dyn, sl, pe) in audition.PHRASE_C
    ]

    return (
        head_a
        + head_b_opening
        + head_b_close
        + chorus
        + bridge
        + return_a_head
        + return_a_dev
        + finale_c
    )


def build_accompaniment_score():
    """Nylon guitar/lute spine varying between rolling tide, playful offbeats, and sparse space."""
    events = []  # (tick, extra_delay_sec, note, velocity, ring_sec, damp_tick)

    def add_pat(bar_tick, pattern, damp_tick, ring_sec=1.12):
        for offset, delay, note, vel in pattern:
            events.append((bar_tick + offset, delay, note, vel, ring_sec, damp_tick))

    # Rolling 6/8 Morning Tide patterns (Head & Developed Return)
    roll_D = [
        (0, 0.0, "D2", 0.86), (1, 0.0, "A2", 0.48), (2, 0.0, "D3", 0.46),
        (3, 0.0, "F#3", 0.64), (4, 0.0, "D3", 0.45), (5, 0.0, "A2", 0.44),
    ]
    roll_G = [
        (0, 0.0, "G2", 0.85), (1, 0.0, "B2", 0.48), (2, 0.0, "D3", 0.50),
        (3, 0.0, "G3", 0.64), (4, 0.0, "D3", 0.46), (5, 0.0, "B2", 0.44),
    ]
    roll_Bm7 = [
        (0, 0.0, "B2", 0.82), (1, 0.0, "F#3", 0.48), (2, 0.0, "A3", 0.48),
        (3, 0.0, "B3", 0.56), (4, 0.0, "A3", 0.46), (5, 0.0, "F#3", 0.42),
    ]
    roll_A_breath = [
        (0, 0.0, "A2", 0.80), (1, 0.0, "E3", 0.48),
        (2, 0.0, "A3", 0.46), (3, 0.0, "E3", 0.42),
    ]

    # Playful offbeat jig-bounce patterns (Chorus: crisp air on tick 1, upbeat pair on tick 2)
    jig_G = [
        (0, 0.0, "G2", 0.86),
        (2, 0.0, "D3", 0.52), (2, 0.011, "B3", 0.46),
        (3, 0.0, "B2", 0.66), (4, 0.0, "G3", 0.46), (5, 0.0, "D3", 0.48),
    ]
    jig_DFs = [
        (0, 0.0, "F#2", 0.84),
        (2, 0.0, "D3", 0.52), (2, 0.011, "A3", 0.46),
        (3, 0.0, "A2", 0.64), (4, 0.0, "F#3", 0.46), (5, 0.0, "D3", 0.48),
    ]

    # --- SECTION I: HEAD (Bars 1-8) ---
    add_pat(0, roll_D, 6)
    add_pat(6, roll_G, 12)
    add_pat(12, roll_D, 18)
    add_pat(18, roll_A_breath, 23.5)

    add_pat(24, roll_Bm7, 30)
    add_pat(30, roll_G, 36)
    add_pat(36, [(0, 0.0, "F#2", 0.84), (1, 0.0, "D3", 0.48), (2, 0.0, "A3", 0.50)], 39)
    add_pat(39, [(0, 0.0, "A2", 0.80), (1, 0.0, "E3", 0.48), (2, 0.0, "G3", 0.46)], 42)
    add_pat(42, [(0, 0.0, "D2", 0.84), (1, 0.0, "A2", 0.48), (2, 0.0, "D3", 0.46),
                 (3, 0.0, "F#3", 0.52)], 46.5)

    # --- SECTION II: LIFTED CHORUS (Bars 9-16) ---
    add_pat(48, jig_G, 54)
    add_pat(54, jig_DFs, 60)
    add_pat(60, [(0, 0.0, "E2", 0.82), (2, 0.0, "B2", 0.50), (2, 0.011, "G3", 0.46)], 63)
    add_pat(63, [(0, 0.0, "A2", 0.82), (1, 0.0, "E3", 0.46), (2, 0.0, "G3", 0.48)], 66)
    add_pat(66, [(0, 0.0, "B2", 0.84), (2, 0.0, "F#3", 0.50), (2, 0.011, "D4", 0.44),
                 (3, 0.0, "F#3", 0.46)], 70.5)

    add_pat(72, jig_G, 78)
    add_pat(78, [(0, 0.0, "F#2", 0.82), (2, 0.0, "C#3", 0.50), (2, 0.011, "A3", 0.46)], 81)
    add_pat(81, [(0, 0.0, "B2", 0.80), (1, 0.0, "F#3", 0.48), (2, 0.0, "A3", 0.46)], 84)
    add_pat(84, [(0, 0.0, "E2", 0.82), (2, 0.0, "B2", 0.50), (2, 0.011, "G3", 0.46)], 87)
    add_pat(87, [(0, 0.0, "A2", 0.82), (1, 0.0, "E3", 0.48), (2, 0.0, "G3", 0.48)], 90)
    # Bar 16: buoyant D landing + soft C#3 walk down into Bridge Bm
    add_pat(90, [(0, 0.0, "D2", 0.84), (2, 0.0, "A2", 0.48), (2, 0.011, "F#3", 0.46),
                 (3, 0.0, "D3", 0.50)], 94.5)
    events.append((95, 0.0, "C#3", 0.48, 0.55, 96.0))

    # --- SECTION III: SPARSE OFFBEAT BRIDGE & STOP (Bars 17-24) ---
    # Bars 17-18: airy call-and-response (pluck stops at beat 2 so squeezebox rings cleanly)
    add_pat(96,  [(0, 0.0, "B2", 0.78), (2, 0.0, "F#3", 0.46), (2, 0.010, "D4", 0.40)], 99.0, 0.85)
    add_pat(102, [(0, 0.0, "A2", 0.76), (2, 0.0, "E3", 0.46), (2, 0.010, "C#4", 0.38)], 105.0, 0.85)

    # Bars 19-20: walking bass with crisp offbeat skips
    add_pat(108, [(0, 0.0, "G2", 0.80), (2, 0.0, "D3", 0.48), (2, 0.010, "B3", 0.42)], 111)
    add_pat(111, [(0, 0.0, "F#2", 0.80), (2, 0.0, "D3", 0.48), (2, 0.010, "A3", 0.42)], 114)
    add_pat(114, [(0, 0.0, "E2", 0.80), (2, 0.0, "B2", 0.48), (2, 0.010, "G3", 0.44)], 117)
    add_pat(117, [(0, 0.0, "A2", 0.82), (1, 0.0, "E3", 0.46), (2, 0.0, "G3", 0.48)], 120)

    # Bars 21-23: sea-swell stride climbing to Bar 24
    add_pat(120, [(0, 0.0, "B2", 0.82), (1, 0.0, "F#3", 0.48), (2, 0.0, "D4", 0.46)], 123)
    add_pat(123, [(0, 0.0, "F#2", 0.80), (1, 0.0, "C#3", 0.48), (2, 0.0, "A3", 0.46)], 126)
    add_pat(126, [(0, 0.0, "G2", 0.82), (1, 0.0, "D3", 0.48), (2, 0.0, "B3", 0.46)], 129)
    add_pat(129, [(0, 0.0, "F#2", 0.82), (1, 0.0, "D3", 0.48), (2, 0.0, "A3", 0.46)], 132)
    add_pat(132, [(0, 0.0, "E2", 0.84), (1, 0.0, "B2", 0.50), (2, 0.0, "G3", 0.50)], 135)
    add_pat(135, [(0, 0.0, "A2", 0.84), (1, 0.0, "E3", 0.50), (2, 0.0, "G3", 0.50)], 138)

    # Bar 24 (A7): single rolled chord damped cleanly at tick 140.8 for total silence on 141-143
    for delay, note, vel in (
        (0.000, "A2",  0.86),
        (0.016, "E3",  0.54),
        (0.032, "G3",  0.52),
        (0.048, "C#4", 0.48),
    ):
        events.append((138, delay, note, vel, 0.95, 140.8))

    # --- SECTION IV: DEVELOPED RETURNING A & FINALE (Bars 25-32) ---
    # Returning hook with buoyant low-register warmth + crisp beat-2 dyad lift
    add_pat(144, [
        (0, 0.0, "D2", 0.88), (1, 0.0, "A2", 0.50), (2, 0.0, "D3", 0.48),
        (3, 0.0, "F#3", 0.64), (3, 0.010, "A3", 0.42), (4, 0.0, "D3", 0.46), (5, 0.0, "A2", 0.46),
    ], 150)
    add_pat(150, [
        (0, 0.0, "G2", 0.86), (1, 0.0, "B2", 0.50), (2, 0.0, "D3", 0.50),
        (3, 0.0, "G3", 0.64), (3, 0.010, "B3", 0.42), (4, 0.0, "D3", 0.46), (5, 0.0, "B2", 0.46),
    ], 156)
    # Bar 27 (Bm7 -> G): reharmonized skyward lift
    add_pat(156, [(0, 0.0, "B2", 0.84), (1, 0.0, "F#3", 0.50), (2, 0.0, "A3", 0.48)], 159)
    add_pat(159, [(0, 0.0, "G2", 0.84), (1, 0.0, "D3", 0.50), (2, 0.0, "B3", 0.48)], 162)
    # Bar 28 (D/F# -> A7): driving into the beloved PHRASE_C cadence
    add_pat(162, [(0, 0.0, "F#2", 0.84), (1, 0.0, "D3", 0.48), (2, 0.0, "A3", 0.48)], 165)
    add_pat(165, [(0, 0.0, "A2", 0.82), (1, 0.0, "E3", 0.48), (2, 0.0, "G3", 0.46)], 168)

    # Bars 29-31: Enriched Morning Tide cadence (G -> D/F# -> Bm7 -> Em7 -> A7)
    add_pat(168, roll_G, 174)
    add_pat(174, [(0, 0.0, "F#2", 0.84), (1, 0.0, "D3", 0.48), (2, 0.0, "A3", 0.50)], 177)
    add_pat(177, [(0, 0.0, "B2", 0.80), (1, 0.0, "F#3", 0.48), (2, 0.0, "D3", 0.46)], 180)
    add_pat(180, [(0, 0.0, "E2", 0.80), (1, 0.0, "B2", 0.48), (2, 0.0, "G3", 0.48)], 183)
    add_pat(183, [(0, 0.0, "A2", 0.80), (1, 0.0, "E3", 0.48), (2, 0.0, "G3", 0.46)], 186)

    # Bar 32 (D): warm, expansive rolled D-major home chord decaying naturally
    for delay, note, vel, ring in (
        (0.000, "D2",  0.86, 2.05),
        (0.024, "A2",  0.56, 1.95),
        (0.048, "D3",  0.54, 1.85),
        (0.072, "F#3", 0.52, 1.75),
        (0.096, "A3",  0.42, 1.65),
    ):
        events.append((186, delay, note, vel, ring, 197))

    return events


def build_squeezebox_score():
    """Sparse warm concertina/squeezebox answers in whistle rests & soft harmonic swells.

    Returns list of (start_tick, dur_ticks, notes_tuple, dyn, release_sec).
    """
    return [
        # Bar 4 rest: cheeky two-step A-major wink in the whistle breath
        (21, 1.0, ("A3", "C#4"),  0.46, 0.06),
        (22, 1.0, ("C#4", "E4"),  0.42, 0.07),
        # Bar 8 rest: gentle rising folk lead-in ushering in the Lifted Chorus
        (45, 1.0, ("F#3", "D4"),  0.44, 0.06),
        (46, 1.0, ("G3", "E4"),   0.46, 0.06),
        (47, 1.0, ("A3", "F#4"),  0.48, 0.07),

        # Section II (Chorus): light harmonic warmth + Bar 12 & 16 rest answers
        (57, 2.5, ("A3", "D4"),   0.38, 0.09),  # Bar 10 soft warmth under held F#4
        # Bar 12 rest (Bm): playful answering figure
        (69, 1.0, ("F#3", "D4"),  0.52, 0.06),
        (70, 1.0, ("A3", "E4"),   0.48, 0.06),
        (71, 1.0, ("B3", "F#4"),  0.50, 0.07),
        # Bars 13-15: soft sunlit bellows cushions (never competing with the whistle)
        (72, 2.5, ("G3", "B3"),   0.38, 0.10),
        (87, 2.5, ("G3", "C#4"),  0.40, 0.09),
        # Bar 16 rest: gentle descending glide into Bridge Bm
        (93, 2.0, ("F#3", "D4"),  0.46, 0.07),
        (95, 1.0, ("E3", "C#4"),  0.42, 0.06),

        # Section III (Bridge): genuine call-and-response in whistle rests (Bars 17-18)
        # Bar 17 whistle rests ticks 99-101:
        (99,  1.0, ("B3", "D4"),  0.54, 0.06),
        (100, 1.0, ("A3", "C#4"), 0.48, 0.06),
        (101, 1.0, ("F#3", "B3"), 0.50, 0.07),
        # Bar 18 whistle rests ticks 105-107:
        (105, 1.0, ("A3", "C#4"), 0.52, 0.06),
        (106, 1.0, ("G3", "B3"),  0.46, 0.06),
        (107, 1.0, ("E3", "A3"),  0.48, 0.07),
        # Bars 19-20: airy offbeat touches
        (111, 2.0, ("F#3", "A3"), 0.36, 0.08),
        (117, 2.5, ("G3", "C#4"), 0.40, 0.08),
        # Bar 23-24: gentle swell into the poised A7 hold, cutting cleanly before the stop
        (132, 2.5, ("G3", "B3"),  0.42, 0.08),
        (135, 2.5, ("A3", "C#4"), 0.46, 0.08),
        (138, 2.8, ("G3", "E4"),  0.52, 0.06),  # Cuts cleanly by tick 141 for silent stop!

        # Section IV (Developed Return & Finale): Bar 25 stays pure; blooms from Bar 26
        (150, 3.0, ("G3", "D4"),  0.40, 0.11),  # Bar 26 wave-crest cushion
        (156, 2.5, ("F#3", "D4"), 0.40, 0.09),  # Bar 27 Bm7 lift
        (159, 2.5, ("G3", "D4"),  0.42, 0.09),  # Bar 27 G lift
        (165, 2.2, ("G3", "C#4"), 0.38, 0.08),  # Bar 28 gentle push
        # Bars 29-32: warm breathing harmony through the closing cadence
        (168, 2.8, ("G3", "B3"),  0.40, 0.10),
        (171, 2.5, ("B3", "D4"),  0.42, 0.10),
        (174, 2.6, ("F#3", "A3"), 0.40, 0.09),
        (177, 2.6, ("F#3", "B3"), 0.38, 0.09),
        (180, 2.6, ("G3", "B3"),  0.40, 0.09),
        (183, 2.6, ("G3", "C#4"), 0.42, 0.10),
        # Bar 32: soft glowing tonic chord fading cleanly with whistle & guitar
        (186, 4.2, ("D3", "A3", "F#4"), 0.42, 0.38),
    ]


def render_squeezebox_note(buf, t_start, t_end, midi_note, dyn, release_sec, rng):
    """Synthesize one warm, woody folk concertina/squeezebox reed voice (non-buzzy)."""
    f0 = audition.midi_to_hz(midi_note)
    t_start = max(0.04, t_start + rng.uniform(-0.0025, 0.0025))
    dur = max(0.055, t_end - t_start)
    attack = min(0.046, 0.34 * dur)
    release = max(0.045, release_sec)

    start_idx = int(t_start * SAMPLE_RATE)
    n_samples = int((dur + release) * SAMPLE_RATE)
    if start_idx + n_samples > len(buf):
        n_samples = len(buf) - start_idx
    if n_samples <= 0:
        return

    # Gentle wooden free-reed spectrum (softly rolled off in higher registers)
    reg = max(0.0, min(1.0, (midi_note - 50.0) / 22.0))
    h1 = 1.00
    h2 = 0.45 * (1.0 - 0.24 * reg)
    h3 = 0.26 * (1.0 - 0.30 * reg)
    h4 = 0.11 * (1.0 - 0.40 * reg)
    h5 = 0.05 * (1.0 - 0.50 * reg)

    # Subtle +/- 2.1 cent dual-reed acoustic warmth (not wide musette)
    detune = 2.0 ** (2.1 / 1200.0)
    two_pi = 2.0 * math.pi
    inv_sr = 1.0 / SAMPLE_RATE
    step_a = two_pi * (f0 * detune) * inv_sr
    step_b = two_pi * (f0 / detune) * inv_sr
    phase_a = rng.uniform(0.0, two_pi)
    phase_b = rng.uniform(0.0, two_pi)

    # Warm wooden bellows-box low-pass (~1.45 kHz) + gentle DC blocker
    w_lp = two_pi * 1450.0 * inv_sr
    lp_alpha = w_lp / (1.0 + w_lp)
    lp_y = 0.0
    dc_x = 0.0
    dc_y = 0.0

    sustain_span = max(0.01, dur - attack)
    scale = 0.42 * dyn

    for i in range(n_samples):
        t = i * inv_sr
        if t < attack:
            env = 0.5 - 0.5 * math.cos(math.pi * t / attack)
        elif t < dur:
            u = (t - attack) / sustain_span
            env = 1.0 + 0.06 * math.sin(math.pi * u)
        else:
            v = min(1.0, (t - dur) / release)
            env = 0.5 + 0.5 * math.cos(math.pi * v)

        phase_a += step_a
        if phase_a >= two_pi:
            phase_a -= two_pi
        phase_b += step_b
        if phase_b >= two_pi:
            phase_b -= two_pi

        # 5 warm harmonics via Chebyshev recurrence for each gently detuned reed
        sa1 = math.sin(phase_a)
        ca1 = math.cos(phase_a)
        sa2 = 2.0 * sa1 * ca1
        ca2 = 2.0 * ca1 * ca1 - 1.0
        sa3 = sa2 * ca1 + ca2 * sa1
        sa4 = 2.0 * sa2 * ca2
        ca4 = 2.0 * ca2 * ca2 - 1.0
        sa5 = sa4 * ca1 + ca4 * sa1
        reed_a = h1 * sa1 + h2 * sa2 + h3 * sa3 + h4 * sa4 + h5 * sa5

        sb1 = math.sin(phase_b)
        cb1 = math.cos(phase_b)
        sb2 = 2.0 * sb1 * cb1
        cb2 = 2.0 * cb1 * cb1 - 1.0
        sb3 = sb2 * cb1 + cb2 * sb1
        sb4 = 2.0 * sb2 * cb2
        cb4 = 2.0 * cb2 * cb2 - 1.0
        sb5 = sb4 * cb1 + cb4 * sb1
        reed_b = h1 * sb1 + h2 * sb2 + h3 * sb3 + h4 * sb4 + h5 * sb5

        raw = 0.5 * (reed_a + reed_b)
        lp_y += lp_alpha * (raw - lp_y)
        dc_out = lp_y - dc_x + 0.997 * dc_y
        dc_x = lp_y
        dc_y = dc_out

        buf[start_idx + i] += dc_out * (scale * env)


def build_section_notes(time_map, total_sec, peak_linear):
    """Build deterministic cue-point & section documentation."""
    def sec(tk):
        return round(audition.tick_to_sec(time_map, tk), 3)

    peak_dbfs = round(20.0 * math.log10(max(peak_linear, 1e-9)), 2)
    return {
        "title": "Morning Tide (Developed Audio-Only Theme Audition)",
        "output_wav": "morning-tide-developed.wav",
        "key": "D Major",
        "meter": "6/8",
        "tempo_bpm_dotted_quarter": BPM_DOTTED_QUARTER,
        "bars": TOTAL_BARS,
        "duration_sec": round(total_sec, 3),
        "sample_rate_hz": SAMPLE_RATE,
        "peak_linear": round(peak_linear, 4),
        "peak_dbfs": peak_dbfs,
        "gains": {
            "whistle_lead": LEAD_GAIN,
            "nylon_pluck": ACCOMP_GAIN,
            "warm_squeezebox": COLOR_GAIN,
        },
        "sections": [
            {
                "name": "I. Head (Approved Hook & Smiling Resolution)",
                "bars": "1-8",
                "start_sec": sec(-1),
                "downbeat_sec": sec(0),
                "end_sec": sec(48),
                "notes": (
                    "Opens immediately with audition.PHRASE_A over rolling pluck, adds a "
                    "brief squeezebox wink in Bar 4's rest, then evolves PHRASE_B to close "
                    "brightly on D in Bar 8."
                ),
            },
            {
                "name": "II. Lifted Chorus (Original Answering Strain)",
                "bars": "9-16",
                "start_sec": sec(48),
                "end_sec": sec(96),
                "notes": (
                    "Answers the Head with nimble 1-1-1, 2-1 skips rising to E5 over a "
                    "playful offbeat plucked jig-bounce and warm squeezebox answers in "
                    "Bars 12 and 16."
                ),
            },
            {
                "name": "III. Sea-Breeze Bridge & Dramatic Stop",
                "bars": "17-24",
                "start_sec": sec(96),
                "held_note_sec": sec(138),
                "silent_stop_start_sec": sec(141),
                "solo_pickup_sec": sec(143),
                "end_sec": sec(144),
                "notes": (
                    "Thins out for call-and-response between whistle and squeezebox over "
                    "dry offbeat bass plucks, climbs through cascading thirds, holds C#5 "
                    "over a rolled A7 chord, then stops cleanly before the lone A3 pickup."
                ),
            },
            {
                "name": "IV. Developed Returning A & Finale",
                "bars": "25-32",
                "start_sec": sec(144),
                "cadence_arch_sec": sec(168),
                "final_tonic_sec": sec(186),
                "end_sec": round(total_sec, 3),
                "notes": (
                    "Returns to the Morning Tide hook out of silence, leaps upward in "
                    "Bar 27 (Bm7 -> G), and resolves through the enriched PHRASE_C cadence "
                    "with warm squeezebox harmony and an uncut rolled-D tail."
                ),
            },
        ],
    }


def main():
    time_map = build_time_map()
    total_sec = time_map[TOTAL_TICKS] + TAIL_SEC
    total_samples = int(round(total_sec * SAMPLE_RATE))

    # Compact 32-bit float buffers (~7 MB each) compatible with audition renderers
    lead_buf = array.array("f", [0.0]) * total_samples
    accomp_buf = array.array("f", [0.0]) * total_samples
    color_buf = array.array("f", [0.0]) * total_samples

    # Deterministic seeds for repeatable subtle human phrasing
    lead_rng = random.Random(20260411)
    accomp_rng = random.Random(20260412)
    color_rng = random.Random(20260413)

    # 1. Render wooden folk whistle lead
    lead_score = build_lead_score()
    last_idx = len(lead_score) - 1
    for idx, (tk, dur_tk, note, dyn, slur, phrase_end) in enumerate(lead_score):
        t0 = audition.tick_to_sec(time_map, tk)
        t1 = audition.tick_to_sec(time_map, tk + dur_tk)
        audition.render_lead_note(
            lead_buf, t0, t1, NOTE_MIDI[note], dyn, slur, phrase_end, idx == last_idx, lead_rng
        )

    # 2. Render lower plucked nylon accompaniment
    for tk, delay, note, vel, ring_sec, damp_tk in build_accompaniment_score():
        t0 = audition.tick_to_sec(time_map, tk) + delay
        t_damp = audition.tick_to_sec(time_map, damp_tk)
        audition.render_pluck(
            accomp_buf, t0, NOTE_MIDI[note], vel, ring_sec, t_damp, accomp_rng
        )

    # 3. Render sparse warm squeezebox/concertina color
    for tk, dur_tk, notes, dyn, rel_sec in build_squeezebox_score():
        t0 = audition.tick_to_sec(time_map, tk)
        t1 = audition.tick_to_sec(time_map, tk + dur_tk)
        voice_dyn = dyn / (1.0 + 0.28 * (len(notes) - 1))
        for note in notes:
            render_squeezebox_note(
                color_buf, t0, t1, NOTE_MIDI[note], voice_dyn, rel_sec, color_rng
            )

    audition.apply_gentle_edges(lead_buf)
    audition.apply_gentle_edges(accomp_buf)
    audition.apply_gentle_edges(color_buf)

    # 4. Fixed-gain mix in-place into lead_buf (no clipping, no extra buffer)
    peak = 0.0
    for i in range(total_samples):
        s = LEAD_GAIN * lead_buf[i] + ACCOMP_GAIN * accomp_buf[i] + COLOR_GAIN * color_buf[i]
        lead_buf[i] = s
        a = abs(s)
        if a > peak:
            peak = a

    audition.write_wav("morning-tide-developed.wav", lead_buf)

    notes_data = build_section_notes(time_map, total_sec, peak)
    with open("morning-tide-developed.json", "w", encoding="utf-8") as jf:
        json.dump(notes_data, jf, indent=2)
        jf.write("\n")


if __name__ == "__main__":
    main()
