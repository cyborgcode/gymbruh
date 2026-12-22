#!/usr/bin/env python3
"""Single source of truth for the plan.

Writes the month-by-month markdown, the README, the tracker CSV and the
web app's workout data (web/plan.json). Run from anywhere:

    python3 scripts/generate.py
"""
import csv
import json
import re
import sys
from pathlib import Path

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent

MUSCLES = ["Chest", "Back", "Shoulders", "Biceps", "Triceps",
           "Quads", "Hamstrings", "Glutes", "Calves", "Abs"]


def ex(name, slot, muscles, cue, spec=False, abs_rx=None, extra=0):
    """extra: sets added to the month's usual number for this exercise."""
    return dict(name=name, slot=slot, muscles=muscles, cue=cue, spec=spec, abs_rx=abs_rx, extra=extra)


# ---------------------------------------------------------------- exercises
BENCH = ex("Barbell Bench Press", "M", {"Chest": 1, "Triceps": .5, "Shoulders": .5},
           "Shoulder blades squeezed and down, feet planted, bar to mid-chest, press up and slightly back.")
LEGPRESS = ex("Leg Press", "M", {"Quads": 1, "Glutes": .5},
              "Feet shoulder-width, mid-platform, both hips flat on the pad. Lower until they're about to lift off. "
              "Never lock the knees. Hips twisting? One leg at a time, lighter.")
ROW = ex("Barbell Row", "M", {"Back": 1, "Biceps": .5},
         "Unrack from safeties at knee height so you never pull the bar off the floor. Torso 30-45°, brace, pull to the lower ribs.")
OHP = ex("Standing Overhead Press", "M", {"Shoulders": 1, "Triceps": .5},
         "Squeeze glutes and abs, bar travels straight up, push your head through at lockout.")
PULLUP_Q1 = ex("Pull-up (add weight once 3×10 is easy)", "M", {"Back": 1, "Biceps": .5},
               "Dead hang to chin over the bar. Can't hit the reps? Use the assisted machine or a band.")
PULLUP = ex("Weighted Pull-up", "M", {"Back": 1, "Biceps": .5},
            "Load with a dip belt. The % covers bodyweight + added weight (see the pull-up formula in the README).")

LEG_EXT = ex("Leg Extension", "I", {"Quads": 1}, "1 s squeeze at the top, 3 s on the way down.")
CALF_ST = ex("Standing Calf Raise", "I", {"Calves": 1}, "2 s pause in the full stretch at the bottom.")
CALF_SE = ex("Seated Calf Raise", "I", {"Calves": 1}, "2 s pause at the bottom, 1 s squeeze at the top.")
SEATED_CURL = ex("Seated Leg Curl", "I", {"Hamstrings": 1}, "Lean your torso forward a little for a bigger stretch.")
CABLE_LAT = ex("Cable Lateral Raise", "I", {"Shoulders": 1},
               "Lead with the elbow, stop at shoulder height, no swinging.", spec=True)
DB_LAT = ex("Dumbbell Lateral Raise", "I", {"Shoulders": 1},
            "Lean forward slightly, pinkies level with thumbs, slow and controlled.", spec=True)
ROPE_PD = ex("Rope Triceps Pushdown", "I", {"Triceps": 1}, "Elbows pinned to your sides, spread the rope at the bottom.")
# Months 1-3 have no other triceps isolation on Push day: one more set keeps triceps near 10 a week.
ROPE_PD_Q1 = dict(ROPE_PD, extra=1)
FACE_PULL = ex("Face Pull", "I", {"Shoulders": 1, "Back": .5}, "Pull to your forehead, thumbs back, squeeze the rear delts.")
INC_CURL = ex("Incline Dumbbell Curl", "I", {"Biceps": 1}, "Arms hang behind the body for a big stretch. No swinging.")
EZ_CURL = ex("EZ-Bar Curl", "I", {"Biceps": 1}, "Elbows still, no hip swing, 2-3 s on the way down.")
SKULL = ex("EZ-Bar Skull Crusher", "I", {"Triceps": 1}, "Lower the bar behind your head, elbows pointing at the ceiling.")
DIPS_W = ex("Weighted Dips", "C", {"Chest": 1, "Triceps": .5, "Shoulders": .5},
            "Lean forward slightly to work the chest. Only go as deep as your shoulders are comfortable.")
BACK_EXT = ex("45° Back Extension", "C", {"Glutes": 1, "Hamstrings": .5},
              "Hinge at the hips with a long spine and your chest lifted, never rounded. Squeeze the glutes to rise until "
              "your body is one straight line, and hold it 2 s. Hold a plate once 3×12 is easy.")
# Every month's Pull day has one of these besides the barbell row, for the upper back.
CHEST_ROW = ex("Chest-Supported Row (T-bar or dumbbell)", "C", {"Back": 1, "Biceps": .5},
               "Chest on the pad, squeeze the shoulder blades. No load on the lower back.")
MACHINE_ROW = ex("Machine Chest-Supported Row", "C", {"Back": 1, "Biceps": .5}, "Full stretch forward, squeeze at the back.")
# One leg at a time shows which one is weaker: it sets the reps.
WEAKER_FIRST = " Weaker leg first, then the same reps with the other."
NEUTRAL_PD = ex("Neutral-Grip Lat Pulldown", "C", {"Back": 1, "Biceps": .5},
                "Close neutral handle, pull to the upper chest, lean back slightly.")

HAMMER = ex("Hammer Curl", "I", {"Biceps": 1}, "Neutral grip trains the brachialis for thicker arms.")
PEC_DECK = ex("Pec Deck Fly", "I", {"Chest": 1}, "Slight bend in the elbows, deep stretch, squeeze 1 s with the hands together.")

# Push / Pull / Legs. Day A = Push, Day B = Pull, Day C = Legs.
# Every exercise is done in straight sets, except the day's two ab exercises at
# the end, which are a superset (the numbers with a letter, e.g. 7a/7b).
Q1 = {
    "A": [
        ("1", BENCH), ("2", OHP),
        ("3", ex("Incline Dumbbell Press (30°)", "C", {"Chest": 1, "Shoulders": .5, "Triceps": .5},
                 "Upper-chest builder. Elbows at about 45°, deep stretch at the bottom.", spec=True)),
        ("4", CABLE_LAT), ("5", ROPE_PD_Q1),
        ("6", PEC_DECK),
        ("7a", ex("Hanging Knee Raise", "X", {"Abs": 1},
                  "No swinging. Curl the pelvis up at the top (posterior tilt).",
                  abs_rx=["3×10", "3×12", "3×15"])),
        ("7b", ex("Cable Crunch", "X", {"Abs": 1},
                  "Round the spine and bring the ribs to the pelvis. Hips stay still.",
                  abs_rx=["3×12", "3×15", "4×12 (heavier)"])),
    ],
    "B": [
        ("1", ROW), ("2", PULLUP_Q1),
        ("3", MACHINE_ROW),
        ("4", FACE_PULL), ("5", INC_CURL),
        ("6", DB_LAT), ("7", HAMMER),
        ("8a", ex("Kneeling Ab Wheel Rollout", "X", {"Abs": 1},
                  "Ribs down, glutes tight. Roll out only as far as your lower back stays flat.",
                  abs_rx=["3×6-8 (partial range)", "3×8-10", "3×10-12 (full range)"])),
        ("8b", ex("Plank Shoulder Tap", "X", {"Abs": 1},
                  "High plank, feet wide. Tap the opposite shoulder slowly without letting the hips rock or twist.",
                  abs_rx=["3×10/side", "3×12/side", "3×15/side (slow)"])),
    ],
    "C": [
        ("1", LEGPRESS),
        ("2", ex("Dumbbell Walking Lunge", "C", {"Quads": 1, "Glutes": .5},
                 "Long stride, slight forward lean, back knee lightly touches the floor." + WEAKER_FIRST)),
        ("3", LEG_EXT), ("4", CALF_ST),
        ("5", BACK_EXT), ("6", SEATED_CURL), ("7", CALF_SE),
        ("8a", ex("Reverse Crunch", "X", {"Abs": 1},
                  "Curl the hips off the bench toward your chest, lower slowly.",
                  abs_rx=["3×10", "3×12", "3×15"])),
        ("8b", ex("Side Plank", "X", {"Abs": 1}, "Straight line from ear to hip to ankle, hips high.",
                  abs_rx=["3×20 s/side", "3×30 s/side", "3×40 s/side"])),
    ],
}

