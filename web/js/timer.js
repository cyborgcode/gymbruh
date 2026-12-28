// Rest timer. Tap an exercise's ⏱ button: the rest runs in the workout's header (a
// small pill at the top on the other tabs), beeps, and goes away by itself. Tap it
// for −15 / Skip / +15. It stores an end timestamp, so it keeps counting if iOS
// backgrounds or closes the app, and keeps the screen awake while it runs.
import { state, save } from './store.js';
import { clock, beep, ICON } from './util.js';

const LATE_MAX = 30 * 60;  // seconds: a rest that ended longer ago than this isn't worth telling
const LATE_SHOW = 15000;   // how long "Rest ended" stays

// ---- keep the screen on while a timer runs (where the browser supports it)
let lock = null, pending = false;
async function keepAwake(on) {
  try {
    if (on && !lock && !pending && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      pending = true;
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    } else if (!on && lock) {
      await lock.release();
      lock = null;
    }
  } catch (e) { lock = null; } finally { pending = false; }
}

export function startTimer(sec, label = 'Rest') {
  state.timer = { end: Date.now() + sec * 1000, label, rang: false, id: Date.now() };
  save();
  tick();
}

export function clearTimer() {
  state.timer = null;
  save();
  keepAwake(false);
  tick();
}

// −15 / +15
export function adjustTimer(delta) {
  const t = state.timer;
  if (!t || t.rang) return;
  t.end = Math.max(Date.now(), t.end + delta * 1000);
  save();
  tick();
}

// A tap on the header while resting: shows or hides −15 / Skip / +15. Once the rest is
// over, it dismisses it.
export function tapTimer() {
  const t = state.timer;
  if (!t) return;
  if (t.late || t.rang) { clearTimer(); return; }
  t.open = !t.open;
  save();
  tick();
}

// The pill on the other tabs. A tap goes back to the workout, or dismisses "Rest ended".
function drawPill(rest) {
  const el = document.getElementById('timer');
  el.hidden = !rest;
  if (!rest) return;
  if (!el.firstChild) {
    el.innerHTML = `<button class="t-mini">${ICON.timer}<span></span><b></b></button>`;
    el.firstChild.onclick = () => { if (state.timer?.late) clearTimer(); else location.hash = '#/today'; };
  }
  el.classList.toggle('over', !!rest.over);
  el.firstChild.setAttribute('aria-label', rest.late ? 'Dismiss' : 'Back to the workout');
  el.querySelector('span').textContent = rest.label.split(' · ')[0];
  el.querySelector('b').textContent = rest.time;
}

// Shows the rest in the workout's header (its markup is in workout.js), where the progress
// bar becomes the rest running out, or as the pill. part is how much of the rest is left,
// 1 to 0. With no rest to show, the header is its own again.
function draw(rest) {
  const head = document.querySelector('.wk-head');
  drawPill(head ? null : rest);
  if (!head) return;
  head.classList.toggle('resting', !!rest);
  head.classList.toggle('over', !!rest?.over);
  head.classList.toggle('late', !!rest?.late);
  head.classList.toggle('open', !!rest?.open);
  if (!rest) return;
  head.querySelector('.wk-rl').textContent = head.classList.contains('all') ? `${rest.label} · ${rest.time}` : rest.label; // Finish has the time's place
  head.querySelector('.wk-rt').textContent = rest.time;
  head.querySelector('.wk-bar b').style.transform = `translateX(${((rest.part - 1) * 100).toFixed(2)}%)`;
  const tap = head.querySelector('.wk-rest');
  tap.setAttribute('aria-label', rest.over ? 'Dismiss' : 'Change or skip the rest');
  tap.setAttribute('aria-expanded', !!rest.open);
}

export function tick() {
  const t = state.timer;
  if (!t) { draw(null); return; }
  // A rest belongs to a workout: without one (discarded, or data replaced) it goes too.
  if (!state.active) { clearTimer(); return; }
  const left = (t.end - Date.now()) / 1000;
  if (left < -1.6 && !t.late) {
    // Over. If you were here to see it, it just closes; if you were away (phone locked,
    // another app), it says so when you're back.
    if ((t.rang && !t.missed) || left < -LATE_MAX) { clearTimer(); return; }
    if (document.hidden) return;
    t.late = Date.now();
    save();
  }
  if (t.late) {
    if (Date.now() - t.late > LATE_SHOW) { clearTimer(); return; }
    keepAwake(false);
    draw({ label: 'Rest ended', time: `${clock(-left)} ago`, part: 0, over: true, late: true });
    return;
  }
  keepAwake(true);
  if (left > 0) {
    draw({ label: t.label, time: clock(Math.ceil(left)), part: Math.min(1, (left * 1000) / (t.end - t.id)), open: t.open }); // t.id: when it started
    if (left < 0.5) setTimeout(tick, left * 1000 + 5); // rings on time, not at the next half second
    return;
  }
  draw({ label: 'Rest done', time: 'Go!', part: 1, over: true });
  if (t.rang) return;
  t.rang = true;
  t.missed = document.hidden;
  save();
  beep();
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}
