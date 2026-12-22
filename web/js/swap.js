// "Swap for today": do a similar exercise when the machine is taken. Only the
// workout in progress changes; the plan and its names stay as they are. A swap is
// stored by name (state.active.swap = { position: name }), so a plan update can't
// turn it into something else.
import { state, plan, info } from './store.js';
import { firstInt, isHold } from './util.js';

const idOf = (name) => Object.keys(plan.exercises).find((id) => plan.exercises[id].name === name);

// The plan's entry for another exercise: same sets and rest. What only made sense for
// the original goes: a % of its max, "(heavier)", "+ drop set". Low reps belong to the
// original too: a main lift's sets of 1-5 become 6-8, as heavy triples don't suit
// dumbbells and machines, and a hard ab move's 3-7 become 10-12 of an easier one.
function swapped(x, name) {
  const e = name && idOf(name);
  if (!e || e === x.e) return x;
  const plain = (reps) => reps.replace(/\s*(\(|\+ ).*$/, '');
  let sets = x.sets.map((t) => ({ ...t, reps: plain(t.reps), pct: null }));
  let rx = x.rx.split(' · ').filter((p) => !p.includes('%')).map((p, i) => (i ? p : plain(p))).join(' · ');
  if (x.slot === 'M' && sets.some((t) => firstInt(t.reps) < 6)) {
    const eff = x.rx.split(' · ').slice(2).find((p) => /^(RIR|easy)/.test(p)) || 'RIR 2';
    sets = sets.map((t) => ({ ...t, reps: '6-8', eff }));
    rx = `${sets.length}×6-8 · ${eff}`;
  }
  if (x.slot === 'X' && firstInt(sets[0].reps) < 8 && !isHold(sets[0].reps)) {
    const reps = sets[0].reps.endsWith('/side') ? '10/side' : '10-12';
    sets = sets.map((t) => ({ ...t, reps }));
    rx = `${sets.length}×${reps}`;
  }
  return { ...x, e, slot: x.slot === 'M' ? 'C' : x.slot, sets, rx, was: x.e };
}

// The workout in progress as you're doing it: the plan's session with today's swaps.
export function liveSession() {
  const a = state.active, s = a && plan.byId[a.sid];
  if (!s) return null;
  return { ...s, ex: s.ex.map((x, i) => swapped(x, a.swap?.[i])) };
}

// What you can do instead of exercise i: ids, best first. Not what's in today's
// session already, and nothing for a max test (you'd be testing something else).
export function swapOptions(s, i) {
  const planned = plan.byId[s.id].ex[i];
  if (planned.slot === 'M' && (s.kind === 'test' || s.kind === 'final')) return [];
  const here = new Set([...s.ex, ...plan.byId[s.id].ex].map((x) => info(x).name));
  return (info(planned).swaps || []).filter((id) => !here.has(plan.exercises[id].name));
}