Q2 = {
    "A": [
        ("1", BENCH), ("2", OHP),
        ("3", ex("Incline Barbell Press (30°)", "C", {"Chest": 1, "Shoulders": .5, "Triceps": .5},
                 "Bar to the upper chest, elbows slightly tucked.", spec=True)),
        ("4", CABLE_LAT),
        ("5", ex("Straight-Bar Triceps Pushdown", "I", {"Triceps": 1}, "Elbows pinned, full lockout, slow return.")),
        ("6", ex("Cable Crossover", "I", {"Chest": 1}, "Hands meet in front of the lower chest, slow stretch on the way back.")),
        ("7", SKULL),
        ("8a", ex("Hanging Leg Raise (straight legs)", "X", {"Abs": 1},
                  "Legs straight, raise to hip height or higher, no swinging.",
                  abs_rx=["3×8", "3×10", "3×12"])),
        ("8b", ex("Weighted Cable Crunch", "X", {"Abs": 1},
                  "Go heavier than in Q1: 8-10 hard reps, round the spine fully.",
                  abs_rx=["3×10 (heavy)", "4×10", "4×8 (heavier)"])),
    ],
    "B": [
        ("1", ROW), ("2", PULLUP),
        ("3", CHEST_ROW),
        ("4", ex("Reverse Pec Deck", "I", {"Shoulders": 1}, "Arms long, sweep wide, squeeze the rear delts.")),
        ("5", HAMMER),
        ("6", DB_LAT), ("7", EZ_CURL),
        ("8a", ex("Ab Wheel Rollout (kneeling, full range)", "X", {"Abs": 1},
                  "Full extension, ribs down, glutes tight, no sagging.",
                  abs_rx=["3×10", "3×12", "4×10 + 2 s pause at full extension"])),
        ("8b", ex("Suitcase Carry", "X", {"Abs": 1},
                  "Heavy dumbbell in one hand, walk tall and don't lean.",
                  abs_rx=["3×20 m/side", "3×30 m/side", "3×40 m/side"])),
    ],
    "C": [
        ("1", LEGPRESS),
        ("2", ex("Dumbbell Reverse Lunge", "C", {"Quads": 1, "Glutes": .5},
                 "Step back, keep the front shin close to vertical. Easier on the knees than forward lunges." + WEAKER_FIRST)),
        ("3", LEG_EXT), ("4", SEATED_CURL), ("5", CALF_SE),
        ("6", BACK_EXT), ("7", CALF_ST),
        ("8a", ex("Incline Reverse Crunch", "X", {"Abs": 1},
                  "Head at the top of an incline bench, curl the hips up and over.",
                  abs_rx=["3×10", "3×12", "3×15"])),
        ("8b", ex("Weighted Side Plank", "X", {"Abs": 1}, "Plate on the top hip, body in one straight line.",
                  abs_rx=["3×30 s/side (bodyweight)", "3×30 s/side + 5 kg", "3×40 s/side + 5-10 kg"])),
    ],
}

Q3 = {
    "A": [
        ("1", BENCH), ("2", OHP),
        ("3", ex("Incline Dumbbell Press (30°)", "C", {"Chest": 1, "Shoulders": .5, "Triceps": .5},
                 "Upper-chest priority. Deep stretch, 3 s on the way down.", spec=True)),
        ("4", ex("Cable Y-Raise", "I", {"Shoulders": 1},
                  "Cable low, sweep the arm up in a Y in front of the body. Targets the side delts.", spec=True)),
        ("5", ex("Overhead Rope Triceps Extension", "I", {"Triceps": 1}, "Face away from the stack, deep stretch.")),
        ("6", ex("Low-to-High Cable Fly", "I", {"Chest": 1},
                  "Cables low, sweep the hands up to chin height. Targets the upper chest.", spec=True)),
        ("7", ex("Single-Arm Cable Pushdown", "I", {"Triceps": 1}, "Reverse or neutral grip, full lockout.")),
        ("8", ex("Lean-Away Cable Lateral Raise", "I", {"Shoulders": 1},
                  "Hold the post and lean away. Keeps tension on the delt at the bottom.", spec=True)),
        ("9a", ex("Toes-to-Bar (or Hanging Leg Raise)", "X", {"Abs": 1},
                  "Controlled. Use the lats to stay still and curl the pelvis up.",
                  abs_rx=["3×6", "3×8", "3×10"])),
        ("9b", ex("Weighted Decline Crunch", "X", {"Abs": 1}, "Plate on your chest, crunch, don't sit all the way up.",
                  abs_rx=["3×10", "3×12", "4×10"])),
    ],
    "B": [
        ("1", ROW), ("2", PULLUP),
        ("3", dict(CHEST_ROW, spec=True)),
        ("4", ex("Straight-Arm Cable Pulldown", "I", {"Back": 1},
                  "Arms nearly straight, sweep the bar down to your thighs. Isolates the lats for width.", spec=True)),
        ("5", ex("Bayesian Cable Curl", "I", {"Biceps": 1},
                  "Face away from a low cable with the arm behind the body for a full stretch.")),
        ("6", ex("Rear-Delt Cable Fly", "I", {"Shoulders": 1}, "Cross the cables, sweep the arms wide at shoulder height.")),
        ("7", ex("Preacher Curl", "I", {"Biceps": 1}, "Full stretch at the bottom, don't let the elbows lift.")),
        ("8a", ex("Ab Wheel Rollout (from feet, shortened range)", "X", {"Abs": 1},
                  "Roll toward a wall or up an incline to limit the range. Not ready? Kneeling with a 3 s pause.",
                  abs_rx=["3×4-5", "3×5-6", "3×6-8"])),
        ("8b", ex("Cable Woodchopper (high to low)", "X", {"Abs": 1}, "Rotate through the trunk, arms stay long.",
                  abs_rx=["3×12/side", "3×12/side (heavier)", "3×15/side"])),
    ],
    "C": [
        ("1", LEGPRESS),
        ("2", ex("High-Box Dumbbell Step-up", "C", {"Quads": 1, "Glutes": .5},
                 "Box a bit above knee height for more glute. Control the way down." + WEAKER_FIRST)),
        ("3", LEG_EXT), ("4", CALF_SE),
        ("5", BACK_EXT), ("6", SEATED_CURL), ("7", CALF_ST),
        ("8a", ex("Dragon Flag Negative", "X", {"Abs": 1},
                  "Grip the bench behind your head, body rigid, lower over 5 s.",
                  abs_rx=["3×3 (5 s down)", "3×4 (5 s down)", "3×5 (5 s down)"])),
        ("8b", ex("Hollow Body Hold", "X", {"Abs": 1}, "Lower back pressed into the floor, arms and legs long.",
                  abs_rx=["3×20 s", "3×30 s", "3×40 s"])),
    ],
}

