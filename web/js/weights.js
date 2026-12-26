// Today's weights, worked out for you, so training needs as little logging as
// possible: each set's box is filled in before you start, and you only change
// what's wrong. The rules are the plan's (README, "Progression rules").
import { info, lastTime, bestE1rm, isEasy } from './store.js';
import { num, fmt1, firstInt, isHold, roundDown } from './util.js';

const EASY = 0.87;    // deload and flex weeks: accessories "about 10-15% lighter"
const mean = (rx) => { const m = rx.match(/(\d+)(?:-(\d+))?%/); return m ? (+m[1] + +(m[2] || m[1])) / 200 : null; };
const snap = (w) => roundDown(w, w < 10 ? 1 : 2.5);
const isTest = (x, s) => x.slot === 'M' && (s.kind === 'test' || s.kind === 'final');

export const isCarry = (reps) => /^\d+(-\d+)?\s*m\b/.test(reps); // "20 m/side"

// Nothing to log: a bodyweight exercise, or a weighted one's bodyweight weeks.
export const noWeight = (x) => info(x).bw || /\(bodyweight\)/.test(x.sets[0].reps);

// One step up or down: 2.5 kg, or 1 kg for light dumbbells and cables.
export const stepOf = (inf, w) => (inf.lift || w >= 10 || w % 1 ? 2.5 : 1);
export const stepBy = (inf, w, dir) => {
  const step = dir < 0 && w === 10 && !inf.lift ? 1 : stepOf(inf, w);
  return Math.max(0, Math.min(999, w + dir * step));
};

// The top of the rep range ("10-12" → 12) if hitting it on every set means more
// weight next time, or null: not for easy weeks, tests, holds and carries, or main
// lifts done at a % (their weight comes from your e1RM; pull-ups can't use one, so they ask).
export function topReps(x, s) {
  if (noWeight(x) || isEasy(s.kind) || isTest(x, s)) return null;
  if (x.sets.some((t) => (t.pct && info(x).lift !== 'pullup') || t.reps !== x.sets[0].reps || isHold(t.reps) || isCarry(t.reps))) return null;
  const m = x.sets[0].reps.match(/^(\d+)(?:-(\d+))?/);
  return m ? +(m[2] || m[1]) : null;
}

// Each set's weight for today, or null where there's nothing to go on (never done
// before) or guessing would be wrong (a max test is what you lift, not a plan).
export function todaysWeights(x, s) {
  const inf = info(x);
  const none = x.sets.map(() => null);
  if (noWeight(x) || isTest(x, s)) return none;
  const easy = isEasy(s.kind);
  const pullup = inf.lift === 'pullup'; // logged as added weight, so a % of it means nothing
  const best = x.slot === 'M' && !pullup ? bestE1rm(inf.lift) : null;
  const easyPct = easy && x.slot === 'M' ? mean(x.rx) : null;
  const last = lastTime(inf);
  const logged = last ? last.sets.filter((t) => t.w != null) : [];
  return x.sets.map((t, k) => {
    const pct = t.pct || easyPct;
    if (pct && best) return roundDown(pct * best);
    if (!logged.length) return pullup && !t.pct ? 0 : null; // 0 = just your bodyweight
    const was = last.sets[k]?.w != null ? last.sets[k] : logged.at(-1);
    if (easy) return pullup ? (was.w ? null : 0) : snap(was.w * EASY);
    const w = last.top ? stepBy(inf, was.w, 1) : was.w;
    // More reps than last time (a new block): lighter, by the same formula as the e1RM.
    // Seconds and metres aren't reps: a longer hold or carry keeps its weight.
    const reps = isHold(t.reps) || isCarry(t.reps) ? 0 : firstInt(t.reps);
    if (!was.r || reps <= was.r) return w;
    if (pullup) return was.w ? null : 0;
    return snap((w * (1 + was.r / 30)) / (1 + reps / 30));
  });
}

// "60 kg" · "+5 kg" and "Bodyweight" for pull-ups.
export const weightText = (inf, w) => (inf.lift !== 'pullup' ? `${fmt1(w)} kg` : w ? `+${fmt1(w)} kg` : 'Bodyweight');

// What's logged for an exercise in one line: "60 kg" · "100, then 87.5 kg" · "20-22.5 kg"
// · "+20 kg, then ?" when later sets are still empty.
export function loggedText(inf, log) {
  const w = log.map((e) => num(e.w)).filter((v) => v != null);
  if (!w.length) return '';
  const lo = Math.min(...w), hi = Math.max(...w);
  if (w.length < log.length) return `${weightText(inf, w[0])}, then ?`;
  if (lo === hi) return weightText(inf, hi);
  if (w.length > 2 && w.slice(1).every((v) => v === w[1])) return `${fmt1(w[0])}, then ${weightText(inf, w[1])}`;
  return `${fmt1(lo)}-${weightText(inf, hi)}`;
}
