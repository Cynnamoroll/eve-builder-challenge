"""
Harbor Guild — "Morning Tide" (78.000s Final Picture Score)
===========================================================
Score & Arrangement Information:
  Title:        Morning Tide — 78s Picture Score
  Key:          D Major
  Meter:        6/8 (compound duple maritime lilt)
  Tempo:        Dotted quarter = 102.0 BPM (eighth ~ 0.1961 s, bar ~ 1.1765 s)
  Length:       64 continuous bars + pickup + expressive pauses/ritard + natural decay
                (exact 78.000 s / 3,439,800 samples at 44.1 kHz)
  Output:       morning-tide-picture.wav (44.1 kHz, 16-bit PCM mono, verified headroom)
                morning-tide-picture.json (deterministic form, cue timings & peak report)

Continuous 64-Bar Form Mapped to Locked 78.000s Picture:
  I.   Bars  1-8  (~0.24 - 9.87 s)   Head (PHRASE_A + evolved PHRASE_B):
       Harbor play (0-6 s) flowing smoothly into Eve investigation (6-12.5 s).
  II.  Bars  9-12 (~9.87 - 14.63 s)  Eve's Inquiry & Graceful Approval Pause:
       Intimate Bm7/Em7 questioning turn lightening gracefully across 12.65-14.25 s
       (open breath, bell-like pluck touch, warm concertina nod).
  III. Bars 13-20 (~14.63 - 24.06 s) Lifted Chorus:
       Testing / changed hand (15-30 s) opens with the approved answering chorus,
       buoyant offbeat jig-bounce pluck, E5 peak, and sparse concertina echoes.
  IV.  Bars 21-28 (~24.06 - 33.49 s) Changed-Hand Variation -> Win Rates Lift:
       Playful syncopated development (Bars 21-24) blossoming seamlessly at Bar 26
       (~29.95 s) into the sunlit Win Rates reveal (30-40.4 s).
  V.   Bars 29-36 (~33.49 - 42.93 s) Win-Rates Stride -> Mixed Batches Pivot:
       High-spirited chorus variation (Bars 29-34) pivoting crisply at Bar 35
       (~40.56 s, pickup ~40.37 s) into Mixed Batches (40.4-49.8 s).
  VI.  Bars 37-44 (~42.93 - 52.36 s) Sea-Breeze Bridge -> Arena Duel Launch:
       Approved sparse whistle/concertina call-and-response (Bars 37-40), rising
       swell (Bars 41-42), launching right at Bar 43 (~49.99 s, pickup ~49.80 s)
       into Arena Duel (49.8-60.8 s) on the exact same tune and 6/8 pulse.
  VII. Bars 45-52 (~52.36 - 61.97 s) Arena Duel Peak & Dramatic Bridge Stop:
       Spirited weaving of Head and Chorus motifs climbing through cascading thirds
       to the approved held C#5 over rolled A7 (~60.60 s), crisp silent stop, and
       lone solo A3 pickup (~61.77 s).
  VIII.Bars 53-56 (~61.97 - 66.69 s) Portability (Breezy Open-Air Return):
       Stripped-back, nimble Morning Tide return across Portability (60.8-66.8 s),
       gathering warmth to usher home.
  IX.  Bars 57-64 (~66.69 - 78.00 s) Harbor Return & Beloved Finale:
       Full approved Returning A (PHRASE_A bars 1-2 + Bar 59 D5-B4 skyward leap)
       into enriched PHRASE_C, warm closing ritardando, tonic D at ~75.03 s, and
       complete natural rolled-D decay before 78.000 s.
"""

import array
import json
import math
import random

import audition
import develop

SAMPLE_RATE = audition.SAMPLE_RATE
TARGET_DURATION_SEC = 78.0
TOTAL_SAMPLES = int(round(TARGET_DURATION_SEC * SAMPLE_RATE))

BPM_DOTTED_QUARTER = 102.0
EIGHTH_SEC = 60.0 / (BPM_DOTTED_QUARTER * 3.0)
LEAD_IN_SEC = develop.LEAD_IN_SEC
TOTAL_BARS = 64
TOTAL_TICKS = TOTAL_BARS * 6  # 384 eighth-note ticks

# Preserve approved mix balance (whistle + pluck spine, concertina secondary)
LEAD_GAIN = develop.LEAD_GAIN
ACCOMP_GAIN = develop.ACCOMP_GAIN
COLOR_GAIN = develop.COLOR_GAIN

# Guaranteed headroom ceiling (-1.00 dBFS) enforced before WAV write
SAFE_PEAK_CEILING = 0.891
FINAL_FADE_OUT_SEC = 0.18

NOTE_MIDI = dict(develop.NOTE_MIDI)
NOTE_MIDI.setdefault("E5", 76)


def build_time_map():
    """Shared 6/8 maritime lilt timeline indexed by eighth-note tick (-1..400)."""
    lilt = (1.018, 0.988, 0.994, 1.012, 0.990, 0.998)
    times = {-1: LEAD_IN_SEC}
    t = LEAD_IN_SEC

    phrase_joint_ticks = {
        20, 44, 92, 116, 140, 164, 188, 212, 236, 260, 284, 332,
    }
    approval_ease = {
        65: 1.04,
        66: 1.05,
        67: 1.06,
        68: 1.06,
        69: 1.05,
        70: 1.04,
    }
    stop_hold_ease = {
        306: 1.04,
        307: 1.14,
        308: 1.28,
        309: 1.25,
        310: 1.22,
        311: 1.04,
    }
    closing_ritard = {
        374: 1.04,
        375: 1.09,
        376: 1.16,
        377: 1.24,
    }

    for tick in range(-1, TOTAL_TICKS + 16):
        step = EIGHTH_SEC
        if tick >= 0:
            step *= lilt[tick % 6]

        if tick in phrase_joint_ticks:
            step *= 1.05
        elif tick in approval_ease:
            step *= approval_ease[tick]
        elif tick in stop_hold_ease:
            step *= stop_hold_ease[tick]
        elif tick in closing_ritard:
            step *= closing_ritard[tick]
        elif tick >= 378:
            step *= 1.08

        t += step
        times[tick + 1] = t

    return times


