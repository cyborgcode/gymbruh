// What an AI assistant can ask: five read-only tools over the plan and one copy of the
// workouts. The weights come from the app's own rules (web/js/weights.js), so they're
// the ones the phone shows.
import { readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { state, plan, info, nextSession, workouts, lastTime, isEasy, bestE1rm } from '../web/js/store.js';
import { todaysWeights, noWeight, loggedText, weightText, topReps, isCarry } from '../web/js/weights.js';
import { clock, dur, e1rm, fmt1, isHold } from '../web/js/util.js';

Object.assign(plan, JSON.parse(readFileSync(new URL('../web/plan.json', import.meta.url), 'utf8')));
plan.sessions.forEach((s, i) => { s.idx = i; plan.byId[s.id] = s; });

const KIND = { normal: '', deload: 'deload week', flex: 'flex week', test: 'max test', final: 'final max test' };
const LIFTS = [['bench', 'Bench press'], ['ohp', 'Overhead press'], ['row', 'Barbell row'], ['legpress', 'Leg press']];
const list = (a) => a.filter(Boolean).join(' · ');
const titleOf = (s) => list([`Week ${s.week}, Day ${s.day} (${s.dayName})`, KIND[s.kind]]);

// ---- dates, in the phone's time zone (a server's own is UTC)
let zone = 'UTC';
const useZone = (tz) => {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); zone = tz || 'UTC'; } catch (e) { zone = 'UTC'; }
};
const dayOf = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(ms); // 2026-12-26
const shift = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
const mondayOf = (day) => shift(day, -((new Date(day).getUTCDay() + 6) % 7));
const nice = (day) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(Date.parse(day)).replace(',', '');
const when = (w) => nice(dayOf(w.start));
const ago = (day) => {
  const n = Math.round((Date.parse(dayOf(Date.now())) - Date.parse(day)) / 864e5);
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
};

// ---- workouts
const setsText = (inf, sets) => loggedText(inf, sets.map((s) => ({ w: s.w })));
const byName = (name) => Object.values(plan.exercises).find((e) => e.name === name);
// "4 sets of 8, 60 kg" · "3 sets of 30 m/side, 24 kg" · "4 sets (3, 5, 5, 5 reps), 100, then 87.5 kg"
const loggedLine = (x, w) => {
  const planned = plan.byId[w.sid]?.ex.find((p) => info(p).name === x.n)?.sets[0].reps || '';
  const reps = x.sets.map((t) => t.r);
  const each = isHold(planned) || isCarry(planned) ? ` of ${planned}`
    : !reps[0] ? '' : reps.every((r) => r === reps[0]) ? ` of ${reps[0]}` : ` (${reps.map((r) => r || '?').join(', ')} reps)`;
  const weight = setsText({ name: x.n, lift: x.lift }, x.sets);
  return `${x.n}: ${x.sets.length} set${x.sets.length === 1 ? '' : 's'}${each}${weight ? `, ${weight}` : ''}${x.top ? ', got the top of the rep range on every set' : ''}`;
};
const workoutText = (w) => [
  `${when(w)}: ${w.title} (${w.dayName}), ${dur(w.dur)}${w.vol ? `, ${w.vol} kg lifted in total` : ''}`,
  ...w.ex.map((x) => `- ${loggedLine(x, w)}`),
].join('\n');

function exerciseText(x, s) {
  const inf = info(x);
  const last = lastTime(inf);
  const weights = todaysWeights(x, s);
  const test = x.slot === 'M' && (s.kind === 'test' || s.kind === 'final');
  const weight = noWeight(x) ? 'bodyweight' : test ? 'work up to your max' : setsText(inf, weights.map((w) => ({ w }))) || 'choose one that fits (nothing logged yet)';
  const lastText = last ? setsText({ name: last.n, lift: last.lift }, last.sets) : '';
  const top = topReps(x, s);
  return [
    `${x.label}. ${inf.name}: ${x.rx}`,
    `   Weight: ${weight}${lastText ? ` (last time ${lastText})` : ''}. Rest: ${clock(x.rest)}.${top ? ` Goes up once every set reaches ${top}.` : ''}`,
  ].join('\n');
}