Q4 = {
    "A": [
        ("1", BENCH), ("2", OHP),
        ("3", ex("Low-Incline Barbell Press (15-30°)", "C", {"Chest": 1, "Shoulders": .5, "Triceps": .5},
                 "Bar to the upper chest, 1 s pause on the chest.", spec=True)),
        ("4", CABLE_LAT), ("5", ROPE_PD),
        ("6", DIPS_W), ("7", SKULL),
        ("8a", ex("Weighted Hanging Leg Raise", "X", {"Abs": 1}, "Light dumbbell between the feet, no swinging.",
                  abs_rx=["3×8 (light DB)", "3×10", "3×12"])),
        ("8b", ex("Heavy Cable Crunch", "X", {"Abs": 1}, "Heavy and strict, full spinal flexion.",
                  abs_rx=["4×8", "3×12-15", "3×15 + drop set"])),
    ],
    "B": [
        ("1", ROW), ("2", PULLUP),
        ("3", NEUTRAL_PD),
        ("4", FACE_PULL), ("5", INC_CURL),
        ("6", MACHINE_ROW),
        ("7", EZ_CURL), ("8", DB_LAT),
        ("9a", ex("Ab Wheel Rollout (from feet)", "X", {"Abs": 1},
                  "Full range from the feet if you've earned it. Otherwise kneeling with a 3 s pause.",
                  abs_rx=["3×5", "3×6-8", "3×8"])),
        ("9b", ex("Renegade Row", "X", {"Abs": 1, "Back": .5},
                  "Push-up position on two dumbbells, feet wide. Row one to the hip without the hips twisting.",
                  abs_rx=["3×6/side", "3×8/side", "3×8/side (heavier)"])),
    ],
    "C": [
        ("1", LEGPRESS),
        ("2", ex("Deficit Dumbbell Reverse Lunge", "C", {"Quads": 1, "Glutes": .5},
                 "Front foot on a 5-10 cm plate for a deeper stretch." + WEAKER_FIRST)),
        ("3", LEG_EXT), ("4", SEATED_CURL), ("5", CALF_ST),
        ("6", BACK_EXT), ("7", CALF_SE),
        ("8a", ex("Dragon Flag", "X", {"Abs": 1}, "Full rep: lower under control, raise back up as one rigid piece.",
                  abs_rx=["3×3-5", "3×5", "3×5-6"])),
        ("8b", ex("L-Sit Hold (dip bars or parallettes)", "X", {"Abs": 1}, "Shoulders pushed down, legs straight (tuck if needed).",
                  abs_rx=["3×10-15 s (tuck OK)", "3×15-20 s", "3×20-30 s"])),
    ],
}

QUARTERS = {1: Q1, 2: Q2, 3: Q3, 4: Q4}
QUARTER_NAMES = {
    1: "Build the Base: Foundation & Hypertrophy",
    2: "Get Strong: Strength",
    3: "Build the Look: Hypertrophy & Aesthetics",
    4: "Peak & Reveal: Strength Peak & Definition",
}
DAY_NAMES = {
    "A": "Day A: Push",
    "B": "Day B: Pull",
    "C": "Day C: Legs",
}
DAY_MUSCLES = {
    "A": "chest, shoulders, triceps",
    "B": "back, rear delts, biceps",
    "C": "quads, glutes, hamstrings, calves",
}

# ---------------------------------------------------------- nutrition notes
NUT_GAIN = "Lean gain: TDEE + 200-300 kcal, protein 1.6-2.2 g/kg. Starting with higher body fat? Eat at maintenance (recomposition)."
NUT_PEAK = "Maintenance calories (TDEE), protein 1.6-2.2 g/kg. Fuel the heavy lifting."
NUT_CUT = "Definition: TDEE − 300-500 kcal, protein 2.0-2.4 g/kg, lose 0.5-1% of body weight per week. 8-10k steps/day."

# ------------------------------------------------------------------ months
BASE_RIR = "Months 1-3 go by effort, not percentages. Pick a weight that leaves the target RIR (reps in reserve). The % column is a rough guide only."