def build_lead_score():
    """64-bar continuous whistle score anchored to Morning Tide's approved phrases."""
    # --- SECTION I (Bars 1-8, ticks -1..47): Head (Harbor Play -> Eve) ---
    head_a = list(audition.PHRASE_A)
    head_b_opening = [ev for ev in audition.PHRASE_B if ev[0] < 36]
    head_b_close = [
        (36, 2.0, "F#4", 0.84, False, False),
        (38, 1.0, "A4",  0.86, True,  False),
        (39, 2.0, "G4",  0.80, False, False),
        (41, 1.0, "E4",  0.76, True,  False),
        (42, 3.0, "D4",  0.78, False, True),
    ]

    # --- SECTION II (Bars 9-12, ticks 48..71): Eve's Inquiry & Approval Pause ---
    eve_and_pause = [
        # Bar 9 (Bm7 -> F#m7): reflective questioning motif
        (48, 2.0, "F#4", 0.76, False, False),
        (50, 1.0, "B4",  0.80, True,  False),
        (51, 2.0, "A4",  0.76, False, False),
        (53, 1.0, "F#4", 0.72, True,  False),
        # Bar 10 (G -> Em7): gentle downward inquiry
        (54, 1.0, "G4",  0.76, False, False),
        (55, 1.0, "A4",  0.74, True,  False),
        (56, 1.0, "B4",  0.78, True,  False),
        (57, 2.0, "G4",  0.74, False, False),
        (59, 1.0, "E4",  0.70, True,  False),
        # Bar 11 (Em7 -> A7sus4): softens gracefully into Approval Pause (~12.65 s)
        (60, 1.0, "F#4", 0.72, False, False),
        (61, 1.0, "G4",  0.74, True,  False),
        (62, 1.0, "B4",  0.70, True,  False),
        (63, 2.8, "A4",  0.64, False, True),
        # Bar 12: whistle rests peacefully in open air (ticks 66-70) for approval nod
        (71, 1.0, "A4",  0.76, False, False),
    ]

    # --- SECTION III (Bars 13-20, ticks 72..119): Approved Lifted Chorus ---
    chorus = [
        # Bar 13 (G)
        (72,  1.0, "B4",  0.86, False, False),
        (73,  1.0, "A4",  0.78, True,  False),
        (74,  1.0, "B4",  0.84, True,  False),
        (75,  2.0, "D5",  0.95, False, False),
        (77,  1.0, "B4",  0.82, True,  False),
        # Bar 14 (D/F#)
        (78,  1.0, "A4",  0.84, False, False),
        (79,  1.0, "B4",  0.80, True,  False),
        (80,  1.0, "A4",  0.78, True,  False),
        (81,  3.0, "F#4", 0.82, False, False),
        # Bar 15 (Em7 -> A7)
        (84,  1.0, "G4",  0.82, False, False),
        (85,  1.0, "F#4", 0.76, True,  False),
        (86,  1.0, "G4",  0.82, True,  False),
        (87,  2.0, "A4",  0.88, False, False),
        (89,  1.0, "C#5", 0.92, True,  False),
        # Bar 16 (Bm): warm deceptive arrival + concertina echo rest
        (90,  3.0, "B4",  0.90, False, True),
        # Bar 17 (G): radiant high crest reaching E5
        (96,  1.0, "B4",  0.88, False, False),
        (97,  1.0, "D5",  0.92, True,  False),
        (98,  1.0, "E5",  0.97, True,  False),
        (99,  2.0, "D5",  0.94, False, False),
        (101, 1.0, "B4",  0.84, True,  False),
        # Bar 18 (F#m7 -> Bm7)
        (102, 2.0, "C#5", 0.90, False, False),
        (104, 1.0, "A4",  0.80, True,  False),
        (105, 2.0, "B4",  0.88, False, False),
        (107, 1.0, "D5",  0.94, True,  False),
        # Bar 19 (Em7 -> A7)
        (108, 1.0, "E5",  0.96, False, False),
        (109, 1.0, "D5",  0.86, True,  False),
        (110, 1.0, "B4",  0.82, True,  False),
        (111, 2.0, "C#5", 0.90, False, False),
        (113, 1.0, "A4",  0.82, True,  False),
        # Bar 20 (D): bright tonic landing + rest into Changed Hand
        (114, 3.0, "D5",  0.92, False, True),
    ]

    # --- SECTION IV (Bars 21-28, ticks 120..167): Changed Hand -> Win Rates Lift ---
    changed_hand_and_lift = [
        # Bar 21 (Bm7): playful changed-hand variation
        (120, 1.0, "B4",  0.84, False, False),
        (121, 1.0, "D5",  0.88, True,  False),
        (122, 1.0, "B4",  0.80, True,  False),
        (123, 2.0, "A4",  0.82, False, False),
        (125, 1.0, "F#4", 0.78, True,  False),
        # Bar 22 (G): lively rebounding skips
        (126, 2.0, "G4",  0.84, False, False),
        (128, 1.0, "B4",  0.86, True,  False),
        (129, 1.0, "D5",  0.90, False, False),
        (130, 1.0, "B4",  0.82, True,  False),
        (131, 1.0, "G4",  0.78, True,  False),
        # Bar 23 (D/F# -> Em7): climbing turn
        (132, 2.0, "A4",  0.84, False, False),
        (134, 1.0, "F#4", 0.78, True,  False),
        (135, 1.0, "G4",  0.82, False, False),
        (136, 1.0, "A4",  0.84, True,  False),
        (137, 1.0, "B4",  0.88, True,  False),
        # Bar 24 (A7): breath + familiar A3 pickup
        (138, 3.0, "A4",  0.86, False, True),
        (143, 1.0, "A3",  0.74, False, False),
        # Bar 25 (D): developed Morning Tide rising-fifth contour
        (144, 2.0, "D4",  0.86, False, False),
        (146, 1.0, "F#4", 0.82, True,  False),
        (147, 2.0, "A4",  0.90, False, False),
        (149, 1.0, "B4",  0.88, True,  False),
        # Bar 26 (G, ~29.95 s): bright Win Rates bloom
        (150, 2.0, "D5",  0.95, False, False),
        (152, 1.0, "B4",  0.86, True,  False),
        (153, 1.0, "D5",  0.94, False, False),
        (154, 1.0, "E5",  0.96, True,  False),
        (155, 1.0, "D5",  0.90, True,  False),
        # Bar 27 (Bm7 -> G): buoyant arch
        (156, 2.0, "B4",  0.88, False, False),
        (158, 1.0, "A4",  0.82, True,  False),
        (159, 2.0, "B4",  0.90, False, False),
        (161, 1.0, "D5",  0.94, True,  False),
        # Bar 28 (D/F# -> A7): turn into Win Rates Stride
        (162, 2.0, "A4",  0.88, False, False),
        (164, 1.0, "F#4", 0.80, True,  False),
        (165, 2.0, "E4",  0.82, False, False),
        (167, 1.0, "A4",  0.84, True,  False),
    ]

    # --- SECTION V (Bars 29-36, ticks 168..215): Win Rates Stride -> Mixed Batches ---
    win_rates_to_batches = [
        # Bar 29 (G): high-water chorus variation
        (168, 2.0, "D5",  0.94, False, False),
        (170, 1.0, "B4",  0.84, True,  False),
        (171, 1.0, "G4",  0.82, False, False),
        (172, 1.0, "A4",  0.84, True,  False),
        (173, 1.0, "B4",  0.88, True,  False),
        # Bar 30 (D/F#)
        (174, 2.0, "A4",  0.88, False, False),
        (176, 1.0, "D5",  0.94, True,  False),
        (177, 2.0, "F#4", 0.84, False, False),
        (179, 1.0, "A4",  0.84, True,  False),
        # Bar 31 (Em7 -> A7)
        (180, 1.0, "B4",  0.88, False, False),
        (181, 1.0, "A4",  0.82, True,  False),
        (182, 1.0, "G4",  0.82, True,  False),
        (183, 2.0, "A4",  0.88, False, False),
        (185, 1.0, "C#5", 0.92, True,  False),
        # Bar 32 (D): confident tonic + concertina glide rest
        (186, 3.0, "D5",  0.94, False, True),
        # Bar 33 (Bm7 -> F#m7): breezy descending step
        (192, 2.0, "B4",  0.84, False, False),
        (194, 1.0, "D5",  0.88, True,  False),
        (195, 2.0, "C#5", 0.84, False, False),
        (197, 1.0, "A4",  0.78, True,  False),
        # Bar 34 (G -> A7): nimble pivot toward Mixed Batches (~40.4 s)
        (198, 2.0, "B4",  0.82, False, False),
        (200, 1.0, "G4",  0.76, True,  False),
        (201, 2.0, "A4",  0.80, False, False),
        (203, 1.0, "E4",  0.74, True,  False),
        # Bar 35 (D -> Bm7, ~40.56 s): agile Mixed Batches banter
        (204, 1.0, "F#4", 0.82, False, False),
        (205, 1.0, "A4",  0.84, True,  False),
        (206, 1.0, "F#4", 0.78, True,  False),
        (207, 2.0, "B4",  0.84, False, False),
        (209, 1.0, "A4",  0.78, True,  False),
        # Bar 36 (G -> A7): opening into sparse Sea-Breeze Bridge
        (210, 1.0, "G4",  0.80, False, False),
        (211, 1.0, "B4",  0.82, True,  False),
        (212, 1.0, "G4",  0.76, True,  False),
        (213, 2.0, "A4",  0.80, False, True),
    ]

    # --- SECTION VI (Bars 37-44, ticks 216..263): Sea-Breeze Bridge -> Arena Duel ---
    bridge_to_duel = [
        # Bar 37 (Bm): sparse call (rests 219-221 for warm concertina echo)
        (216, 1.0, "B4",  0.74, False, False),
        (217, 1.0, "A4",  0.70, True,  False),
        (218, 1.0, "F#4", 0.72, False, True),
        # Bar 38 (A): echoing call (rests 225-227 for warm concertina echo)
        (222, 1.0, "A4",  0.72, False, False),
        (223, 1.0, "G4",  0.68, True,  False),
        (224, 1.0, "E4",  0.70, False, True),
        # Bar 39 (G -> D/F#): playful thirds rejoining
        (228, 2.0, "G4",  0.78, False, False),
        (230, 1.0, "B4",  0.82, True,  False),
        (231, 2.0, "A4",  0.80, False, False),
        (233, 1.0, "F#4", 0.76, True,  False),
        # Bar 40 (Em7 -> A7): gathering breeze
        (234, 1.0, "E4",  0.76, False, False),
        (235, 1.0, "F#4", 0.78, True,  False),
        (236, 1.0, "G4",  0.82, True,  False),
        (237, 3.0, "A4",  0.86, False, False),
        # Bar 41 (Bm7 -> F#m7): rising sea-swell
        (240, 2.0, "B4",  0.86, False, False),
        (242, 1.0, "D5",  0.92, True,  False),
        (243, 2.0, "C#5", 0.88, False, False),
        (245, 1.0, "A4",  0.82, True,  False),
        # Bar 42 (G -> A7): eager climb launching Arena Duel (~49.80 s)
        (246, 1.0, "G4",  0.84, False, False),
        (247, 1.0, "A4",  0.86, True,  False),
        (248, 1.0, "B4",  0.90, True,  False),
        (249, 2.0, "C#5", 0.92, False, False),
        (251, 1.0, "A4",  0.88, True,  False),
        # Bar 43 (D -> G, ~49.99 s): Arena Duel opens on same tune & pulse
        (252, 2.0, "D5",  0.94, False, False),
        (254, 1.0, "A4",  0.86, True,  False),
        (255, 2.0, "B4",  0.92, False, False),
        (257, 1.0, "D5",  0.96, True,  False),
        # Bar 44 (Bm7 -> A7): crisp dueling answer
        (258, 1.0, "D5",  0.94, False, False),
        (259, 1.0, "B4",  0.86, True,  False),
        (260, 1.0, "A4",  0.84, True,  False),
        (261, 2.0, "C#5", 0.92, False, False),
        (263, 1.0, "A4",  0.84, True,  False),
    ]

    # --- SECTION VII (Bars 45-52, ticks 264..311): Arena Duel Peak & Poised Stop ---
    duel_peak_and_stop = [
        # Bar 45 (G): radiant E5 peak weaving Chorus into Duel
        (264, 1.0, "B4",  0.90, False, False),
        (265, 1.0, "D5",  0.94, True,  False),
        (266, 1.0, "E5",  0.97, True,  False),
        (267, 2.0, "D5",  0.94, False, False),
        (269, 1.0, "B4",  0.86, True,  False),
        # Bar 46 (D/F# -> Bm7): agile parry
        (270, 1.0, "A4",  0.88, False, False),
        (271, 1.0, "B4",  0.86, True,  False),
        (272, 1.0, "A4",  0.84, True,  False),
        (273, 2.0, "B4",  0.90, False, False),
        (275, 1.0, "D5",  0.94, True,  False),
        # Bar 47 (Em7 -> A7): crisp sailor's turn
        (276, 1.0, "E5",  0.96, False, False),
        (277, 1.0, "D5",  0.88, True,  False),
        (278, 1.0, "B4",  0.86, True,  False),
        (279, 2.0, "C#5", 0.92, False, False),
        (281, 1.0, "A4",  0.86, True,  False),
        # Bar 48 (D -> F#m7): bright springboard into climbing thirds
        (282, 2.0, "D5",  0.94, False, False),
        (284, 1.0, "A4",  0.84, True,  False),
        (285, 2.0, "C#5", 0.90, False, False),
        (287, 1.0, "A4",  0.84, True,  False),
        # Bar 49 (Bm7 -> F#m7): approved Bridge sea-swell
        (288, 2.0, "B4",  0.88, False, False),
        (290, 1.0, "D5",  0.94, True,  False),
        (291, 2.0, "C#5", 0.90, False, False),
        (293, 1.0, "A4",  0.82, True,  False),
        # Bar 50 (G -> D/F#): cascading thirds
        (294, 2.0, "B4",  0.88, False, False),
        (296, 1.0, "G4",  0.80, True,  False),
        (297, 2.0, "A4",  0.84, False, False),
        (299, 1.0, "F#4", 0.78, True,  False),
        # Bar 51 (Em7 -> A7): eager climb to the stop
        (300, 1.0, "E4",  0.82, False, False),
        (301, 1.0, "F#4", 0.84, True,  False),
        (302, 1.0, "G4",  0.88, True,  False),
        (303, 2.0, "A4",  0.92, False, False),
        (305, 1.0, "B4",  0.95, True,  False),
        # Bar 52 (A7, ~60.60 s): held C#5 -> crisp silent stop -> lone solo A3 pickup
        (306, 3.0, "C#5", 0.95, False, True),
        (311, 1.0, "A3",  0.72, False, False),
    ]

    # --- SECTION VIII (Bars 53-56, ticks 312..335): Portability (Breezy Return) ---
    portability = [
        # Bar 53 (D): light, airy contour of Morning Tide
        (312, 2.0, "D4",  0.80, False, False),
        (314, 1.0, "F#4", 0.78, True,  False),
        (315, 2.0, "A4",  0.82, False, False),
        (317, 1.0, "F#4", 0.76, True,  False),
        # Bar 54 (G): nimble floating lift
        (318, 2.0, "G4",  0.80, False, False),
        (320, 1.0, "B4",  0.84, True,  False),
        (321, 2.0, "D5",  0.86, False, False),
        (323, 1.0, "B4",  0.78, True,  False),
        # Bar 55 (Bm7 -> F#m7): open-air glide homeward
        (324, 2.0, "A4",  0.80, False, False),
        (326, 1.0, "F#4", 0.76, True,  False),
        (327, 2.0, "A4",  0.80, False, False),
        (329, 1.0, "F#4", 0.76, True,  False),
        # Bar 56 (Em7 -> A7): gentle breath + A3 pickup into Harbor Return (~66.69 s)
        (330, 2.0, "G4",  0.80, False, False),
        (332, 1.0, "F#4", 0.76, True,  False),
        (333, 2.0, "E4",  0.76, False, True),
        (335, 1.0, "A3",  0.74, False, False),
    ]

    # --- SECTION IX (Bars 57-64, ticks 336..383): Harbor Return & Beloved Finale ---
    return_a_head = [
        (tk + 336, dur, note, min(0.98, dyn + 0.03), sl, pe)
        for (tk, dur, note, dyn, sl, pe) in audition.PHRASE_A
        if 0 <= tk < 12
    ]
    return_a_dev = [
        # Bar 59 (Bm7 -> G): approved skyward leap (D5-B4)
        (348, 2.0, "A4",  0.88, False, False),
        (350, 1.0, "F#4", 0.80, True,  False),
        (351, 2.0, "D5",  0.96, False, False),
        (353, 1.0, "B4",  0.86, True,  False),
        # Bar 60 (D/F# -> A7): playful dip feeding seamlessly into PHRASE_C pickup (359)
        (354, 2.0, "A4",  0.86, False, False),
        (356, 1.0, "F#4", 0.78, True,  False),
        (357, 2.0, "E4",  0.78, False, False),
    ]
    finale_c = [
        (tk + 288, dur, note, min(0.98, dyn + 0.02), sl, pe)
        for (tk, dur, note, dyn, sl, pe) in audition.PHRASE_C
    ]

    return (
        head_a
        + head_b_opening
        + head_b_close
        + eve_and_pause
        + chorus
        + changed_hand_and_lift
        + win_rates_to_batches
        + bridge_to_duel
        + duel_peak_and_stop
        + portability
        + return_a_head
        + return_a_dev
        + finale_c
    )


