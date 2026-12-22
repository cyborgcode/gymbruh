// Rest timer popup. Tap an exercise's ⏱ button: the overlay opens, counts
// down, beeps, and closes by itself. "Hide" shrinks it to a small pill (tap
// the pill to bring it back) so a long timer never blocks the workout. It
// stores an end timestamp, so it keeps counting if iOS backgrounds or closes
// the app, and keeps the screen awake while it runs. Under the ring it shows
// the set's weight (from workout.js), so logging needs no other screen.
import { state, save } from './store.js';
import { clock, beep, ICON } from './util.js';

const LATE_MAX = 30 * 60;  // seconds: a rest that ended longer ago than this isn't worth telling
const LATE_SHOW = 15000;   // how long the "Rest ended" pill stays

const R = 52;
const CIRC = 2 * Math.PI * R;
const box = () => document.getElementById('timer');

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

// What's under the ring: draw(ids) returns markup for the exercises just done, and
// act(button) handles a tap on one of its [data-p] buttons.
let panel = null, drawn = null;
export const timerPanel = (p) => { panel = p; };
function drawPanel(el, t) {
  drawn = t.id;
  const html = (panel && t.ex && panel.draw(t.ex)) || '';
  el.querySelector('.t-log').innerHTML = html;
  el.classList.toggle('logging', !!html);
}

// ex: the exercises (by position) whose set you just did.
export function startTimer(sec, label = 'Rest', ex = null) {
  // Close the keyboard first, otherwise it can cover the timer buttons.
  if (document.activeElement && document.activeElement.matches('input, select')) document.activeElement.blur();
  state.timer = { end: Date.now() + sec * 1000, total: sec, label, rang: false, mini: false, ex, id: Date.now() };
  save();
  tick();
}

export function clearTimer() {
  state.timer = null;
  save();
  keepAwake(false);
  tick();
}

function adjust(delta) {
  const t = state.timer;
  if (!t || t.rang) return;
  t.end = Math.max(Date.now(), t.end + delta * 1000);
  t.total = Math.max(5, t.total + delta);
  save();
  tick();
}

export function setMini(mini) {
  if (!state.timer) return;
  state.timer.mini = mini;
  drawn = null; // the exercise may have changed meanwhile
  save();
  tick();
}

function build(el) {
  el.innerHTML = `
    <div class="t-card" role="timer">
      <div class="t-top"><span class="t-label"></span><button data-t="hide" class="t-hide">Hide</button></div>
      <div class="t-ring">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="${R}" class="t-track"/>
          <circle cx="60" cy="60" r="${R}" class="t-prog" stroke-dasharray="${CIRC.toFixed(1)}"/>
        </svg>
        <div class="t-time"></div>
      </div>
      <div class="t-log"></div>
      <div class="t-btns">
        <button data-t="-15" aria-label="Minus 15 seconds">−15</button>
        <button data-t="x" class="t-skip">Skip</button>
        <button data-t="15" aria-label="Plus 15 seconds">+15</button>
      </div>
    </div>
    <button class="t-mini" data-t="show" aria-label="Show timer">${ICON.timer}<span class="t-mini-label"></span><b class="t-mini-time"></b></button>`;
  el.onclick = (ev) => {
    const p = ev.target.closest('[data-p]');
    if (p) {
      panel.act(p);
      if (state.timer) drawPanel(el, state.timer);
      return;
    }
    const b = ev.target.closest('[data-t]');
    if (!b) return;
    const t = b.dataset.t;
    if (t === 'x' || state.timer?.late) clearTimer();
    else if (t === 'hide') setMini(true);
    else if (t === 'show') setMini(false);
    else adjust(+t);
  };
  // Full screen, the timer keeps a finger's drag to itself: otherwise it reaches the
  // page behind it (kept a hair taller than the screen) and iOS rubber-bands the whole
  // screen, timer and all. Minimised, the page underneath scrolls as usual.
  el.addEventListener('touchmove', (ev) => {
    if (!el.classList.contains('mini') && ev.cancelable) ev.preventDefault();
  }, { passive: false });
  el.dataset.built = '1';
}

export function tick() {
  const el = box();
  if (!el) return;
  const t = state.timer;
  if (!t) {
    el.hidden = true;
    el.classList.remove('mini', 'over', 'late');
    return;
  }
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
  if (t.late && Date.now() - t.late > LATE_SHOW) { clearTimer(); return; }
  if (!el.dataset.built) build(el);
  el.classList.toggle('late', !!t.late);
  const pill = el.querySelector('.t-mini');
  pill.setAttribute('aria-label', t.late ? 'Dismiss' : 'Show timer');
  if (t.late) {
    el.hidden = false;
    el.classList.add('mini', 'over');
    keepAwake(false);
    el.querySelector('.t-mini-label').textContent = 'Rest ended';
    el.querySelector('.t-mini-time').textContent = `${clock(-left)} ago`;
    return;
  }
  if (drawn !== t.id) drawPanel(el, t);
  el.hidden = false;
  keepAwake(true);
  const over = left <= 0;
  const time = over ? 'Go!' : clock(Math.ceil(left));
  el.classList.toggle('over', over);
  el.classList.toggle('mini', !!t.mini);
  el.querySelector('.t-label').textContent = over ? 'Rest done' : t.label;
  el.querySelector('.t-time').textContent = time;
  el.querySelector('.t-mini-label').textContent = over ? 'Done' : t.label.split(' · ')[0];
  el.querySelector('.t-mini-time').textContent = time;
  const remaining = over ? 1 : Math.max(0, Math.min(1, left / t.total)); // full ring flashes on "Go!"
  el.querySelector('.t-prog').style.strokeDashoffset = (CIRC * (1 - remaining)).toFixed(1);
  if (over && !t.rang) {
    t.rang = true;
    t.missed = document.hidden;
    save();
    beep();
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  }
}