MONTHS = [
    dict(n=1, slug="01-foundation", title="Foundation", q=1,
         goal="Learn and groove the technique on the five main lifts, build the habit of 3 sessions a week, and start your log. Loads are deliberately light: leave 2-4 reps in the tank on every set.",
         main=[("3×10", "≈ 60-65%", "RIR 4"), ("3×10", "≈ 65%", "RIR 3"), ("3×10", "≈ 67-70%", "RIR 3"), ("3×10", "≈ 70%", "RIR 2")],
         main_sets=3, main_rest="2 min", base=BASE_RIR,
         C=(3, "12", "RIR 3", "90 s"), I=(3, "12-15", "RIR 3", "60 s"),
         technique="None yet. Own the technique: lower every rep over 2-3 s.",
         w4="normal", nutrition=NUT_GAIN,
         summary=("3×10 @ RIR 4→2", "3×12-15", "Normal")),
    dict(n=2, slug="02-hypertrophy-1", title="Hypertrophy I", q=1,
         goal="Start the real muscle-building work: more sets on the main lifts and sets taken closer to failure. Week 4 is the first deload.",
         main=[("4×8", "≈ 68-70%", "RIR 3"), ("4×8", "≈ 72%", "RIR 2"), ("4×8", "≈ 74%", "RIR 1-2"), ("2×8", "≈ 60%", "RIR 5 (deload)")],
         main_sets=4, main_rest="2 min", base=BASE_RIR,
         C=(3, "10-12", "RIR 2", "90 s"), I=(3, "12-15", "RIR 2", "60 s"),
         technique="None. Use double progression: add reps each week, then add weight.",
         w4="deload", nutrition=NUT_GAIN,
         summary=("4×8 @ RIR 3→1", "3×10-15", "Deload")),
    dict(n=3, slug="03-hypertrophy-2", title="Hypertrophy II", q=1,
         goal="Heavier hypertrophy work: 6-8 reps on the main lifts and drop sets on isolation work. At the end of the month you estimate your 1RMs, which set your Month 4 percentages.",
         main=[("4×8", "≈ 72%", "RIR 2"), ("4×7", "≈ 75%", "RIR 2"), ("4×6", "≈ 78%", "RIR 1-2"), ("4×6", "≈ 80%", "RIR 1, log it for your e1RM")],
         main_sets=4, main_rest="2 min", base=BASE_RIR + " After Week 4, calculate your e1RM for every main lift with the RIR-adjusted Epley formula in the README.",
         C=(4, "8-10", "RIR 1-2", "90 s"), I=(3, "10-15", "RIR 1", "60 s"),
         technique="Drop set on the LAST set of every isolation exercise: hit the target reps, drop the weight about 25%, then rep out to RIR 0-1.",
         w4="normal", nutrition=NUT_GAIN, flex=13,
         summary=("4×8→4×6 @ RIR 2→1", "4×8-10 / 3×10-15 + drop sets", "Normal, then Flex wk 13")),
    dict(n=4, slug="04-strength-accumulation", title="Strength I: Accumulation", q=2,
         goal="Switch to strength. The main lifts move to 5×5 with percentage-based loading. Accessories stay at 8-12 reps so you keep building muscle.",
         main=[("5×5", "75%", "RIR 3"), ("5×5", "77.5%", "RIR 2-3"), ("5×5", "80%", "RIR 2"), ("5×5", "82.5%", "RIR 1")],
         main_sets=5, main_rest="3 min", base="Percentages are of the e1RM you calculated from Month 3, Week 4.",
         C=(3, "8-10", "RIR 2", "2 min"), I=(3, "10-12", "RIR 2", "60-75 s"),
         technique="None. Strength months: save your energy for the main lifts.",
         w4="normal", nutrition=NUT_GAIN,
         summary=("5×5 @ 75→82.5%", "3×8-12", "Normal")),
    dict(n=5, slug="05-strength-intensification", title="Strength II: Intensification", q=2,
         goal="Heavier weights, fewer reps (3-4). This is where the big strength gains come from. Week 4 is a deload.",
         main=[("5×4", "82.5%", "RIR 2"), ("5×3", "85%", "RIR 2"), ("4×3", "87.5%", "RIR 1-2"), ("3×3", "70%", "RIR 4+ (deload)")],
         main_sets=5, main_rest="3 min", base="Percentages are of your Month 3 e1RM. If Month 4 felt easy, add 2.5% to the e1RM (autoregulation rule, README).",
         C=(3, "6-8", "RIR 2", "2 min"), I=(3, "10-12", "RIR 1-2", "60-75 s"),
         technique="None.",
         w4="deload", nutrition=NUT_GAIN,
         summary=("5×4→4×3 @ 82.5→87.5%", "3×6-12", "Deload")),
    dict(n=6, slug="06-strength-realization-test", title="Strength III: Realization & Test", q=2,
         goal="Practise heavy triples, doubles and singles, then test your new maxes in Week 4. The tested numbers set your percentages for the whole of Q3.",
         main=[("1×3 then 3×5", "87.5% then 77.5%", "Top set RPE 8"), ("1×2 then 3×4", "90% then 80%", "Top set RPE 8"),
               ("1×1 then 2×3", "92.5% then 82.5%", "Top set RPE 8"), ("TEST", "See test protocol below", "RPE 9.5-10")],
         main_sets=4, main_rest="3-4 min", base="Percentages are of your current e1RM (Month 3 e1RM, plus any autoregulation bumps).",
         C=(3, "6-8", "RIR 1-2", "2 min"), I=(3, "10-12", "RIR 1", "60-75 s"),
         technique="None.",
         w4="test", nutrition=NUT_GAIN, flex=26,
         summary=("Top set + back-offs, then TEST", "3×6-12", "Test, then Flex wk 26")),
    dict(n=7, slug="07-hypertrophy-volume", title="Hypertrophy III: Volume", q=3,
         goal="Use your new strength to build muscle: higher volume and slow eccentrics. The accessory list shifts toward V-taper aesthetics (upper chest, side delts, lats, arms).",
         main=[("4×10", "67.5%", "RIR 2"), ("4×9", "70%", "RIR 2"), ("4×8", "72.5%", "RIR 1-2"), ("4×8", "75%", "RIR 1")],
         main_sets=4, main_rest="2 min", base="Percentages are of the 1RM you tested in Week 25.",
         C=(4, "10-12", "RIR 1-2", "90 s"), I=(3, "12-15", "RIR 1", "60 s"),
         technique="3 s lowering on every accessory rep. On the last set of isolation work, finish with lengthened partials (half reps in the stretched position) until RIR 0.",
         w4="normal", nutrition=NUT_GAIN,
         summary=("4×10→4×8 @ 67.5→75%", "4×10-12 / 3×12-15", "Normal")),
    dict(n=8, slug="08-aesthetic-specialization", title="Aesthetic Specialization (V-Taper)", q=3,
         goal="Specialization month for the V-taper look: extra sets for side delts, upper chest and lats, plus intensity techniques. The main lifts drop to 3×6, which is enough to keep your strength.",
         main=[("3×6", "75%", "RIR 3"), ("3×6", "77.5%", "RIR 2-3"), ("3×6", "80%", "RIR 2"), ("2×6", "65%", "RIR 4+ (deload)")],
         main_sets=3, main_rest="2-3 min", base="Percentages are of the 1RM you tested in Week 25.",
         C=(3, "8-12", "RIR 0-1", "90 s"), I=(3, "10-15", "RIR 0-1", "60 s"),
         technique="★ = specialization exercise and gets +1 set (already included below). Rest-pause on the last set of compound accessories (rest 15 s, rep out again, twice). Myo-reps on the last set of isolation work (one set to RIR 1, then 3-4 mini-sets of 3-5 reps with 15 s rest).",
         spec=True, w4="deload", nutrition=NUT_GAIN,
         summary=("3×6 @ 75→80% (maintain)", "+1 set V-taper, myo-reps", "Deload")),
    dict(n=9, slug="09-powerbuilding", title="Powerbuilding", q=3,
         goal="Strength and size together: one heavy top set followed by volume back-off sets. This bridges the aesthetics block into the strength peak.",
         main=[("1×5 then 3×8", "82.5% then 70%", "Top set RPE 8"), ("1×4 then 3×7", "85% then 72.5%", "Top set RPE 8"),
               ("1×3 then 3×6", "87.5% then 75%", "Top set RPE 8"), ("1×2 then 3×5", "90% then 77.5%", "Top set RPE 8.5")],
         main_sets=4, main_rest="3 min (top set), 2 min (back-offs)", base="Percentages are of the Week 25 1RM. If the top set feels RPE 7 or easier, add 2.5% next week.",
         C=(3, "8-10", "RIR 1", "90 s"), I=(3, "12-15", "RIR 1", "60 s"),
         technique="Drop set on the last set of every isolation exercise.",
         w4="normal", nutrition=NUT_GAIN, flex=39,
         summary=("Top set + back-offs", "3×8-15 + drop sets", "Normal, then Flex wk 39")),
    dict(n=10, slug="10-strength-peak", title="Strength Peak & Test", q=4,
         goal="Peak your strength: low reps at high intensity, with accessory volume cut back so you're fresh. Week 4 is test week, aim for PRs on all six lifts.",
         main=[("5×3", "85%", "RIR 2"), ("4×2", "90%", "RIR 1-2"), ("1×1 then 2×2", "95% then 85%", "Single RPE 8.5-9"), ("TEST", "See test protocol below", "PR attempts")],
         main_sets=4, main_rest="3-4 min", base="Percentages are of the higher of: your Week 25 test, or the e1RM from your Month 9, Week 4 top set.",
         C=(3, "6-8", "RIR 2", "2 min"), I=(2, "10-12", "RIR 2", "60 s"),
         technique="None. Accessory volume is cut back on purpose so you peak.",
         w4="test", nutrition=NUT_PEAK,
         summary=("5×3 → singles, then TEST", "3×6-8 / 2×10-12", "Test")),
    dict(n=11, slug="11-definition-1", title="Definition I: Lean Out", q=4,
         goal="Reveal the work. Calorie deficit, shorter rests, and 8-10k steps a day. Heavy 3×5 main lifts keep your strength while you diet.",
         main=[("3×5", "77.5%", "RIR 3"), ("3×5", "80%", "RIR 2"), ("3×5", "82.5%", "RIR 2"), ("2×5", "65%", "RIR 4+ (deload)")],
         main_sets=3, main_rest="2-3 min", base="Percentages are of the 1RM you tested in Week 43.",
         C=(3, "10-12", "RIR 1", "60 s"), I=(3, "15", "RIR 1", "30-45 s"),
         technique="Short rests: 30-45 s on isolation work, 60 s on compounds. Keep the heavy main work exactly as written.",
         w4="deload", nutrition=NUT_CUT,
         summary=("3×5 @ 77.5→82.5%", "3×10-15, short rest", "Deload")),
    dict(n=12, slug="12-definition-2-final", title="Definition II: Final Assessment", q=4,
         goal="Final push for definition, then the Week 4 final assessment: strength, photos and measurements. Compare everything with Month 1.",
         main=[("3×6", "75%", "RIR 2"), ("3×5", "80%", "RIR 2"), ("3×4", "82.5%", "RIR 2"), ("FINAL", "Work up to a heavy triple", "RPE 9, then Epley e1RM")],
         main_sets=3, main_rest="2-3 min", base="Percentages are of the 1RM you tested in Week 43.",
         C=(3, "12-15", "RIR 1", "60 s"), I=(3, "15-20", "RIR 0-1", "30-45 s"),
         technique="Drop set on the last set of every isolation exercise, short rests.",
         w4="final", nutrition=NUT_CUT, flex=52,
         summary=("3×6→3×4, then FINAL test", "3×12-20 + drop sets", "Final, then Flex wk 52")),
]

# week numbers: 4 per month + flex week after each quarter
WEEK = {}
w = 1
for m in MONTHS:
    WEEK[m["n"]] = (w, w + 3)
    w += 4
    if m.get("flex"):
        assert m["flex"] == w, (m["n"], w)
        w += 1
assert w == 53


def month_in_q(m):
    return (m["n"] - 1) % 3


def rx(m, e):
    """Return (sets_int, sets_reps_str, effort, rest) for a non-main exercise."""
    if e["slot"] == "X":
        s = e["abs_rx"][month_in_q(m)]
        return int(s.split("×")[0]), s, "Strict; stop 1-2 reps (or 5-10 s) short of failure", "45-60 s after the superset"
    sets, reps, effort, rest = m[e["slot"]]
    if m.get("spec") and e["spec"]:
        sets += 1
    sets += e.get("extra", 0)
    return sets, f"{sets}×{reps}", effort, rest


def is_superset(label):
    return label[-1].isalpha()


def fmt(x):
    return str(int(x)) if float(x).is_integer() else f"{x:.1f}"


def weekly_volume(m):
    vol = {k: 0.0 for k in MUSCLES}
    for day in "ABC":
        for label, e in QUARTERS[m["q"]][day]:
            sets = m["main_sets"] if e["slot"] == "M" else rx(m, e)[0]
            for mus, f in e["muscles"].items():
                vol[mus] += sets * f
    return vol