def build_accompaniment_score():
    """64-bar nylon pluck spine adapting organically across every picture beat."""
    events = []  # (tick, extra_delay_sec, note, velocity, ring_sec, damp_tick)

    def add_pat(bar_tick, pattern, damp_tick, ring_sec=1.12):
        for offset, delay, note, vel in pattern:
            events.append((bar_tick + offset, delay, note, vel, ring_sec, damp_tick))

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
    roll_D_lift = [
        (0, 0.0, "D2", 0.88), (1, 0.0, "A2", 0.50), (2, 0.0, "D3", 0.48),
        (3, 0.0, "F#3", 0.64), (3, 0.010, "A3", 0.42), (4, 0.0, "D3", 0.46), (5, 0.0, "A2", 0.46),
    ]
    roll_G_lift = [
        (0, 0.0, "G2", 0.86), (1, 0.0, "B2", 0.50), (2, 0.0, "D3", 0.50),
        (3, 0.0, "G3", 0.64), (3, 0.010, "B3", 0.42), (4, 0.0, "D3", 0.46), (5, 0.0, "B2", 0.46),
    ]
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

    # --- SECTION I: HEAD (Bars 1-8, ticks 0..47) ---
    add_pat(0, roll_D, 6)
    add_pat(6, roll_G, 12)
    add_pat(12, roll_D, 18)
    add_pat(18, roll_A_breath, 23.5)

    add_pat(24, roll_Bm7, 30)
    add_pat(30, roll_G, 36)
    add_pat(36, [(0, 0.0, "F#2", 0.84), (1, 0.0, "D3", 0.48), (2, 0.0, "A3", 0.50)], 39)
    add_pat(39, [(0, 0.0, "A2", 0.80), (1, 0.0, "E3", 0.48), (2, 0.0, "G3", 0.46)], 42)
    add_pat(42, [(0, 0.0, "D2", 0.82), (1, 0.0, "A2", 0.46), (2, 0.0, "D3", 0.44),
                 (3, 0.0, "F#3", 0.48)], 46.5)
    events.append((47, 0.0, "C#3", 0.44, 0.55, 48.0))

    # --- SECTION II: EVE'S INQUIRY & APPROVAL PAUSE (Bars 9-12, ticks 48..71) ---
    # Bars 9-10: lighter inquisitive offbeats
    add_pat(48, [(0, 0.0, "B2", 0.74), (2, 0.0, "F#3", 0.44), (2, 0.010, "D4", 0.36)], 51, 0.95)
    add_pat(51, [(0, 0.0, "F#2", 0.72), (2, 0.0, "C#3", 0.44), (2, 0.010, "A3", 0.36)], 54, 0.95)
    add_pat(54, [(0, 0.0, "G2", 0.74), (2, 0.0, "D3", 0.44), (2, 0.010, "B3", 0.36)], 57, 0.95)
    add_pat(57, [(0, 0.0, "E2", 0.72), (2, 0.0, "B2", 0.44), (2, 0.010, "G3", 0.36)], 60, 0.95)
    # Bar 11: lightens gracefully into Approval Pause at tick 63 (~12.81 s)
    add_pat(60, [(0, 0.0, "E2", 0.68), (2, 0.0, "B2", 0.40)], 63, 0.85)
    for delay, note, vel in ((0.000, "A2", 0.60), (0.018, "E3", 0.38), (0.036, "A3", 0.34)):
        events.append((63, delay, note, vel, 1.05, 66.0))
    # Bar 12: whisper-soft open-fifth bell touch during Approval Pause (~13.41-14.23 s)
    for delay, note, vel in ((0.000, "D3", 0.48), (0.022, "A3", 0.34)):
        events.append((66, delay, note, vel, 1.10, 71.0))

    # --- SECTION III: LIFTED CHORUS (Bars 13-20, ticks 72..119) ---
    add_pat(72, jig_G, 78)
    add_pat(78, jig_DFs, 84)
    add_pat(84, [(0, 0.0, "E2", 0.82), (2, 0.0, "B2", 0.50), (2, 0.011, "G3", 0.46)], 87)
    add_pat(87, [(0, 0.0, "A2", 0.82), (1, 0.0, "E3", 0.46), (2, 0.0, "G3", 0.48)], 90)
    add_pat(90, [(0, 0.0, "B2", 0.84), (2, 0.0, "F#3", 0.50), (2, 0.011, "D4", 0.44),
                 (3, 0.0, "F#3", 0.46)], 94.5)

    add_pat(96, jig_G, 102)
    add_pat(102, [(0, 0.0, "F#2", 0.82), (2, 0.0, "C#3", 0.50), (2, 0.011, "A3", 0.46)], 105)
    add_pat(105, [(0, 0.0, "B2", 0.80), (1, 0.0, "F#3", 0.48), (2, 0.0, "A3", 0.46)], 108)
    add_pat(108, [(0, 0.0, "E2", 0.82), (2, 0.0, "B2", 0.50), (2, 0.011, "G3", 0.46)], 111)
    add_pat(111, [(0, 0.0, "A2", 0.82), (1, 0.0, "E3", 0.48), (2, 0.0, "G3", 0.48)], 114)
    add_pat(114, [(0, 0.0, "D2", 0.84), (2, 0.0, "A2", 0.48), (2, 0.011, "F#3", 0.46),
                  (3, 0.0, "D3", 0.50)], 118.5)
    events.append((119, 0.0, "C#3", 0.48, 0.55, 120.0))

    # --- SECTION IV: CHANGED HAND -> WIN RATES LIFT (Bars 21-28, ticks 120..167) ---
    add_pat(120, [
        (0, 0.0, "B2", 0.82), (2, 0.0, "F#3", 0.50), (2, 0.010, "D4", 0.42),
        (3, 0.0, "F#3", 0.60), (4, 0.0, "A3", 0.44), (5, 0.0, "F#3", 0.44),
    ], 126)
    add_pat(126, jig_G, 132)
    add_pat(132, [(0, 0.0, "F#2", 0.82), (1, 0.0, "D3", 0.48), (2, 0.0, "A3", 0.48)], 135)
    add_pat(135, [(0, 0.0, "E2", 0.82), (1, 0.0, "B2", 0.48), (2, 0.0, "G3", 0.48)], 138)
    add_pat(138, roll_A_breath, 143.0)

    # Bars 25-28: warm stride blooming into Win Rates at Bar 26 (~29.95 s)
    add_pat(144, roll_D_lift, 150)
    add_pat(150, roll_G_lift, 156)
    add_pat(156, [(0, 0.0, "B2", 0.84), (1, 0.0, "F#3", 0.50), (2, 0.0, "A3", 0.48)], 159)
    add_pat(159, [(0, 0.0, "G2", 0.84), (1, 0.0, "D3", 0.50), (2, 0.0, "B3", 0.48)], 162)
    add_pat(162, [(0, 0.0, "F#2", 0.84), (1, 0.0, "D3", 0.48), (2, 0.0, "A3", 0.48)], 165)
    add_pat(165, [(0, 0.0, "A2", 0.82), (1, 0.0, "E3", 0.48), (2, 0.0, "G3", 0.48)], 168)

    # --- SECTION V: WIN RATES STRIDE -> MIXED BATCHES PIVOT (Bars 29-36, ticks 168..215) ---
    add_pat(168, jig_G, 174)
    add_pat(174, jig_DFs, 180)
    add_pat(180, [(0, 0.0, "E2", 0.82), (2, 0.0, "B2", 0.50), (2, 0.011, "G3", 0.46)], 183)
    add_pat(183, [(0, 0.0, "A2", 0.82), (1, 0.0, "E3", 0.48), (2, 0.0, "G3", 0.48)], 186)
    add_pat(186, [(0, 0.0, "D2", 0.84), (2, 0.0, "A2", 0.48), (2, 0.011, "F#3", 0.46),
                  (3, 0.0, "D3", 0.50)], 190.5)
    events.append((191, 0.0, "C#3", 0.46, 0.55, 192.0))

    add_pat(192, [(0, 0.0, "B2", 0.80), (1, 0.0, "F#3", 0.46), (2, 0.0, "D4", 0.44)], 195)
    add_pat(195, [(0, 0.0, "F#2", 0.78), (1, 0.0, "C#3", 0.46), (2, 0.0, "A3", 0.44)], 198)
    add_pat(198, [(0, 0.0, "G2", 0.80), (1, 0.0, "D3", 0.46), (2, 0.0, "B3", 0.44)], 201)
    add_pat(201, [(0, 0.0, "A2", 0.80), (1, 0.0, "E3", 0.46), (2, 0.0, "G3", 0.46)], 204)

    # Bars 35-36 (~40.56 s): crisp dry offbeat skips for Mixed Batches
    add_pat(204, [(0, 0.0, "D2", 0.80), (2, 0.0, "A2", 0.48), (2, 0.010, "F#3", 0.42)], 207, 0.92)
    add_pat(207, [(0, 0.0, "B2", 0.78), (2, 0.0, "F#3", 0.46), (2, 0.010, "D4", 0.40)], 210, 0.92)
    add_pat(210, [(0, 0.0, "G2", 0.78), (2, 0.0, "D3", 0.46), (2, 0.010, "B3", 0.40)], 213, 0.92)
    add_pat(213, [(0, 0.0, "A2", 0.78), (2, 0.0, "E3", 0.46), (2, 0.010, "G3", 0.42)], 215.5, 0.88)

    # --- SECTION VI: SEA-BREEZE BRIDGE -> ARENA DUEL LAUNCH (Bars 37-44, ticks 216..263) ---
    # Bars 37-38: airy call-and-response (pluck stops at beat 2 so concertina rings)
    add_pat(216, [(0, 0.0, "B2", 0.78), (2, 0.0, "F#3", 0.46), (2, 0.010, "D4", 0.40)], 219.0, 0.85)
    add_pat(222, [(0, 0.0, "A2", 0.76), (2, 0.0, "E3", 0.46), (2, 0.010, "C#4", 0.38)], 225.0, 0.85)
    # Bars 39-40: walking bass with crisp offbeat skips
    add_pat(228, [(0, 0.0, "G2", 0.80), (2, 0.0, "D3", 0.48), (2, 0.010, "B3", 0.42)], 231)
    add_pat(231, [(0, 0.0, "F#2", 0.80), (2, 0.0, "D3", 0.48), (2, 0.010, "A3", 0.42)], 234)
    add_pat(234, [(0, 0.0, "E2", 0.80), (2, 0.0, "B2", 0.48), (2, 0.010, "G3", 0.44)], 237)
    add_pat(237, [(0, 0.0, "A2", 0.82), (1, 0.0, "E3", 0.46), (2, 0.0, "G3", 0.48)], 240)
    # Bars 41-42: gathering swell into Arena Duel
    add_pat(240, [(0, 0.0, "B2", 0.82), (1, 0.0, "F#3", 0.48), (2, 0.0, "D4", 0.46)], 243)
    add_pat(243, [(0, 0.0, "F#2", 0.80), (1, 0.0, "C#3", 0.48), (2, 0.0, "A3", 0.46)], 246)
    add_pat(246, [(0, 0.0, "G2", 0.84), (1, 0.0, "D3", 0.50), (2, 0.0, "B3", 0.48)], 249)
    add_pat(249, [(0, 0.0, "A2", 0.86), (1, 0.0, "E3", 0.50), (2, 0.0, "G3", 0.50)], 252)
    # Bars 43-44 (~49.99 s): crisp, driving Arena Duel stride (same 6/8 pulse!)
    add_pat(252, [(0, 0.0, "D2", 0.88), (2, 0.0, "A2", 0.52), (2, 0.010, "F#3", 0.48)], 255)
    add_pat(255, [(0, 0.0, "G2", 0.86), (2, 0.0, "D3", 0.52), (2, 0.010, "B3", 0.48)], 258)
    add_pat(258, [(0, 0.0, "B2", 0.84), (2, 0.0, "F#3", 0.50), (2, 0.010, "D4", 0.46)], 261)
    add_pat(261, [(0, 0.0, "A2", 0.86), (1, 0.0, "E3", 0.50), (2, 0.0, "G3", 0.50)], 264)

    # --- SECTION VII: ARENA DUEL PEAK & DRAMATIC STOP (Bars 45-52, ticks 264..311) ---
    add_pat(264, jig_G, 270)
    add_pat(270, [(0, 0.0, "F#2", 0.84), (2, 0.0, "D3", 0.52), (2, 0.010, "A3", 0.46)], 273)
    add_pat(273, [(0, 0.0, "B2", 0.84), (1, 0.0, "F#3", 0.50), (2, 0.0, "D4", 0.48)], 276)
    add_pat(276, [(0, 0.0, "E2", 0.84), (2, 0.0, "B2", 0.52), (2, 0.010, "G3", 0.48)], 279)
    add_pat(279, [(0, 0.0, "A2", 0.84), (1, 0.0, "E3", 0.50), (2, 0.0, "G3", 0.50)], 282)
    add_pat(282, [(0, 0.0, "D2", 0.86), (2, 0.0, "A2", 0.50), (2, 0.010, "F#3", 0.48)], 285)
    add_pat(285, [(0, 0.0, "F#2", 0.82), (1, 0.0, "C#3", 0.48), (2, 0.0, "A3", 0.48)], 288)

    # Bars 49-51: climbing thirds stride into Bar 52 stop
    add_pat(288, [(0, 0.0, "B2", 0.84), (1, 0.0, "F#3", 0.50), (2, 0.0, "D4", 0.48)], 291)
    add_pat(291, [(0, 0.0, "F#2", 0.82), (1, 0.0, "C#3", 0.48), (2, 0.0, "A3", 0.48)], 294)
    add_pat(294, [(0, 0.0, "G2", 0.84), (1, 0.0, "D3", 0.50), (2, 0.0, "B3", 0.48)], 297)
    add_pat(297, [(0, 0.0, "F#2", 0.84), (1, 0.0, "D3", 0.50), (2, 0.0, "A3", 0.48)], 300)
    add_pat(300, [(0, 0.0, "E2", 0.86), (1, 0.0, "B2", 0.52), (2, 0.0, "G3", 0.50)], 303)
    add_pat(303, [(0, 0.0, "A2", 0.86), (1, 0.0, "E3", 0.52), (2, 0.0, "G3", 0.52)], 306)

    # Bar 52 (A7): single rolled chord damped cleanly at 308.8 for total silence on 309-311
    for delay, note, vel in (
        (0.000, "A2",  0.86),
        (0.016, "E3",  0.54),
        (0.032, "G3",  0.52),
        (0.048, "C#4", 0.48),
    ):
        events.append((306, delay, note, vel, 0.95, 308.8))

    # --- SECTION VIII: PORTABILITY (Bars 53-56, ticks 312..335) ---
    # Breezy, stripped-back open-air pluck saving the rich roll for Harbor Return
    add_pat(312, [
        (0, 0.0, "D2", 0.74), (2, 0.0, "A2", 0.44), (2, 0.010, "F#3", 0.42),
        (3, 0.0, "D3", 0.50), (5, 0.0, "A2", 0.40),
    ], 318, 0.98)
    add_pat(318, [
        (0, 0.0, "G2", 0.74), (2, 0.0, "D3", 0.44), (2, 0.010, "B3", 0.42),
        (3, 0.0, "G3", 0.50), (5, 0.0, "D3", 0.40),
    ], 324, 0.98)
    add_pat(324, [(0, 0.0, "B2", 0.74), (2, 0.0, "F#3", 0.44)], 327, 0.92)
    add_pat(327, [(0, 0.0, "F#2", 0.72), (2, 0.0, "C#3", 0.44)], 330, 0.92)
    add_pat(330, [(0, 0.0, "E2", 0.74), (2, 0.0, "B2", 0.46)], 333, 0.92)
    add_pat(333, [(0, 0.0, "A2", 0.76), (1, 0.0, "E3", 0.44), (2, 0.0, "G3", 0.46)], 336, 0.95)

    # --- SECTION IX: HARBOR RETURN & FINALE (Bars 57-64, ticks 336..383) ---
    add_pat(336, roll_D_lift, 342)
    add_pat(342, roll_G_lift, 348)
    add_pat(348, [(0, 0.0, "B2", 0.84), (1, 0.0, "F#3", 0.50), (2, 0.0, "A3", 0.48)], 351)
    add_pat(351, [(0, 0.0, "G2", 0.84), (1, 0.0, "D3", 0.50), (2, 0.0, "B3", 0.48)], 354)
    add_pat(354, [(0, 0.0, "F#2", 0.84), (1, 0.0, "D3", 0.48), (2, 0.0, "A3", 0.48)], 357)
    add_pat(357, [(0, 0.0, "A2", 0.82), (1, 0.0, "E3", 0.48), (2, 0.0, "G3", 0.46)], 360)

    # Bars 61-63: Enriched Morning Tide cadence (G -> D/F# -> Bm7 -> Em7 -> A7)
    add_pat(360, roll_G, 366)
    add_pat(366, [(0, 0.0, "F#2", 0.84), (1, 0.0, "D3", 0.48), (2, 0.0, "A3", 0.50)], 369)
    add_pat(369, [(0, 0.0, "B2", 0.80), (1, 0.0, "F#3", 0.48), (2, 0.0, "D3", 0.46)], 372)
    add_pat(372, [(0, 0.0, "E2", 0.80), (1, 0.0, "B2", 0.48), (2, 0.0, "G3", 0.48)], 375)
    add_pat(375, [(0, 0.0, "A2", 0.80), (1, 0.0, "E3", 0.48), (2, 0.0, "G3", 0.46)], 378)

    # Bar 64 (D, ~75.03 s): warm expansive rolled D-major home chord decaying cleanly by ~77.6 s
    for delay, note, vel, ring in (
        (0.000, "D2",  0.86, 2.20),
        (0.024, "A2",  0.56, 2.10),
        (0.048, "D3",  0.54, 2.00),
        (0.072, "F#3", 0.52, 1.90),
        (0.096, "A3",  0.42, 1.80),
    ):
        events.append((378, delay, note, vel, ring, 390))

    return events