function sessionText(s) {
  const m = plan.months[s.month - 1];
  const done = workouts().filter((w) => w.sid === s.id).at(-1);
  const pair = s.ex.filter((x) => x.group).map((x) => x.label);
  const status = done ? `Done on ${when(done)}. What was logged:\n${workoutText(done)}\n\nThe plan for it, with the weights for doing it now:`
    : state.status[s.id] === 'done' ? 'Marked as done.' : state.status[s.id] === 'skipped' ? 'Skipped.' : nextSession()?.id === s.id ? 'This is the next workout.' : 'Not done yet.';
  return [
    `${titleOf(s)}, about ${s.est} min. Month ${m.n}: ${m.title}.`, status, s.note,
    '', ...s.ex.map((x) => exerciseText(x, s)), '',
    s.technique && `Technique: ${s.technique}`,
    pair.length && `${pair.join(' and ')} are done as a superset.`,
  ].filter((t) => t != null && t !== false && t !== 0).join('\n');
}

function progressText() {
  const all = workouts(), today = dayOf(Date.now()), week = mondayOf(today);
  const count = (v) => plan.sessions.filter((s) => state.status[s.id] === v).length;
  const next = nextSession(), last = all.at(-1);
  const weeks = Array.from({ length: 8 }, (_, i) => shift(week, -7 * i));
  const inWeek = (from) => all.filter((w) => { const d = dayOf(w.start); return d >= from && d < shift(from, 7); });
  const lifts = LIFTS.map(([key, name]) => {
    const pts = all.flatMap((w) => {
      const top = Math.max(0, ...w.ex.filter((x) => x.lift === key).flatMap((x) => x.sets.map((t) => (t.w > 0 && t.r > 0 && t.r <= 12 ? e1rm(t.w, t.r) : 0))));
      return top ? [[top, w]] : [];
    });
    if (!pts.length) return `- ${name}: nothing logged yet`;
    return `- ${name}: ${fmt1(pts.at(-1)[0])} kg now (${when(pts.at(-1)[1])}), ${fmt1(pts[0][0])} kg at first (${when(pts[0][1])}), best this year ${fmt1(bestE1rm(key) || pts.at(-1)[0])} kg`;
  });
  const pull = all.flatMap((w) => w.ex.filter((x) => x.lift === 'pullup' && x.sets.some((t) => t.w != null)).map((x) => [w, x])).at(-1);
  lifts.push(`- Pull-up: ${pull ? `${setsText({ lift: 'pullup' }, pull[1].sets)} (${when(pull[0])})` : 'nothing logged yet'}`);
  const recent = all.filter((w) => dayOf(w.start) > shift(today, -28));
  const muscles = Object.fromEntries(plan.muscles.map((m) => [m, 0]));
  for (const w of recent) for (const x of w.ex) for (const [m, f] of Object.entries(x.m || byName(x.n)?.muscles || {})) muscles[m] = (muscles[m] || 0) + f * x.sets.length;
  const skipped = next ? plan.sessions.filter((s) => s.month === next.month && state.status[s.id] === 'skipped') : [];
  return [
    `Today: ${nice(today)}.`,
    `Plan: ${count('done')} of ${plan.sessions.length} sessions done, ${count('skipped')} skipped. ${next ? `Next: ${titleOf(next)}, month ${next.month} of ${plan.months.length}.` : 'The whole plan is finished.'}`,
    last ? `Last workout: ${last.title} (${last.dayName}), ${when(last)}, ${ago(dayOf(last.start))}.` : 'No workouts logged yet.',
    next && `Skipped in month ${next.month}: ${skipped.length ? skipped.map((s) => `week ${s.week} day ${s.day}`).join(', ') : 'none'}. (The app doesn't record when a session was skipped, and weeks before the starting week count as skipped.)`,
    '', 'Workouts per week (the plan is 3, weeks start on Monday):',
    ...weeks.map((from, i) => `- ${i === 0 ? 'This week' : `Week of ${nice(from)}`}: ${inWeek(from).length}${inWeek(from).length ? ` (${inWeek(from).map((w) => w.dayName).join(', ')})` : ''}`),
    '', 'Main lifts, estimated one-rep max:', ...lifts,
    '', `Sets per muscle in the last 28 days: ${Object.entries(muscles).map(([m, n]) => `${m} ${fmt1(n)}`).join(', ')}.`,
  ].filter((t) => t != null && t !== false).join('\n');
}