def nav(m):
    parts = []
    if m["n"] > 1:
        p = MONTHS[m["n"] - 2]
        parts.append(f"[← Month {p['n']}]({p['slug']}.md)")
    parts.append("[Overview](../README.md)")
    if m["n"] < 12:
        nx = MONTHS[m["n"]]
        parts.append(f"[Month {nx['n']} →]({nx['slug']}.md)")
    return " · ".join(parts)


TEST_PROTOCOL = """### Week 4: Test week

Warm up as usual ([README](../README.md#warm-up-10-min)), then test:

| Day | Lift 1 | Lift 2 |
|---|---|---|
| A (Push) | Bench Press: **1RM** (spotter or safety bars) | Overhead Press: **3RM** |
| B (Pull) | Barbell Row: **5RM** (strict, from safeties) | Weighted Pull-up: **3RM** (bodyweight + added) |
| C (Legs) | Leg Press: **5RM** | |

- **Warm-up ladder for a 1RM:** empty bar ×10 → 40% ×8 → 60% ×5 → 75% ×3 → 85% ×1 → 90% ×1 → attempt 1 (~95-97%) → attempt 2 (~100-102%) → optional attempt 3 (PR). Rest 3-5 min between heavy attempts.
- **For 3RM/5RM tests:** ramp in 4-6 sets with fewer reps each time, up to a weight you can do for the target reps at RPE 9.5-10.
- Convert every 3RM/5RM to an e1RM with the Epley formula ([README](../README.md#the-maths)).

After testing: **2 sets** of each accessory at RIR 3, and **2 sets** of each abs exercise. Nothing more.
"""

FINAL_PROTOCOL = """### Week 4: Final assessment

Warm up as usual, then:

1. **Strength:** for each main lift, work up to a heavy **triple at RPE 9** and convert it to an e1RM with the Epley formula. (A true 1RM isn't worth the risk while you're in a calorie deficit.) Compare with Weeks 12, 25 and 43.
2. **Abs test (Day C, Legs):** max-time hollow body hold, and max strict dragon flags.
3. **Physique:** front, side and back photos in the same light and at the same time of day as your Month 1 photos. Measure waist (at the navel), chest, flexed arms and thighs, and take your 7-day average body weight.
4. Accessories: **2 sets** at RIR 3. Abs: **2 sets**.
"""

DELOAD_TEXT = """### Week 4: Deload

- **Main lifts:** follow the Week 4 row in the main-lift table.
- **Everything else:** cut sets in half (usually to **2 sets**). Keep the same reps, drop the load 10-15%, and stop at **RIR 4 or more**.
- **Abs:** 2 sets each.
- The point of a deload is to clear fatigue so you come back stronger. Don't skip it, and don't turn it into a hard week.
"""

NORMAL_W4 = """### Week 4

A normal week, and the hardest of the month. Hit the target RIR exactly.
"""


def flex_text(m):
    wk = m["flex"]
    extra = {
        13: "Before Month 4, calculate an **e1RM for each main lift** from your Month 3, Week 4 sets (RIR-adjusted Epley).",
        26: "You just tested. Write down your new 1RMs: they drive Months 7-9.",
        39: "Before Month 10, compare your Week 25 test with the e1RM from your Month 9, Week 4 top sets, and use the **higher** number.",
        52: "The year is done. Review your log and photos. For **Year 2**, start again at Month 4 using your Week 51 e1RMs and pick new accessory variations.",
    }[wk]
    return f"""## Flex week (Week {wk})

Every quarter ends with one flex week. Choose **one** option:

1. **Deload (recommended):** 3 easy sessions: main lifts **2×5 at 50-60%**, 1 easy set of each accessory, and 2 sets of each abs exercise.
2. **Catch-up:** if you missed sessions this quarter, make them up now.
3. **Full rest or holiday:** no gym, but keep walking 8-10k steps a day.

{extra}
"""


def month_md(m):
    q = m["q"]
    w0, w1 = WEEK[m["n"]]
    L = []
    L.append(f"# Month {m['n']}: {m['title']}")
    L.append("")
    L.append(f"**Weeks {w0}-{w1}** · Quarter {q}: *{QUARTER_NAMES[q]}* · 3 sessions/week")
    L.append("")
    L.append(nav(m))
    L.append("")
    L.append("## Goal")
    L.append("")
    L.append(m["goal"])
    L.append("")
    L.append("## This month at a glance")
    L.append("")
    L.append("| | Prescription |")
    L.append("|---|---|")
    L.append(f"| **Main lifts** | See the week-by-week table · rest {m['main_rest']} |")
    c, i = m["C"], m["I"]
    L.append(f"| **Compound accessories** | {c[0]}×{c[1]} @ {c[2]} · rest {c[3]} |")
    L.append(f"| **Isolation** | {i[0]}×{i[1]} @ {i[2]} · rest {i[3]} |")
    L.append("| **Abs** | 2 exercises every session, done as a superset (see each day) |")
    L.append("| **Warm-up** | 10 min before every session: easy bike or rower, mobility, ramp-up sets ([details](../README.md#warm-up-10-min)) |")
    L.append(f"| **Intensity technique** | {m['technique']} |")
    L.append(f"| **Nutrition** | {m['nutrition']} |")
    L.append("")
    L.append("## Main lifts: week by week")
    L.append("")
    L.append("Applies to all five main lifts: **Bench Press, Overhead Press** (Push), **Barbell Row, Pull-up** (Pull), **Leg Press** (Legs).")
    L.append("")
    L.append("| Week | Sets × Reps | Load (% of 1RM) | Effort |")
    L.append("|---|---|---|---|")
    for k, (sr, load, eff) in enumerate(m["main"]):
        L.append(f"| {k + 1} (wk {w0 + k}) | {sr} | {load} | {eff} |")
    L.append("")
    L.append(f"> **Load basis:** {m['base']}")
    L.append("")
    for d in "ABC":
        L.append(f"## {DAY_NAMES[d]} ({DAY_MUSCLES[d]})")
        L.append("")
        L.append("| # | Exercise | Sets × Reps | Effort | Rest | Coaching cues |")
        L.append("|---|---|---|---|---|---|")
        # one rest value per superset group: the longest rest of any member
        group_rest = {}
        for label, e in QUARTERS[q][d]:
            if is_superset(label) and e["slot"] in "CI":
                g = label[:-1]
                if e["slot"] == "C" or g not in group_rest:
                    group_rest[g] = m[e["slot"]][3]
        for label, e in QUARTERS[q][d]:
            name = e["name"]
            if m.get("spec") and e["spec"]:
                name += " ★"
            if e["slot"] == "X":
                name = "Abs: " + name
            if e["slot"] == "M":
                L.append(f"| {label} | **{name}** (main) | Main-lift table | Main-lift table | {m['main_rest']} | {e['cue']} |")
            else:
                _, sr, eff, rest = rx(m, e)
                if is_superset(label) and e["slot"] != "X":
                    rest = group_rest[label[:-1]] + " after the superset"
                L.append(f"| {label} | {name} | {sr} | {eff} | {rest} | {e['cue']} |")
        L.append("")
    L.append("> The two ab exercises (the same number with a letter, e.g. 7a/7b) are a **superset**: do one set of each back to back, then rest. Everything else is straight sets.")
    L.append("")
    L.append({"deload": DELOAD_TEXT, "test": TEST_PROTOCOL, "final": FINAL_PROTOCOL, "normal": NORMAL_W4}[m["w4"]])
    L.append("## End-of-month checklist")
    L.append("")
    L.append("- [ ] Every session logged (weight, reps and RIR for every working set)")
    L.append("- [ ] 7-day average body weight written down")
    L.append("- [ ] Waist measured at the navel")
    if m["n"] % 3 == 0 or m["n"] == 1:
        L.append("- [ ] Progress photos (front, side, back, same light and time of day)")
    L.append("")
    if m.get("flex"):
        L.append(flex_text(m))
    L.append(nav(m))
    L.append("")
    return "\n".join(L)


# ------------------------------------------------------------------ README
def volume_table():
    rows = []
    head = "| Muscle | " + " | ".join(f"M{m['n']}" for m in MONTHS) + " |"
    sep = "|---|" + "---|" * len(MONTHS)
    vols = [weekly_volume(m) for m in MONTHS]
    rows.append(head)
    rows.append(sep)
    for mus in MUSCLES:
        rows.append(f"| {mus} | " + " | ".join(fmt(v[mus]) for v in vols) + " |")
    return "\n".join(rows)