def build_squeezebox_score():
    """Sparse secondary concertina replies in whistle rests & soft harmonic cushions.

    Returns list of (start_tick, dur_ticks, notes_tuple, dyn, release_sec).
    """
    return [
        # Section I: Bar 4 cheeky wink & Bar 8 gentle glide into Eve's Inquiry
        (21,  1.0, ("A3", "C#4"),  0.46, 0.06),
        (22,  1.0, ("C#4", "E4"),  0.42, 0.07),
        (45,  1.5, ("F#3", "D4"),  0.40, 0.07),
        (47,  1.0, ("E3", "C#4"),  0.38, 0.06),

        # Section II: Approval Pause (Bar 12, ~13.61-14.23 s) delicate rising nod
        (67,  1.0, ("F#3", "D4"),  0.36, 0.07),
        (68,  1.0, ("G3", "E4"),   0.38, 0.07),
        (69,  1.2, ("A3", "F#4"),  0.40, 0.09),

        # Section III (Lifted Chorus): light harmonic cushions + Bar 16 & 20 rest answers
        (81,  2.5, ("A3", "D4"),   0.38, 0.09),
        (93,  1.0, ("F#3", "D4"),  0.52, 0.06),
        (94,  1.0, ("A3", "E4"),   0.48, 0.06),
        (95,  1.0, ("B3", "F#4"),  0.50, 0.07),
        (96,  2.5, ("G3", "B3"),   0.38, 0.10),
        (111, 2.5, ("G3", "C#4"),  0.40, 0.09),
        (117, 2.0, ("F#3", "D4"),  0.46, 0.07),
        (119, 1.0, ("E3", "C#4"),  0.42, 0.06),

        # Section IV (Changed Hand -> Win Rates Lift): Bar 24 wink + Bar 26 sunlit bloom
        (141, 1.0, ("G3", "C#4"),  0.46, 0.06),
        (142, 1.0, ("A3", "E4"),   0.44, 0.07),
        (150, 2.8, ("G3", "D4"),   0.40, 0.10),
        (165, 2.2, ("G3", "C#4"),  0.38, 0.08),

        # Section V (Win Rates Stride -> Mixed Batches): soft warmth & Bar 32 rest glide
        (177, 2.4, ("A3", "D4"),   0.38, 0.09),
        (189, 1.0, ("F#3", "D4"),  0.48, 0.06),
        (190, 1.0, ("A3", "E4"),   0.46, 0.06),
        (191, 1.0, ("B3", "F#4"),  0.48, 0.07),
        (213, 2.0, ("G3", "C#4"),  0.38, 0.08),

        # Section VI (Sea-Breeze Bridge -> Arena Duel Launch): sparse Bridge echoes
        (219, 1.0, ("B3", "D4"),   0.54, 0.06),
        (220, 1.0, ("A3", "C#4"),  0.48, 0.06),
        (221, 1.0, ("F#3", "B3"),  0.50, 0.07),
        (225, 1.0, ("A3", "C#4"),  0.52, 0.06),
        (226, 1.0, ("G3", "B3"),   0.46, 0.06),
        (227, 1.0, ("E3", "A3"),   0.48, 0.07),
        (231, 2.0, ("F#3", "A3"),  0.36, 0.08),
        (237, 2.5, ("G3", "C#4"),  0.40, 0.08),
        (249, 2.4, ("G3", "C#4"),  0.44, 0.08),
        (261, 2.4, ("G3", "C#4"),  0.42, 0.08),

        # Section VII (Arena Duel Peak & Dramatic Stop): crisp cushions + Bar 52 cut
        (264, 2.5, ("G3", "B3"),   0.40, 0.09),
        (273, 2.4, ("F#3", "B3"),  0.40, 0.09),
        (279, 2.4, ("G3", "C#4"),  0.42, 0.08),
        (300, 2.5, ("G3", "B3"),   0.42, 0.08),
        (303, 2.5, ("A3", "C#4"),  0.46, 0.08),
        (306, 2.8, ("G3", "E4"),   0.52, 0.06),  # Cuts cleanly by tick 309 for silent stop!

        # Section VIII (Portability): Bars 53-54 open; soft warmth gathering homeward
        (327, 2.4, ("F#3", "A3"),  0.34, 0.09),
        (333, 2.2, ("G3", "C#4"),  0.38, 0.08),

        # Section IX (Harbor Return & Finale): Bar 57 stays pure; blooms from Bar 58
        (342, 3.0, ("G3", "D4"),   0.40, 0.11),
        (348, 2.5, ("F#3", "D4"),  0.40, 0.09),
        (351, 2.5, ("G3", "D4"),   0.42, 0.09),
        (357, 2.2, ("G3", "C#4"),  0.38, 0.08),
        (360, 2.8, ("G3", "B3"),   0.40, 0.10),
        (363, 2.5, ("B3", "D4"),   0.42, 0.10),
        (366, 2.6, ("F#3", "A3"),  0.40, 0.09),
        (369, 2.6, ("F#3", "B3"),  0.38, 0.09),
        (372, 2.6, ("G3", "B3"),   0.40, 0.09),
        (375, 2.6, ("G3", "C#4"),  0.42, 0.10),
        # Bar 64: soft glowing tonic chord fading cleanly with whistle & guitar
        (378, 4.4, ("D3", "A3", "F#4"), 0.42, 0.42),
    ]


