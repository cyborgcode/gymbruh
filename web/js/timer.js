// Rest timer popup. Tap an exercise's ⏱ button: the overlay opens, counts
// down, beeps, and closes by itself. "Hide" shrinks it to a small pill (tap
// the pill to bring it back) so a long timer never blocks the workout. It
// stores an end timestamp, so it keeps counting if iOS backgrounds or closes
// the app, and keeps the screen awake while it runs. Under the dial it shows
// the set's weight (from workout.js), so logging needs no other screen.
import { state, save } from './store.js';
import { clock, beep, ICON } from './util.js';
import { dialHTML, setHands, setTime, digits } from './dial.js';

const LATE_MAX = 30 * 60;  // seconds: a rest that ended longer ago than this isn't worth telling
const LATE_SHOW = 15000;   // how long the "Rest ended" pill stays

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

// What's under the dial: draw(ids) returns markup for the exercises just done, and
// act(button) handles a tap on one of its [data-p] buttons.
let panel = null, drawn = null;
export const timerPanel = (p) => { panel = p; };
function drawPanel(el, t) {
  drawn = t.id;
  el.querySelector('.t-log').innerHTML = (panel && t.ex && panel.draw(t.ex)) || '';
}

// ex: the exercises (by position) whose set you just did.
export function startTimer(sec, label = 'Rest', ex = null) {
  // Close the keyboard first, otherwise it can cover the timer buttons.
  if (document.activeElement && document.activeElement.matches('input, select')) document.activeElement.blur();
  state.timer = { end: Date.now() + sec * 1000, label, rang: false, mini: false, ex, id: Date.now() };
  save();
  tick();
}

export function clearTimer() {
  state.timer = null;
  save();
  keepAwake(false);
  tick();
}

// −15 / +15: the hands glide to their new place instead of jumping. How far they
// still are from it, in ms.
const GLIDE = 400;
let glide = null;
function gliding() {
  const p = glide ? (performance.now() - glide.at) / GLIDE : 1;
  if (p < 1) return glide.by * (1 - p) ** 3;
  glide = null;
  return 0;
}

function adjust(delta) {
  const t = state.timer;
  if (!t || t.rang) return;
  const was = t.end + gliding();
  t.end = Math.max(Date.now(), t.end + delta * 1000);
  glide = { by: was - t.end, at: performance.now() };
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
    <div class="t-card" data-theme="dark" role="timer">
      <div class="t-top"><span class="t-label"></span><button data-t="hide" class="t-hide">Hide</button></div>
      <div class="t-face">${dialHTML()}</div>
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

// Full screen, the hands and the hundredths move with every frame; tick() does the rest
// twice a second.
let frame = 0;
function sweep() {
  frame = 0;
  const t = state.timer, el = box();
  if (!t || t.mini || t.late || t.rang) return;
  const left = (t.end - Date.now()) / 1000;
  if (left <= 0) { tick(); return; } // rings on time, not at the next half second
  setHands(el, Math.max(0, left + gliding() / 1000));
  setTime(el, digits(left));
  frame = requestAnimationFrame(sweep);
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
  el.classList.toggle('over', over);
  el.classList.toggle('mini', !!t.mini);
  el.querySelector('.t-label').textContent = over ? 'Rest done' : t.label;
  el.querySelector('.t-mini-label').textContent = over ? 'Done' : t.label.split(' · ')[0];
  el.querySelector('.t-mini-time').textContent = over ? 'Go!' : clock(Math.ceil(left));
  if (over) {
    setHands(el, 0);
    setTime(el, 'Go!');
  } else if (!t.mini && !frame) sweep();
  if (over && !t.rang) {
    t.rang = true;
    t.missed = document.hidden;
    save();
    beep();
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  }
}