def overview_table():
    L = ["| Month | Weeks | Phase | Main lifts | Accessories | Week 4 |",
         "|---|---|---|---|---|---|"]
    for m in MONTHS:
        w0, w1 = WEEK[m["n"]]
        a, b, d = m["summary"]
        L.append(f"| [**{m['n']}**](months/{m['slug']}.md) | {w0}-{w1} | {m['title']} | {a} | {b} | {d} |")
    return "\n".join(L)


def day_template_table():
    L = ["| Quarter | " + " | ".join(DAY_NAMES[d] for d in "ABC") + " |",
         "|---|---|---|---|"]
    for q in (1, 2, 3, 4):
        cells = []
        for d in "ABC":
            names = [f"{lab}. {e['name']}" for lab, e in QUARTERS[q][d]]
            cells.append("<br>".join(names))
        L.append(f"| **Q{q}**<br>{QUARTER_NAMES[q]} | " + " | ".join(cells) + " |")
    return "\n".join(L)


README_TEMPLATE = open(Path(__file__).with_name("readme_template.md"), encoding="utf-8").read()


def readme():
    return (README_TEMPLATE
            .replace("{{OVERVIEW}}", overview_table())
            .replace("{{VOLUME}}", volume_table())
            .replace("{{TEMPLATES}}", day_template_table()))


# ------------------------------------------------------------------ tracker
MAIN_BY_DAY = {"A": ["Barbell Bench Press", "Standing Overhead Press"],
               "B": ["Barbell Row", "Pull-up (total load = BW + added)"],
               "C": ["Leg Press"]}


def tracker_rows():
    rows = []
    week_to_month = {}
    for m in MONTHS:
        w0, _ = WEEK[m["n"]]
        for k in range(4):
            week_to_month[w0 + k] = (m, k)
        if m.get("flex"):
            week_to_month[m["flex"]] = (m, None)
    for wk in range(1, 53):
        m, k = week_to_month[wk]
        for d in "ABC":
            for lift in MAIN_BY_DAY[d]:
                if k is None:
                    phase, presc, load, eff = "Flex week", "2×5 (or rest)", "50-60%", "Easy"
                else:
                    phase = m["title"]
                    presc, load, eff = m["main"][k]
                rows.append([wk, m["n"] if k is not None else f"{m['n']} (flex)", phase, d, lift, presc, load, eff])
    return rows


def write_tracker(path):
    header = ["Week", "Month", "Phase", "Day", "Lift", "Prescription", "Load (% 1RM)", "Effort",
              "Weight used (kg)", "Reps done (best set)", "RIR", "e1RM (kg)"]
    with open(path, "w", newline="", encoding="utf-8") as f:
        wr = csv.writer(f)
        wr.writerow(header)
        for r, row in enumerate(tracker_rows(), start=2):
            formula = f'=IF(AND(I{r}<>"",J{r}<>""),ROUND(I{r}*(1+(J{r}+IF(K{r}="",0,K{r}))/30),1),"")'
            wr.writerow(row + ["", "", "", formula])


# ---------------------------------------------------------------- web app data
LIFT_KEYS = {"Barbell Bench Press": "bench", "Leg Press": "legpress",
             "Barbell Row": "row", "Standing Overhead Press": "ohp",
             PULLUP_Q1["name"]: "pullup", PULLUP["name"]: "pullup"}
TEST_RM = {"bench": "1RM", "legpress": "5RM", "row": "5RM", "ohp": "3RM", "pullup": "3RM"}
KIND_NOTES = {
    "deload": "Deload week: main lifts as written. Everything else is cut to 2 sets, about 10-15% lighter, stopping at RIR 4+.",
    "test": "Test week: find your new maxes. Ramp up: bar ×10 → 40% ×8 → 60% ×5 → 75% ×3 → 85% ×1 → 90% ×1 → attempts. Rest 3-5 min between heavy attempts. Use a spotter or safeties.",
    "final": "Final assessment: work up to a heavy triple at RPE 9 on each main lift. Take progress photos and measurements this week.",
    "flex": "Flex week: an easy deload (recommended), a catch-up week, or full rest. Skip these sessions if you're taking the week off.",
}


def rest_sec(text):
    m = re.search(r"(\d+)(?:-\d+)?\s*(s|min)", text)
    if not m:
        return 90
    return int(m.group(1)) * (60 if m.group(2) == "min" else 1)


def app_main_sets(m, k, lift):
    sr, load, eff = m["main"][k]
    if sr == "TEST":
        return [dict(reps=TEST_RM[lift], eff="Max test", pct=None)], f"Test your {TEST_RM[lift]}"
    if sr == "FINAL":
        return [dict(reps="3", eff="Heavy triple, RPE 9", pct=None)], "Work up to a heavy triple at RPE 9"
    parts, loads = sr.split(" then "), load.split(" then ")
    out = []
    for i, part in enumerate(parts):
        n, reps = part.split("×")
        ld = loads[min(i, len(loads) - 1)]
        pct = None if "≈" in ld else float(ld.rstrip("%")) / 100
        e = eff if i == 0 else "Back-off"
        for _ in range(int(n)):
            out.append(dict(reps=reps, eff=e, pct=pct))
    return out, f"{sr} · {load} · {eff}"


def app_session(m, k, day, wk, kind):
    q = QUARTERS[m["q"]][day]
    exs = []
    group_rest = {}
    for label, e in q:
        if is_superset(label) and e["slot"] in "CI":
            g = label[:-1]
            if e["slot"] == "C" or g not in group_rest:
                group_rest[g] = rest_sec(m[e["slot"]][3])
    for label, e in q:
        group = label[:-1] if is_superset(label) else None
        if e["slot"] == "M":
            lift = LIFT_KEYS[e["name"]]
            if kind == "flex":
                sets, summary = [dict(reps="5", eff="Easy", pct=None)] * 2, "2×5 · 50-60% · easy"
            else:
                sets, summary = app_main_sets(m, k, lift)
            rest = rest_sec(m["main_rest"])
        else:
            n, sr, eff, rx_rest = rx(m, e)
            reps = sr.split("×", 1)[1]
            if e["slot"] == "X":
                eff, rest = "Strict", 60
                n = 2 if kind != "normal" else n
            else:
                rest = group_rest.get(group) or rest_sec(rx_rest)
                if kind == "deload":
                    n, eff = min(n, 2), "RIR 4+, lighter"
                elif kind in ("test", "final"):
                    n, eff = 2, "RIR 3"
                elif kind == "flex":
                    n, eff = 1, "RIR 4, easy"
            sets = [dict(reps=reps, eff=eff, pct=None)] * n
            summary = f"{n}×{reps}" + ("" if e["slot"] == "X" else f" · {eff}")
        exs.append(dict(e=exercise_id(e), label=label, slot=e["slot"], group=group, rest=rest,
                        spec=bool(m.get("spec") and e["spec"] and kind == "normal"),
                        rx=summary, sets=sets))
    note = KIND_NOTES.get(kind)
    if kind == "final" and day == "C":
        note += " Abs test today: max hollow body hold and max strict dragon flags."
    return dict(id=f"w{wk:02d}-{day}", week=wk, month=m["n"], day=day, kind=kind,
                title=f"Week {wk} · Day {day}", dayName=DAY_NAMES[day].split(": ", 1)[1],
                note=note, technique=m["technique"] if kind == "normal" else None,
                est=estimate_minutes(exs), ex=exs)


EXERCISES = {}
# Pure bodyweight moves: the app shows no weight logger for these.
BODYWEIGHT = re.compile(r"^(Hanging Knee Raise|Plank Shoulder Tap|Hanging Leg Raise \(straight|Toes-to-Bar|Reverse Crunch|"
                        r"Incline Reverse Crunch|Side Plank|Hollow Body Hold|Dragon Flag|L-Sit|"
                        r"Kneeling Ab Wheel|Ab Wheel Rollout)")