def apply_final_fade_out(buf, fade_sec):
    """Ensure absolute click-free decay to 0.0 at the exact 78.000s boundary."""
    n = min(len(buf), int(round(fade_sec * SAMPLE_RATE)))
    if n <= 1:
        return
    start = len(buf) - n
    denom = float(n - 1)
    for i in range(n):
        buf[start + i] *= 0.5 * (1.0 + math.cos(math.pi * (i / denom)))
    buf[-1] = 0.0


def build_cue_report(time_map, raw_peak, final_peak, safety_trim):
    """Build deterministic cue JSON with form, picture alignment, timings, and peak."""
    def sec(tk):
        return round(audition.tick_to_sec(time_map, tk), 3)

    peak_dbfs = round(20.0 * math.log10(max(final_peak, 1e-9)), 2)
    headroom_db = round(-peak_dbfs, 2)

    return {
        "title": "Morning Tide (78.000s Harbor Guild Picture Score)",
        "output_wav": "morning-tide-picture.wav",
        "key": "D Major",
        "meter": "6/8",
        "tempo_bpm_dotted_quarter": BPM_DOTTED_QUARTER,
        "bars": TOTAL_BARS,
        "duration_sec": TARGET_DURATION_SEC,
        "sample_rate_hz": SAMPLE_RATE,
        "total_samples": TOTAL_SAMPLES,
        "peak_linear": round(final_peak, 4),
        "peak_dbfs": peak_dbfs,
        "headroom_db": headroom_db,
        "raw_peak_linear": round(raw_peak, 4),
        "safety_trim_gain": round(safety_trim, 6),
        "safe_peak_ceiling": SAFE_PEAK_CEILING,
        "gains": {
            "whistle_lead": LEAD_GAIN,
            "nylon_pluck": ACCOMP_GAIN,
            "warm_squeezebox": COLOR_GAIN,
        },
        "picture_cues": [
            {"cue": "Harbor play", "picture_sec": [0.0, 6.0], "bars": "1-5"},
            {"cue": "Eve investigation", "picture_sec": [6.0, 12.5], "bars": "6-11"},
            {"cue": "Approval pause", "picture_sec": [12.65, 14.25], "bars": "11.5-12"},
            {"cue": "Testing / changed hand", "picture_sec": [15.0, 30.0], "bars": "13-25"},
            {"cue": "Win rates", "picture_sec": [30.0, 40.4], "bars": "26-34"},
            {"cue": "Mixed batches", "picture_sec": [40.4, 49.8], "bars": "35-42"},
            {"cue": "Arena Duel", "picture_sec": [49.8, 60.8], "bars": "43-52"},
            {"cue": "Portability", "picture_sec": [60.8, 66.8], "bars": "53-56"},
            {"cue": "Harbor return & cadence", "picture_sec": [66.8, 78.0], "bars": "57-64"},
        ],
        "sections": [
            {
                "name": "I. Head (Harbor Play -> Eve Investigation)",
                "bars": "1-8",
                "start_sec": sec(-1),
                "downbeat_sec": sec(0),
                "end_sec": sec(48),
                "notes": (
                    "Opens immediately with approved audition.PHRASE_A over rolling pluck "
                    "and Bar 4 concertina wink, flowing across 6.0 s via PHRASE_B."
                ),
            },
            {
                "name": "II. Eve's Inquiry & Graceful Approval Pause",
                "bars": "9-12",
                "start_sec": sec(48),
                "pause_lighten_sec": sec(62),
                "pause_open_sec": sec(66),
                "pause_release_sec": sec(70),
                "end_sec": sec(72),
                "notes": (
                    "Reflective Bm7/Em7 turn that lightens gracefully across 12.65-14.25 s "
                    "to a soft held A4, bell-like open fifth, and gentle concertina nod."
                ),
            },
            {
                "name": "III. Lifted Chorus (Testing Begins)",
                "bars": "13-20",
                "start_sec": sec(72),
                "end_sec": sec(120),
                "notes": (
                    "Approved answering chorus with nimble 1-1-1, 2-1 skips to E5, "
                    "buoyant offbeat jig-bounce pluck, and sparse concertina echoes."
                ),
            },
            {
                "name": "IV. Changed-Hand Variation -> Win Rates Lift",
                "bars": "21-28",
                "start_sec": sec(120),
                "win_rates_bloom_sec": sec(150),
                "end_sec": sec(168),
                "notes": (
                    "Playful syncopated development (Bars 21-24) blooming seamlessly at "
                    "Bar 26 (~29.95 s) into the bright Win Rates reveal."
                ),
            },
            {
                "name": "V. Win-Rates Stride -> Mixed Batches Pivot",
                "bars": "29-36",
                "start_sec": sec(168),
                "mixed_batches_pivot_sec": sec(204),
                "end_sec": sec(216),
                "notes": (
                    "Confident chorus-derived stride turning smoothly at Bar 35 (~40.56 s, "
                    "pickup ~40.37 s) into brisk, drier offbeat Mixed Batches banter."
                ),
            },
            {
                "name": "VI. Sea-Breeze Bridge -> Arena Duel Launch",
                "bars": "37-44",
                "start_sec": sec(216),
                "arena_duel_launch_sec": sec(252),
                "end_sec": sec(264),
                "notes": (
                    "Approved sparse whistle/concertina call-and-response (Bars 37-40) "
                    "building through rising thirds into Arena Duel on the exact same pulse."
                ),
            },
            {
                "name": "VII. Arena Duel Peak & Dramatic Stop",
                "bars": "45-52",
                "start_sec": sec(264),
                "held_note_sec": sec(306),
                "silent_stop_start_sec": sec(309),
                "solo_pickup_sec": sec(311),
                "end_sec": sec(312),
                "notes": (
                    "Spirited weaving of Head and Chorus motifs climbing to the approved "
                    "held C#5 over rolled A7, crisp silent stop, and lone A3 pickup."
                ),
            },
            {
                "name": "VIII. Portability (Breezy Open-Air Return)",
                "bars": "53-56",
                "start_sec": sec(312),
                "end_sec": sec(336),
                "notes": (
                    "Stripped-back, nimble Morning Tide return over light airy pluck, "
                    "gathering gentle concertina warmth into the Harbor Return."
                ),
            },
            {
                "name": "IX. Harbor Return & Beloved Finale",
                "bars": "57-64",
                "start_sec": sec(336),
                "cadence_arch_sec": sec(360),
                "final_tonic_sec": sec(378),
                "end_sec": TARGET_DURATION_SEC,
                "notes": (
                    "Full approved Returning A (PHRASE_A + Bar 59 skyward D5-B4 leap) "
                    "resolving through enriched PHRASE_C, warm ritardando, and full "
                    "natural rolled-D decay before 78.000 s."
                ),
            },
        ],
    }