function historyText({ from, to, limit }) {
  const found = workouts().filter((w) => (!from || dayOf(w.start) >= from) && (!to || dayOf(w.start) <= to)).reverse();
  if (!found.length) return from || to ? 'No workouts in those dates.' : 'No workouts logged yet.';
  const shown = found.slice(0, limit);
  return [`${found.length} workout${found.length === 1 ? '' : 's'}${shown.length < found.length ? `, the latest ${shown.length} shown` : ''}, newest first.`, ...shown.map(workoutText)].join('\n\n');
}

// "bench" finds Barbell Bench Press: every word must be in the name; the shortest wins.
function findExercises(query) {
  const plain = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, ''); // "pullups" and "pull up" both find Pull-up
  const words = query.split(/\s+/).map((w) => plain(w).replace(/s$/, '')).filter(Boolean);
  const names = new Set([...Object.values(plan.exercises).map((e) => e.name), ...state.workouts.flatMap((w) => w.ex.map((x) => x.n))]);
  const exact = [...names].filter((n) => n.toLowerCase() === query.trim().toLowerCase());
  if (exact.length) return exact;
  if (!words.length) return [];
  const logged = (n) => state.workouts.some((w) => w.ex.some((x) => x.n === n));
  return [...names].filter((n) => words.every((w) => plain(n).includes(w)))
    .sort((a, b) => logged(b) - logged(a) || a.length - b.length);
}

function exerciseReport({ name }) {
  const [found, ...others] = findExercises(name);
  if (!found) return `No exercise called "${name}" in the plan or the logged workouts.`;
  const inf = byName(found);
  const rows = workouts().flatMap((w) => w.ex.filter((x) => x.n === found || (inf?.lift && x.lift === inf.lift)).map((x) => [w, x]));
  const best = rows.flatMap(([w, x]) => x.sets.filter((t) => t.w > 0).map((t) => [t.w, w])).reduce((a, b) => (a && a[0] >= b[0] ? a : b), null);
  const coming = plan.sessions.slice(nextSession()?.idx ?? plan.sessions.length).find((s) => !state.status[s.id] && s.ex.some((x) => info(x).name === found));
  return [
    found,
    inf && `Muscles: ${Object.keys(inf.muscles).join(', ')}. How: ${inf.cue}`,
    inf?.swaps?.length && `Can be swapped for: ${inf.swaps.map((id) => plan.exercises[id].name).join(', ')}.`,
    coming ? `Next time, ${titleOf(coming)}:\n${coming.ex.filter((x) => info(x).name === found).map((x) => exerciseText(x, coming)).join('\n')}` : 'Not coming up again in the plan.',
    best && `Heaviest: ${weightText(inf || {}, best[0])} on ${when(best[1])}.`,
    '', rows.length ? 'Every time it was done, newest first:' : 'Never done yet.',
    ...rows.reverse().slice(0, 60).map(([w, x]) => `- ${when(w)}${isEasy(w.kind) ? ` (${KIND[w.kind]}, lighter on purpose)` : ''}: ${loggedLine(x, w)}`),
    others.length && `\nOther matches: ${others.slice(0, 8).join(', ')}.`,
  ].filter((t) => t != null && t !== false && t !== 0).join('\n');
}