def exercise_id(e):
    key = (e["name"], e["cue"])
    for eid, data in EXERCISES.items():
        if (data["name"], data["cue"]) == key:
            return eid
    eid = f"e{len(EXERCISES) + 1}"
    EXERCISES[eid] = dict(name=e["name"], cue=e["cue"], muscles=e["muscles"], lift=LIFT_KEYS.get(e["name"]),
                          bw=bool(BODYWEIGHT.match(e["name"])))
    return eid


# ---------------------------------------------------------------- swaps for a day
# "Swap for today" in the app: similar exercises on other equipment, best first.
# These aren't in the plan itself; the last value marks pure bodyweight moves.
PRESS = {"Chest": 1, "Shoulders": .5, "Triceps": .5}
PULL = {"Back": 1, "Biceps": .5}
EXTRAS = {
    "Dumbbell Bench Press": (PRESS, "Elbows at about 45°, deep stretch at the bottom, press up and slightly in.", False),
    "Machine Chest Press": (PRESS, "Handles level with mid-chest, shoulder blades back and down.", False),
    "Incline Machine Press": (PRESS, "Handles level with the upper chest, slow on the way back.", False),
    "Decline Dumbbell Press": (PRESS, "Slight decline, lower to the lower chest, elbows tucked a little.", False),
    "Machine Dip": (PRESS, "Lean forward slightly, press down without shrugging.", False),
    "Seated Dumbbell Shoulder Press": ({"Shoulders": 1, "Triceps": .5}, "Back supported, lower to ear height, press up without arching.", False),
    "Machine Shoulder Press": ({"Shoulders": 1, "Triceps": .5}, "Handles start at ear height, back flat on the pad.", False),
    "Dumbbell Fly": ({"Chest": 1}, "Slight bend in the elbows, wide arc, stop at a comfortable stretch.", False),
    "Incline Dumbbell Fly": ({"Chest": 1}, "Bench at 30°, wide arc, hands meet over the upper chest.", False),
    "Machine Lateral Raise": ({"Shoulders": 1}, "Push with the elbows, stop at shoulder height.", False),
    "Dumbbell Reverse Fly": ({"Shoulders": 1}, "Chest on an incline bench, sweep the arms wide, squeeze the rear delts.", False),
    "Lying Dumbbell Triceps Extension": ({"Triceps": 1}, "Upper arms still, lower the dumbbells beside your head.", False),
    "Machine Triceps Extension": ({"Triceps": 1}, "Elbows on the pad, full lockout, slow return.", False),
    "Seated Cable Row": (PULL, "Chest up, pull to the lower ribs, let the shoulder blades stretch forward.", False),
    "One-Arm Dumbbell Row": (PULL, "Hand and knee on a bench, pull the elbow to your hip.", False),
    "Assisted Pull-up": (PULL, "Machine or band. Pick the help that lets you hit the reps.", True),
    "Lat Pulldown (wide grip)": (PULL, "Chest up, drive the elbows down to your ribs, control the way up.", False),
    "Single-Arm Cable Pulldown": (PULL, "Pull the elbow down to your ribs, full stretch at the top.", False),
    "Dumbbell Pullover": ({"Back": 1}, "Arms nearly straight, lower behind your head, pull back with the lats.", False),
    "Cable Curl": ({"Biceps": 1}, "Elbows still, squeeze at the top, slow on the way down.", False),
    "Machine Biceps Curl": ({"Biceps": 1}, "Upper arms flat on the pad, full stretch at the bottom.", False),
    "Rope Hammer Curl": ({"Biceps": 1}, "Neutral grip on a low cable, elbows still.", False),
    "EZ-Bar Reverse Curl": ({"Biceps": 1}, "Palms down, wrists straight, lighter than a normal curl.", False),
    "Cable Leg Extension": ({"Quads": 1}, "Ankle strap on a low cable, thigh still, squeeze at the top.", False),
    "Standing Cable Leg Curl": ({"Hamstrings": 1}, "Ankle strap on a low cable, knee still, heel to your glutes.", False),
    "Swiss-Ball Leg Curl": ({"Hamstrings": 1}, "Heels on the ball, hips up the whole set, pull the ball in.", True),
    "Slider Leg Curl": ({"Hamstrings": 1}, "Heels on sliders, hips up, slide out slowly and pull back in.", True),
    "Reverse Hyperextension": ({"Glutes": 1, "Hamstrings": .5}, "Chest on the pad, raise the legs to body height, squeeze the glutes.", False),
    "Cable Glute Kickback": ({"Glutes": 1, "Hamstrings": .5}, "Ankle strap, push the heel back without arching the lower back.", False),
    "Leg Press Calf Raise": ({"Calves": 1}, "Balls of the feet on the edge, 2 s pause in the stretch.", False),
    "Single-Leg Dumbbell Calf Raise": ({"Calves": 1}, "Stand on a step, 2 s pause in the stretch.", False),
    "Seated Dumbbell Calf Raise": ({"Calves": 1}, "Toes on a plate, dumbbells on your knees, 2 s pause at the bottom.", False),
    "Captain's Chair Leg Raise": ({"Abs": 1}, "Forearms on the pads, curl the pelvis up. Bend the knees to make it easier.", True),
    "Lying Leg Raise": ({"Abs": 1}, "Lower back pressed down, lower the legs slowly.", True),
    "Machine Crunch": ({"Abs": 1}, "Round the spine, bring the ribs to the pelvis.", False),
    "Weighted Crunch": ({"Abs": 1}, "Plate on your chest, shoulders off the floor, lower back stays down.", False),
    "Swiss-Ball Rollout": ({"Abs": 1}, "Forearms on the ball, ribs down, roll out without sagging.", True),
    "Barbell Rollout": ({"Abs": 1}, "Small round plates on a bar, kneel and roll like an ab wheel.", True),
    "Dead Bug": ({"Abs": 1}, "Lower back pressed down, opposite arm and leg out, slowly.", True),
    "Russian Twist": ({"Abs": 1}, "Lean back, plate in your hands, turn the ribs and not just the arms.", False),
    "Hollow Body Rock": ({"Abs": 1}, "Hold the hollow shape and rock without breaking it.", True),
}
_CRUNCH = ["Machine Crunch", "Weighted Crunch", "Weighted Decline Crunch"]
_RAISE = ["Captain's Chair Leg Raise", "Lying Leg Raise"]
_ROLL = ["Swiss-Ball Rollout", "Barbell Rollout"]
_TRI = ["Lying Dumbbell Triceps Extension", "Machine Triceps Extension", "EZ-Bar Skull Crusher"]
_SIDE = ["Dumbbell Lateral Raise", "Machine Lateral Raise"]
_LAT = ["Single-Arm Cable Pulldown", "Assisted Pull-up", "Dumbbell Pullover"]
_INCLINE = ["Incline Dumbbell Press (30°)", "Incline Machine Press", "Incline Barbell Press (30°)"]
SWAPS = {
    "Barbell Bench Press": ["Dumbbell Bench Press", "Machine Chest Press"],
    "Standing Overhead Press": ["Seated Dumbbell Shoulder Press", "Machine Shoulder Press"],
    "Barbell Row": ["Chest-Supported Row (T-bar or dumbbell)", "Seated Cable Row", "One-Arm Dumbbell Row"],
    PULLUP_Q1["name"]: ["Assisted Pull-up", "Lat Pulldown (wide grip)", "Neutral-Grip Lat Pulldown"],
    PULLUP["name"]: ["Neutral-Grip Lat Pulldown", "Lat Pulldown (wide grip)", "Assisted Pull-up"],
    "Leg Press": ["Dumbbell Reverse Lunge", "High-Box Dumbbell Step-up", "Dumbbell Walking Lunge"],
    "Incline Dumbbell Press (30°)": _INCLINE, "Incline Barbell Press (30°)": _INCLINE,
    "Low-Incline Barbell Press (15-30°)": _INCLINE[:2],
    "Weighted Dips": ["Machine Dip", "Decline Dumbbell Press"],
    "Pec Deck Fly": ["Cable Crossover", "Dumbbell Fly"],
    "Cable Crossover": ["Pec Deck Fly", "Dumbbell Fly"],
    "Low-to-High Cable Fly": ["Incline Dumbbell Fly", "Pec Deck Fly"],
    "Cable Lateral Raise": _SIDE, "Cable Y-Raise": _SIDE, "Lean-Away Cable Lateral Raise": _SIDE,
    "Dumbbell Lateral Raise": ["Cable Lateral Raise", "Machine Lateral Raise"],
    "Rope Triceps Pushdown": _TRI, "Straight-Bar Triceps Pushdown": _TRI, "Single-Arm Cable Pushdown": _TRI,
    "Overhead Rope Triceps Extension": _TRI,
    "EZ-Bar Skull Crusher": ["Lying Dumbbell Triceps Extension", "Machine Triceps Extension", "Rope Triceps Pushdown"],
    "Neutral-Grip Lat Pulldown": _LAT,
    "Straight-Arm Cable Pulldown": ["Dumbbell Pullover", "Single-Arm Cable Pulldown"],
    "Chest-Supported Row (T-bar or dumbbell)": ["Machine Chest-Supported Row", "Seated Cable Row", "One-Arm Dumbbell Row"],
    "Machine Chest-Supported Row": ["Chest-Supported Row (T-bar or dumbbell)", "Seated Cable Row", "One-Arm Dumbbell Row"],
    "Face Pull": ["Reverse Pec Deck", "Dumbbell Reverse Fly"],
    "Reverse Pec Deck": ["Rear-Delt Cable Fly", "Dumbbell Reverse Fly", "Face Pull"],
    "Rear-Delt Cable Fly": ["Reverse Pec Deck", "Dumbbell Reverse Fly"],
    "Incline Dumbbell Curl": ["Cable Curl", "EZ-Bar Curl", "Machine Biceps Curl"],
    "EZ-Bar Curl": ["Cable Curl", "Incline Dumbbell Curl", "Machine Biceps Curl"],
    "Hammer Curl": ["Rope Hammer Curl", "EZ-Bar Reverse Curl"],
    "Bayesian Cable Curl": ["Incline Dumbbell Curl", "Machine Biceps Curl"],
    "Preacher Curl": ["Machine Biceps Curl", "Cable Curl", "Incline Dumbbell Curl"],
    "Dumbbell Walking Lunge": ["Dumbbell Reverse Lunge", "High-Box Dumbbell Step-up"],
    "Dumbbell Reverse Lunge": ["High-Box Dumbbell Step-up", "Dumbbell Walking Lunge"],
    "Deficit Dumbbell Reverse Lunge": ["Dumbbell Reverse Lunge", "High-Box Dumbbell Step-up", "Dumbbell Walking Lunge"],
    "High-Box Dumbbell Step-up": ["Dumbbell Reverse Lunge", "Dumbbell Walking Lunge"],
    "Leg Extension": ["Cable Leg Extension", "Dumbbell Reverse Lunge", "High-Box Dumbbell Step-up"],
    "Seated Leg Curl": ["Standing Cable Leg Curl", "Swiss-Ball Leg Curl", "Slider Leg Curl"],
    "45° Back Extension": ["Reverse Hyperextension", "Cable Glute Kickback"],
    "Standing Calf Raise": ["Leg Press Calf Raise", "Single-Leg Dumbbell Calf Raise"],
    "Seated Calf Raise": ["Seated Dumbbell Calf Raise", "Leg Press Calf Raise"],
    "Hanging Knee Raise": _RAISE, "Hanging Leg Raise (straight legs)": _RAISE,
    "Toes-to-Bar (or Hanging Leg Raise)": _RAISE, "Weighted Hanging Leg Raise": _RAISE,
    "Reverse Crunch": ["Lying Leg Raise", "Captain's Chair Leg Raise"],
    "Incline Reverse Crunch": ["Reverse Crunch", "Lying Leg Raise"],
    "Cable Crunch": _CRUNCH, "Weighted Cable Crunch": _CRUNCH, "Heavy Cable Crunch": _CRUNCH,
    "Weighted Decline Crunch": ["Weighted Cable Crunch", "Machine Crunch", "Weighted Crunch"],
    "Kneeling Ab Wheel Rollout": _ROLL, "Ab Wheel Rollout (kneeling, full range)": _ROLL,
    "Ab Wheel Rollout (from feet, shortened range)": _ROLL, "Ab Wheel Rollout (from feet)": _ROLL,
    "Plank Shoulder Tap": ["Dead Bug"], "Renegade Row": ["Plank Shoulder Tap", "Dead Bug"],
    "Cable Woodchopper (high to low)": ["Russian Twist", "Dead Bug"],
    "Dragon Flag Negative": ["Lying Leg Raise", "Hollow Body Rock"],
    "Dragon Flag": ["Lying Leg Raise", "Hollow Body Rock"],
    "L-Sit Hold (dip bars or parallettes)": ["Hollow Body Hold"],
    # Side planks, the hollow hold and the suitcase carry need nothing that can be taken.
}
# "Not in this plan" (README), and exercises since taken out of it.
NOT_ALLOWED = re.compile(r"squat|deadlift|\brdl\b|romanian|good morning|hip thrust|glute bridge|rack pull|nordic|"
                         r"lying leg curl|overhead cable triceps|pallof|treadmill|bike|rower", re.I)