def main():
    time_map = build_time_map()

    # Compact 32-bit float buffers (~13.8 MB each, ~41.3 MB total — well under 350 MB)
    lead_buf = array.array("f", [0.0]) * TOTAL_SAMPLES
    accomp_buf = array.array("f", [0.0]) * TOTAL_SAMPLES
    color_buf = array.array("f", [0.0]) * TOTAL_SAMPLES

    # Deterministic seeds for repeatable human phrasing
    lead_rng = random.Random(20260421)
    accomp_rng = random.Random(20260422)
    color_rng = random.Random(20260423)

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

    # 3. Render sparse secondary warm concertina/squeezebox color
    for tk, dur_tk, notes, dyn, rel_sec in build_squeezebox_score():
        t0 = audition.tick_to_sec(time_map, tk)
        t1 = audition.tick_to_sec(time_map, tk + dur_tk)
        voice_dyn = dyn / (1.0 + 0.28 * (len(notes) - 1))
        for note in notes:
            develop.render_squeezebox_note(
                color_buf, t0, t1, NOTE_MIDI[note], voice_dyn, rel_sec, color_rng
            )

    audition.apply_gentle_edges(lead_buf)
    audition.apply_gentle_edges(accomp_buf)
    audition.apply_gentle_edges(color_buf)

    # 4. Fixed-gain mix in-place into lead_buf & verify headroom BEFORE writing
    raw_peak = 0.0
    for i in range(TOTAL_SAMPLES):
        s = LEAD_GAIN * lead_buf[i] + ACCOMP_GAIN * accomp_buf[i] + COLOR_GAIN * color_buf[i]
        lead_buf[i] = s
        a = abs(s)
        if a > raw_peak:
            raw_peak = a

    # Release stem buffers immediately to keep peak RSS minimal
    del accomp_buf, color_buf

    apply_final_fade_out(lead_buf, FINAL_FADE_OUT_SEC)

    # Guarantee known headroom before writing so clipping is impossible
    if raw_peak > SAFE_PEAK_CEILING:
        safety_trim = SAFE_PEAK_CEILING / raw_peak
        final_peak = 0.0
        for i in range(TOTAL_SAMPLES):
            s = lead_buf[i] * safety_trim
            lead_buf[i] = s
            a = abs(s)
            if a > final_peak:
                final_peak = a
    else:
        safety_trim = 1.0
        final_peak = raw_peak

    assert final_peak <= SAFE_PEAK_CEILING + 1e-6, "Peak exceeded guaranteed headroom ceiling"

    audition.write_wav("morning-tide-picture.wav", lead_buf)

    cue_data = build_cue_report(time_map, raw_peak, final_peak, safety_trim)
    with open("morning-tide-picture.json", "w", encoding="utf-8") as jf:
        json.dump(cue_data, jf, indent=2)
        jf.write("\n")


if __name__ == "__main__":
    main()