function planText({ month }) {
  if (!month) return ['The 12 months of the plan (weeks 13, 26, 39 and 52 are easy flex weeks):', ...plan.months.map((m) => `${m.n}. ${m.title}, weeks ${m.weeks[0]}-${m.weeks[1]}: ${m.goal}`)].join('\n');
  const m = plan.months[month - 1];
  return [
    `Month ${m.n}: ${m.title}, weeks ${m.weeks[0]}-${m.weeks[1]}`, `Goal: ${m.goal}`, `How heavy: ${m.base}`, `Technique: ${m.technique}`, `Food: ${m.nutrition}`,
    ...plan.sessions.filter((s) => s.month === month).map((s) => `\n${titleOf(s)}${state.status[s.id] ? `, ${state.status[s.id]}` : ''}\n${s.ex.map((x) => `- ${x.label}. ${info(x).name}: ${x.rx}`).join('\n')}`),
  ].join('\n');
}

const INSTRUCTIONS = `GymBruh is the user's gym app: a 52-week plan of 3 workouts a week (Day A Push, Day B Pull, Day C Legs). These tools read the plan and the workouts sent from the user's phone. They can't change anything: the user logs workouts in the app.
- Sessions follow each other in order, not by date: "today's workout" is the next one.
- Weights are in kg. The reps logged are the plan's (the low end of the range) unless it says the top of the range was reached.
- RIR is reps in reserve: how many more reps could have been done.
- Left out of this plan on purpose, so don't suggest them: cardio, every kind of squat, deadlift (Romanian and good mornings too), hip thrust and glute bridge.`;

export function createServer(copy) {
  const server = new McpServer({ name: 'gymbruh', title: 'GymBruh', version: '1.0.0' }, { instructions: INSTRUCTIONS });
  const tool = (name, title, description, inputSchema, answer) => server.registerTool(name, {
    title, description, inputSchema, annotations: { title, readOnlyHint: true, openWorldHint: false },
  }, (args) => {
    // The app's functions read one shared state. Nothing below waits, so two requests
    // at once can't see each other's workouts.
    Object.assign(state, { status: copy.status, workouts: copy.workouts });
    useZone(copy.tz);
    try {
      return { content: [{ type: 'text', text: answer(args) }] };
    } finally {
      Object.assign(state, { status: {}, workouts: [] });
    }
  });
  const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

  tool('get_workout', 'See a workout', "The next workout, with every exercise, its sets, reps, rest and the weight to use. Give a week and day for another one of the plan.",
    z.object({ week: z.number().int().min(1).max(52).optional().describe('Week of the plan, 1-52'), day: z.enum(['A', 'B', 'C']).optional().describe('A = Push, B = Pull, C = Legs') }),
    ({ week, day: d }) => {
      const next = nextSession();
      if (!week && !d) return next ? sessionText(next) : 'The whole plan is finished: there is no next workout.';
      const open = plan.sessions.filter((s) => (!week || s.week === week) && (!d || s.day === d));
      return sessionText(open.find((s) => !state.status[s.id]) || open[0]);
    });
  tool('get_progress', 'See progress', 'Where the user is in the plan: sessions done and skipped, workouts per week, the main lifts over time, and sets per muscle.', z.object({}), progressText);
  tool('get_history', 'See past workouts', 'Finished workouts with the weights lifted, newest first.',
    z.object({ from: day.optional().describe('First date, YYYY-MM-DD'), to: day.optional().describe('Last date, YYYY-MM-DD'), limit: z.number().int().min(1).max(50).default(10).describe('How many workouts at most') }), historyText);
  tool('get_exercise', 'See an exercise', 'One exercise: how to do it, what can replace it, the weight for next time, and every time it was done.',
    z.object({ name: z.string().min(1).max(100).describe('Its name or part of it, such as "bench press"') }), exerciseReport);
  tool('get_plan', 'See the plan', 'The 12 months of the plan, or every session of one month.',
    z.object({ month: z.number().int().min(1).max(12).optional().describe('Month of the plan, 1-12') }), planText);
  return server;
}