def add_swaps(sessions):
    """Give each exercise its swaps (by id), and check every session has one left to offer."""
    for name, (muscles, cue, bw) in EXTRAS.items():
        EXERCISES[exercise_id(ex(name, "C", muscles, cue))]["bw"] = bw
    by_name = {}
    for eid, e in EXERCISES.items():
        by_name.setdefault(e["name"], eid)
    for name in {*EXTRAS, *SWAPS, *(n for names in SWAPS.values() for n in names)}:
        assert name in by_name, f"swap for an unknown exercise: {name}"
        assert not NOT_ALLOWED.search(name), f"not allowed in this plan: {name}"
    for e in EXERCISES.values():
        e["swaps"] = [by_name[n] for n in SWAPS.get(e["name"], []) if n != e["name"]]
    for s in sessions:
        here = {EXERCISES[x["e"]]["name"] for x in s["ex"]}
        for x in s["ex"]:
            left = [i for i in EXERCISES[x["e"]]["swaps"] if EXERCISES[i]["name"] not in here]
            assert left or not EXERCISES[x["e"]]["swaps"], (s["id"], EXERCISES[x["e"]]["name"], "no swap left")


def estimate_minutes(exs):
    total, seen = 10.0, set()  # 10 min warm-up
    for x in exs:
        if x["group"]:
            if x["group"] in seen:
                continue
            seen.add(x["group"])
            members = [y for y in exs if y["group"] == x["group"]]
            rounds = max(len(y["sets"]) for y in members)
            total += rounds * (len(members) * 50 + members[0]["rest"]) / 60
        else:
            total += len(x["sets"]) * (50 + x["rest"]) / 60
    return int(round(total / 5) * 5)


def app_plan():
    sessions = []
    for m in MONTHS:
        w0, _ = WEEK[m["n"]]
        for k in range(4):
            kind = m["w4"] if (k == 3 and m["w4"] != "normal") else "normal"
            for day in "ABC":
                sessions.append(app_session(m, k, day, w0 + k, kind))
        if m.get("flex"):
            for day in "ABC":
                sessions.append(app_session(m, 0, day, m["flex"], "flex"))
    add_swaps(sessions)
    months = [dict(n=m["n"], title=m["title"], quarter=m["q"], weeks=list(WEEK[m["n"]]), goal=m["goal"],
                   technique=m["technique"], nutrition=m["nutrition"], base=m["base"],
                   planned={k: round(v, 1) for k, v in weekly_volume(m).items()}) for m in MONTHS]
    return dict(muscles=MUSCLES, months=months, exercises=EXERCISES, sessions=sessions)


def main():
    (OUT / "months").mkdir(parents=True, exist_ok=True)
    (OUT / "tracker").mkdir(parents=True, exist_ok=True)
    for m in MONTHS:
        (OUT / "months" / f"{m['slug']}.md").write_text(month_md(m), encoding="utf-8")
    (OUT / "README.md").write_text(readme(), encoding="utf-8")
    write_tracker(OUT / "tracker" / "main-lifts-tracker.csv")
    (OUT / "web").mkdir(exist_ok=True)
    (OUT / "web" / "plan.json").write_text(
        json.dumps(app_plan(), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
