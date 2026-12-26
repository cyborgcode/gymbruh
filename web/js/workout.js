// Today, the live workout, the Plan tab and session previews.
import { state, save, plan, info, nextSession, monthOf, lastSet, bestE1rm, isEasy, workouts } from './store.js';
import {
  esc, ICON, clock, dur, kg, num, firstInt, isHold, fmt1, sheet, toast, unlockAudio,
  dateStr, sameDay, daysBetween, scroller,
} from './util.js';
import { startTimer, clearTimer, setMini, tapHidden, timerPanel } from './timer.js';
import { todaysWeights, topReps, stepBy, weightText, loggedText, noWeight } from './weights.js';
import { weekStrip, openWorkout } from './stats.js';
import { openSettings, sampleBanner, backupDue, exportData } from './settings.js';
import { liveSession, swapOptions } from './swap.js';
import { connected } from './sync.js';

const KIND = { deload: 'Deload', test: 'Test week', final: 'Final assessment', flex: 'Flex week' };
const rerender = () => window.dispatchEvent(new Event('rerender'));
const kindBadge = (k) => (KIND[k] ? `<span class="badge ${k}">${KIND[k]}</span>` : '');
const tagCls = (x) => (x.slot === 'M' ? 'm' : x.slot === 'X' ? 'x' : '');
const restLabel = (sec) => (sec < 60 ? `${sec}s` : clock(sec));
const WARMUP = '5 min easy bike or rower, a few mobility drills, then ramp-up sets before each main lift.';
const DRILLS = ['Band pull-aparts ×15', 'Scapular push-ups ×10', 'Cat-cow ×8', 'Bird dog ×8/side', 'Leg swings ×10/side',
  'Upper-back extensions on a foam roller ×10', 'Wall slides ×10'];

// ------------------------------------------------------------------ Today
export function renderToday(root) {
  if (state.active && plan.byId[state.active.sid]) return renderWorkout(root);
  const now = new Date();
  const next = nextSession();
  const todays = state.workouts.filter((w) => sameDay(w.start, now));
  const last = workouts().at(-1);

  root.innerHTML = `
    <header class="top">
      <div class="grow"><div class="eyebrow">${dateStr(now)}</div><h1>Today</h1></div>
      <button class="icon-btn" data-act="settings" aria-label="Settings">${ICON.sliders}</button>
    </header>
    ${sampleBanner()}
    ${installBanner()}
    ${weekStrip()}
    ${introCard()}
    ${todays.map(doneCard).join('')}
    ${next ? hero(next, todays.length > 0, last) + previewList(next) : planDoneCard()}`;

  root.onclick = (ev) => {
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'settings') openSettings();
    if (act === 'intro-ok') { state.seenIntro = true; save(); rerender(); }
    if (act === 'terms') openTerms();
    if (act === 'start') startSession(next.id);
    if (act === 'skip') skipSession(next.id);
    if (act === 'hide-install') { state.hideInstall = true; save(); rerender(); }
    if (act === 'open-workout') openWorkout(b.dataset.wid);
  };
}

function hero(s, doneToday, last) {
  const m = monthOf(s);
  let hint = '';
  if (doneToday) hint = 'You already trained today. The next session is best tomorrow or later.';
  else if (last && daysBetween(last.start, new Date()) === 1) hint = 'You trained yesterday. A rest day between sessions is ideal, but go for it if you feel fresh.';
  return `
    <section class="card hero">
      <div class="hero-top"><span class="pill">Month ${s.month} · ${esc(m.title)}</span>${kindBadge(s.kind)}</div>
      <div class="hero-title">${doneToday ? '<span class="muted">Next up · </span>' : ''}${esc(s.title)}</div>
      <div class="hero-sub">${esc(s.dayName)}</div>
      <div class="chips"><span>≈ ${dur(s.est * 60)}</span><span>${s.ex.length} exercises</span><span>10 min warm-up</span></div>
      ${hint ? `<p class="hint">${hint}</p>` : ''}
      ${doneToday
        ? `<button class="btn big" data-act="start">${ICON.play}<span>Start anyway</span></button>`
        : `<button class="btn primary big" data-act="start">${ICON.play}<span>Start workout</span></button>`}
      <button class="link center" data-act="skip">Skip this session</button>
    </section>`;
}

function introCard() {
  if (state.seenIntro || state.workouts.length) return '';
  return `
    <section class="card intro">
      <div class="card-title">How it works</div>
      <ol>
        <li><b>Start</b> today's workout. Warm up for about 10 minutes, then work down the list.</li>
        <li>Tap <b>${ICON.timer}</b> after each set: it starts your rest and ticks the set off. Today's weight is filled in for you; if you used another, fix it there with − / +.</li>
        <li>Tap <b>Finish</b>. Everything is marked done and your stats update.</li>
      </ol>
      <div class="row"><button class="btn sm primary" data-act="intro-ok">Got it</button><button class="btn sm" data-act="terms">What do RIR &amp; % mean?</button></div>
    </section>`;
}

// Plain-language guide to the training terms used across the plan.
export function openTerms() {
  sheet(`
    <h3>Training terms</h3>
    <dl class="terms">
      <dt>RIR</dt><dd>Reps in reserve: how many more clean reps you could still do. <b>RIR 2</b> means stop with 2 left in the tank.</dd>
      <dt>RPE</dt><dd>Effort from 1 to 10. <b>RPE 8</b> is about 2 reps left (RPE = 10 − RIR).</dd>
      <dt>%</dt><dd>Share of your one-rep max. <b>≈ 65%</b> is only a guide: pick a weight that matches the RIR.</dd>
      <dt>e1RM</dt><dd>Your estimated one-rep max, worked out from the weights you log. It powers the suggested weights.</dd>
      <dt>Superset</dt><dd>Do one set of each exercise back to back, then rest.</dd>
      <dt>Top set · Back-off</dt><dd>One heavy set, then lighter sets for volume.</dd>
      <dt>Deload</dt><dd>A planned easy week so you recover and come back stronger.</dd>
      <dt>Ramp-up sets</dt><dd>Lighter sets before your working sets, for example 50% ×8 → 70% ×5 → 85% ×3 of today's weight.</dd>
    </dl>`);
}

function previewList(s) {
  return `
    <section class="card">
      <div class="card-title row-between"><span>What's in it for me</span><button class="link sm" data-act="terms">Terms</button></div>
      ${s.note ? `<p class="note">${esc(s.note)}</p>` : ''}
      <ol class="preview">
        <li><span class="tag c">W</span><div><b>Warm-up · 10 min</b><small>${WARMUP}</small></div></li>
        ${s.ex.map((x) => `<li><span class="tag ${tagCls(x)}">${x.label}</span><div><b>${esc(info(x).name)}${x.spec ? ' <span class="star">★</span>' : ''}</b><small>${esc(x.rx)} · rest ${restLabel(x.rest)}</small></div></li>`).join('')}
      </ol>
    </section>`;
}

function doneCard(w) {
  return `
    <button class="card done-card" data-act="open-workout" data-wid="${w.id}">
      <div class="done-icon">${ICON.check}</div>
      <div class="grow"><b>Done today · ${esc(w.title)}</b><small>${dur(w.dur)} · ${w.ex.length} exercises${w.vol ? ` · ${kg(w.vol)} kg` : ''}</small></div>
      ${ICON.chevR}
    </button>`;
}

function planDoneCard() {
  return `<section class="card hero"><div class="hero-title">Plan complete</div>
    <p class="hint">All 52 weeks are done. Check your stats, then start Year 2 from Month 4 with new numbers (Settings → Start at week 14).</p></section>`;
}

function installBanner() {
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (standalone || state.hideInstall || !/iPhone|iPad|iPod/.test(navigator.userAgent)) return '';
  return `<section class="card install">
      <div>${ICON.share}</div>
      <p>Install the app: tap <b>Share</b>, then <b>Add to Home Screen</b>.</p>
      <button class="icon-btn sm" data-act="hide-install" aria-label="Dismiss">${ICON.x}</button>
    </section>`;
}

export function startSession(id) {
  const s = plan.byId[id];
  if (!s) return;
  if (state.active && state.active.sid !== id) {
    if (!confirm('Another workout is in progress. Replace it?')) return;
    state.active = null;
  }
  if (!state.active) {
    state.active = {
      sid: id, start: Date.now(), log: s.ex.map((x) => x.sets.map(() => ({ w: '' }))), done: {},
      names: s.ex.map((x) => info(x).name),
    };
    save();
  }
  unlockAudio();
  if (location.hash !== '#/today') location.hash = '#/today';
  else rerender();
  scroller().scrollTop = 0;
}

function skipSession(id) {
  const s = plan.byId[id];
  state.status[id] = 'skipped';
  save();
  rerender();
  toast(`Skipped ${s.title}`, { undo: () => { delete state.status[id]; save(); rerender(); } });
}

// ------------------------------------------------------------------ Live workout
// Compact list: tap an exercise to open it and (optionally) log weights,
// tap ⏱ for a rest timer, and Finish marks the whole session done.
function renderWorkout(root) {
  const a = state.active;
  const changed = matchPlan(a, plan.byId[a.sid]);
  const s = liveSession();
  const m = monthOf(s);
  a.log = s.ex.map((x, i) => x.sets.map((_, k) => (a.log && a.log[i] && a.log[i][k]) || { w: '' }));
  a.done = a.done || {};
  a.top = a.top || {};
  if (changed || !a.filled) { fillWeights(a, s); save(); }
  const hoursOpen = (Date.now() - a.start) / 3.6e6;
  // Keep the card you had open (e.g. after a look at your stats).
  const openKey = openMemo && openMemo.id === a.start ? openMemo.key : null;

  let rows = '';
  s.ex.forEach((x, i) => {
    const members = x.group ? s.ex.filter((y) => y.group === x.group) : null;
    if (members && members[0] === x) rows += supersetHead(s, members);
    rows += exRow(x, i, openKey === String(i));
    if (members && members.at(-1) === x) rows += '</div>';
  });
  const showTip = state.workouts.length < 2 && !state.hideTip;

  root.innerHTML = `
    <header class="top sticky wk-head" aria-live="off">
      <button class="wk-rest" data-act="timer"></button>
      <div class="grow"><div class="eyebrow"><span class="wk-when">${esc(s.title)} · Month ${s.month}</span><span class="wk-rl"></span></div><h1 class="h2 clamp2">${esc(s.dayName)}</h1></div>
      <div class="wk-side">
        <div class="elapsed" id="elapsed">${clock((Date.now() - a.start) / 1000)}</div>
        <div class="wk-rt"></div>
        <small class="wk-count"></small>
        <button class="btn sm primary wk-finish" data-act="finish">${ICON.check}<span>Finish</span></button>
      </div>
      <div class="wk-bar" aria-hidden="true"><i></i><b></b></div>
    </header>
    ${hoursOpen >= 5 ? `<div class="stale"><p>This workout was started ${Math.floor(hoursOpen)} hours ago. Finished it?</p>
      <div class="row"><button class="btn sm primary" data-act="finish">Finish it</button><button class="btn sm" data-act="discard">Discard</button></div></div>` : ''}
    ${s.note ? `<p class="note">${kindBadge(s.kind)} ${esc(s.note)}</p>` : ''}
    ${s.technique && !s.technique.startsWith('None') ? `<details class="note"><summary>This month: ${esc(m.title)}</summary>${esc(s.technique)}</details>` : ''}
    <details class="note warm"><summary>Warm-up · 10 min</summary>
      <ol class="wu">
        <li>5 min easy bike or rower</li>
        <li>Mobility, one round:<ul>${DRILLS.map((d) => `<li>${d}</li>`).join('')}</ul>
          <small>Bird dog: on hands and knees, reach one arm and the opposite leg out long, hold 2 s. Your back doesn't move.</small>
          <small>Foam roller: across your shoulder blades, hands behind your head, hips on the floor. Lean back over it, breathe out, come up.</small></li>
        <li>Ramp-up sets before each main lift. <button class="link sm" data-act="terms">What are they?</button></li>
      </ol></details>
    ${showTip ? `<div class="tip"><p>Tap ${ICON.timer} after each set: it starts your rest and ticks the set off. The weight is filled in for you: fix it on the timer if you used another.
      <button class="link sm" data-act="terms">What do RIR &amp; % mean?</button></p>
      <button class="icon-btn sm" data-act="hide-tip" aria-label="Hide tip">${ICON.x}</button></div>` : ''}
    ${rows}
    <button class="btn primary big" data-act="finish">${ICON.check}<span>Finish workout</span></button>
    <button class="btn ghost" data-act="discard">Discard workout</button>`;
  paint(root, s);

  root.onclick = (ev) => {
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    const row = b.closest('.xrow');
    if (act === 'timer') { tapHidden(); return; }
    if (act === 'rest') {
      unlockAudio();
      const idx = b.dataset.keys.split(',').map(Number);
      const last = progress(s).next;
      const label = tickOff(root, s, idx);
      // That was the workout's last set: there's no rest to time, so go straight to Finish.
      if (last && !progress(s).next) { clearTimer(); finishSheet(root, s); }
      else startTimer(+b.dataset.sec, label, idx);
    } else if (act === 'sets') setDone(root, s, row, b.dataset.d);
    else if (act === 'hide-tip') { state.hideTip = true; save(); b.closest('.tip').remove(); }
    else if (act === 'toggle') toggleRow(root, row);
    else if (act === 'collapse') collapseRow(row);
    else if (act === 'step') stepWeight(s, +row.dataset.ex, b.dataset.k, +b.dataset.d);
    else if (act === 'use') writeWeight(s, +row.dataset.ex, 'all', fmtW(+b.dataset.w));
    else if (act === 'swap') swapSheet(root, s, +row.dataset.ex);
    else if (act === 'per' || act === 'same') switchMode(s, row, act === 'per');
    else if (act === 'finish') finishSheet(root, s);
    else if (act === 'terms') openTerms();
    else if (act === 'discard') {
      const kept = state.active;
      state.active = null;
      clearTimer();
      save();
      rerender();
      toast('Workout discarded', { undo: () => { state.active = kept; save(); rerender(); } });
    }
  };

  root.oninput = (ev) => {
    const inp = ev.target.closest('.in');
    if (!inp) return;
    // Digits and one decimal separator only, up to 999 kg.
    let v = inp.value.replace(/[^\d.,]/g, '').replace(/([.,]\d*)[.,]/g, '$1').slice(0, 5);
    if (num(v) > 999) v = '999';
    if (v !== inp.value) inp.value = v;
    writeWeight(s, +inp.closest('.xrow').dataset.ex, inp.dataset.k, v, inp);
  };

  // Keyboard "next"/"done": jump to the next set's box, or close the keyboard.
  root.onkeydown = (ev) => {
    const inp = ev.target.closest('.in');
    if (!inp || ev.key !== 'Enter') return;
    ev.preventDefault();
    const next = inp.dataset.k === 'all' ? null : inp.closest('.xbody').querySelector(`.in[data-k="${+inp.dataset.k + 1}"]`);
    if (next) next.focus();
    else inp.blur();
  };
}

// An app update can change a session while a workout is in progress. Weights
// and ticks are stored by position, so re-pair them with their exercise by
// name. (Workouts started before names were stored: keep them only if the
// shape still fits.) Returns true when something changed.
function matchPlan(a, s) {
  const names = s.ex.map((x) => info(x).name);
  if (a.names && a.names.join('|') === names.join('|')) return false;
  if (!a.names) {
    const fits = Array.isArray(a.log) && a.log.length === s.ex.length && s.ex.every((x, i) => a.log[i]?.length === x.sets.length);
    if (!fits) { a.log = null; a.done = {}; a.per = {}; a.top = {}; a.swap = {}; }
  } else {
    const from = names.map((n) => a.names.indexOf(n));
    const old = { log: a.log || [], done: a.done || {}, per: a.per || {}, top: a.top || {}, swap: a.swap || {} };
    a.log = from.map((j) => (j >= 0 ? old.log[j] : null));
    a.done = {};
    a.per = {};
    a.top = {};
    a.swap = {};
    from.forEach((j, i) => {
      if (j < 0) return;
      if (old.done[j] != null) a.done[i] = old.done[j];
      if (old.per[j] != null) a.per[i] = old.per[j];
      if (old.top[j]) a.top[i] = true;
      if (old.swap[j]) a.swap[i] = old.swap[j];
    });
  }
  a.names = names;
  return true;
}

// Fill the empty boxes with today's weights, once: what you clear stays clear.
function fillWeights(a, s, only = null) {
  s.ex.forEach((x, i) => (only == null || only === i) && todaysWeights(x, s).forEach((w, k) => {
    if (w != null && a.log[i][k].w === '') Object.assign(a.log[i][k], { w: fmtW(w), auto: true });
  }));
  a.filled = true;
}

// ---- exercise cards: what it trains, glanceable chips, a round timer.
// Tapping ⏱ after a set starts the rest and ticks the set off (the dots).
// Only the card that's up next gets a filled timer, so the eye goes there.
const dots = (n) => `<span class="tdots">${'<i></i>'.repeat(n)}</span>`;
const stateTags = '<span class="xnext">Up next</span><span class="xdone">✓ Done</span>';

function timerButton(sec, keys, n) {
  return `<button class="tround" data-act="rest" data-sec="${sec}" data-keys="${keys}" aria-label="Start ${restLabel(sec)} timer">
    <span class="tround-ic">${ICON.timer}</span><small>${restLabel(sec)}</small>${dots(n)}</button>`;
}

function chips(rx, meta) {
  const [main, ...rest] = rx.split(' · ');
  return `<b class="xc main">${esc(main.replace(/×/g, ' × '))}</b><span class="xmeta">${meta}</span>${rest.map((c) => `<span class="xc">${esc(c)}</span>`).join('')}`;
}

function supersetHead(s, members) {
  const rounds = Math.max(...members.map((y) => y.sets.length));
  const idx = members.map((y) => s.ex.indexOf(y));
  return `
    <div class="ssgroup" data-members="${idx.join(',')}">
      <div class="ss-head">
        <div class="grow"><div class="ss-title">Superset · ${rounds} rounds ${stateTags}</div><small>One set of each, then rest</small></div>
        ${timerButton(members[0].rest, idx.join(','), rounds)}
      </div>`;
}

// "Sets done" inside an opened card, to fix a mis-tap. Finish still marks
// everything done, so this is only for your own overview.
function setsCtl(n) {
  if (n === 1) return '<div class="sets-done"><span>Done?</span><button class="chip sd-toggle" data-act="sets" data-d="t"></button></div>';
  return `<div class="sets-done"><span>Sets done</span><div class="sd-ctl">
    <button class="stp" data-act="sets" data-d="-1" aria-label="One set fewer">−</button><b class="sd-val"></b>
    <button class="stp" data-act="sets" data-d="1" aria-label="One more set">+</button></div></div>`;
}

// ---- progress: every exercise, counted by its sets
function progress(s) {
  const a = state.active;
  const list = s.ex.map((x, i) => ({ key: String(i), n: x.sets.length }));
  list.forEach((b) => { b.d = Math.min(b.n, a.done[b.key] || 0); });
  const next = list.find((b) => b.d < b.n) || null;
  return {
    list, next,
    full: list.filter((b) => b.d >= b.n).length,
    frac: list.reduce((t, b) => t + b.d / b.n, 0) / list.length,
  };
}

const fillDots = (el, d) => el && el.querySelectorAll('i').forEach((dot, k) => dot.classList.toggle('on', k < d));

// Update ticks, "Up next", the header count and bar in place (no re-render,
// so an open card or a weight you're typing is never disturbed).
function paint(root, s) {
  const p = progress(s);
  root.querySelectorAll('.next').forEach((el) => el.classList.remove('next'));
  for (const b of p.list) {
    const row = root.querySelector(`.xrow[data-ex="${b.key}"]`);
    if (!row) continue;
    row.classList.toggle('done', b.d >= b.n);
    fillDots(row.querySelector(':scope > .xhead .tdots'), b.d);
    const val = row.querySelector('.sd-val');
    if (val) {
      val.textContent = `${b.d} of ${b.n}`;
      row.querySelector('[data-act="sets"][data-d="-1"]').disabled = b.d <= 0;
      row.querySelector('[data-act="sets"][data-d="1"]').disabled = b.d >= b.n;
    }
    const tog = row.querySelector('.sd-toggle');
    if (tog) {
      tog.classList.toggle('on', b.d >= 1);
      tog.textContent = b.d >= 1 ? '✓ Done' : 'Mark as done';
    }
  }
  root.querySelectorAll('.ssgroup').forEach((g) => {
    const members = g.dataset.members.split(',').map((k) => p.list.find((b) => b.key === k));
    g.classList.toggle('done', members.every((b) => b.d >= b.n));
    fillDots(g.querySelector('.ss-head .tdots'), Math.max(...members.map((b) => b.d)));
  });
  if (p.next) {
    const row = root.querySelector(`.xrow[data-ex="${p.next.key}"]`);
    (row.closest('.ssgroup') || row).classList.add('next');
  }
  const head = root.querySelector('.wk-head');
  head.classList.toggle('all', !p.next);
  head.querySelector('.wk-count').textContent = `${p.full} of ${p.list.length} done`;
  head.querySelector('.wk-bar i').style.width = `${(p.frac * 100).toFixed(1)}%`;
  return p;
}

// ⏱ on an exercise (or a superset: all its members) = one more set done.
// Returns the timer label, e.g. "Rest · set 2/3 · Bench Press".
function tickOff(root, s, idx) {
  const a = state.active;
  const before = progress(s).next?.key;
  idx.forEach((i) => { a.done[i] = Math.min(s.ex[i].sets.length, (a.done[i] || 0) + 1); });
  save();
  const p = paint(root, s);
  // Finished the one you were on: bring the next card into view (behind the timer).
  if (p.next && p.next.key !== before) glideTo(root, p.next.key);
  if (idx.length > 1) {
    const rounds = Math.max(...idx.map((i) => s.ex[i].sets.length));
    return `Rest · round ${Math.max(...idx.map((i) => a.done[i]))}/${rounds} · Superset ${idx.map((i) => s.ex[i].label).join(' + ')}`;
  }
  const i = idx[0];
  return `Rest · set ${a.done[i]}/${s.ex[i].sets.length} · ${info(s.ex[i]).name}`;
}

function setDone(root, s, row, d) {
  const a = state.active, key = row.dataset.ex;
  const n = s.ex[+key].sets.length;
  const cur = Math.min(n, a.done[key] || 0);
  a.done[key] = d === 't' ? (cur ? 0 : 1) : Math.max(0, Math.min(n, cur + +d));
  save();
  paint(root, s);
}

// Scroll a card just under the header, unless it's already fully in view or
// you're busy with an open card.
function glideTo(root, key) {
  if (root.querySelector('.xrow.open') || document.activeElement?.matches('input')) return;
  const row = root.querySelector(`.xrow[data-ex="${key}"]`);
  if (!row) return;
  const el = row.closest('.ssgroup') || row;
  const top = root.querySelector('.wk-head').getBoundingClientRect().bottom;
  const s = scroller();
  const bottom = s.getBoundingClientRect().bottom - (document.getElementById('tabbar')?.offsetHeight || 0);
  const r = el.getBoundingClientRect();
  if (r.top >= top + 4 && r.bottom <= bottom - 4) return;
  s.scrollTo({ top: Math.max(0, s.scrollTop + r.top - top - 10), behavior: 'smooth' });
}

const fmtW = (v) => fmt1(Math.round(v * 10) / 10);

const target = (t) => `${t.pct ?? ''}/${t.reps}`; // what a set asks for

// Per-set mode: on when the sets have different targets (top set + back-offs)
// or different weights were logged; otherwise one weight covers all sets.
function perMode(x, i) {
  const a = state.active;
  if (a.per && a.per[i] != null) return a.per[i];
  const typed = new Set(a.log[i].map((e) => e.w).filter((w) => w !== ''));
  return new Set(x.sets.map(target)).size > 1 || typed.size > 1;
}

function stepper(k, value, ph, small, label) {
  return `
    <div class="stepper ${small ? 'sm' : ''}">
      <button class="stp" data-act="step" data-k="${k}" data-d="-1" aria-label="Less weight">−</button>
      <label class="kgbox"><input class="in" data-k="${k}" inputmode="decimal" autocomplete="off" enterkeyhint="done"
        placeholder="${esc(ph || '–')}" value="${esc(value)}" aria-label="${esc(label)}">${small ? '' : '<span>kg</span>'}</label>
      <button class="stp" data-act="step" data-k="${k}" data-d="1" aria-label="More weight">+</button>
    </div>`;
}

// The boxes start filled with today's weights; what they show is what gets saved.
function weightLogger(x, i, inf, s) {
  const log = state.active.log[i];
  const today = todaysWeights(x, s);
  const last = lastSet(inf);
  const pctOf = x.sets.some((t) => t.pct) && inf.lift !== 'pullup' ? bestE1rm(inf.lift) : null;
  const n = x.sets.length;
  const added = inf.lift === 'pullup' ? ' · added weight' : '';
  if (perMode(x, i)) {
    const rows = x.sets.map((t, k) => {
      const ph = today[k] != null ? fmtW(today[k]) : '';
      return `
        <div class="wrow">
          <span class="set-n">${k + 1}</span>
          <span class="set-t"><b>${esc(t.reps)}${t.pct ? ` · ${Math.round(t.pct * 1000) / 10}%` : ''}</b><small>${esc(t.eff)}</small></span>
          ${stepper(k, log[k].w, ph, true, `Set ${k + 1} weight in kg`)}
        </div>`;
    }).join('');
    return `
      <div class="wlog">
        <div class="wl-head"><span>Weight per set <small>kg${added}</small></span>${n > 1 ? '<button class="link sm" data-act="same">Same for all</button>' : ''}</div>
        ${rows}
        ${pctOf ? `<p class="ex-hint">Filled in from your e1RM of ${Math.round(pctOf)} kg.</p>` : ''}
      </div>`;
  }
  const sugg = today.find((v) => v != null) ?? null;
  const ph = sugg != null ? fmtW(sugg) : '';
  // Only when there's a choice to make.
  const chips = [];
  if (last && last.w !== sugg) {
    chips.push(`<button class="chip" data-act="use" data-w="${last.w}">Last ${weightText(inf, last.w)}</button>`);
    if (sugg != null) chips.push(`<button class="chip" data-act="use" data-w="${sugg}">Today ${weightText(inf, sugg)}</button>`);
  }
  return `
    <div class="wlog">
      <div class="wl-head"><span>Weight <small>${n > 1 ? `same for all ${n} sets` : 'kg'}${added}</small></span></div>
      ${stepper('all', log[0].w, ph, false, 'Weight in kg for all sets')}
      ${chips.length ? `<div class="chips-row">${chips.join('')}</div>` : ''}
      ${n > 1 ? '<button class="link sm" data-act="per">Different weight per set</button>' : ''}
    </div>`;
}

function exRow(x, i, open = false) {
  const inf = info(x);
  const log = state.active.log[i];
  const primary = Object.entries(inf.muscles).find(([, f]) => f === 1)?.[0] || '';
  const eyebrow = x.was ? `Swapped · ${x.slot === 'X' ? 'Abs' : primary}` : x.slot === 'M' ? `Main lift · ${primary}` : x.slot === 'X' ? 'Abs' : primary;
  return `
    <div class="xrow ${open ? 'open' : ''}" data-ex="${i}">
      <div class="xhead" data-act="toggle">
        <div class="grow">
          <div class="xeyebrow"><span class="xtag ${tagCls(x)}">${x.label}</span>${esc(eyebrow)}${x.spec ? ' <span class="star">★ V-taper</span>' : ''}${x.group ? '' : ` ${stateTags}`}</div>
          <div class="xname">${esc(inf.name)}</div>
          <div class="xchips">${chips(x.rx, noWeight(x) ? '' : metaHtml(inf, log))}</div>
        </div>
        ${x.group ? `<span class="tround solo">${dots(x.sets.length)}</span>` : timerButton(x.rest, i, x.sets.length)}
      </div>
      <div class="xbody" ${open ? '' : 'hidden'}>
        ${noWeight(x) ? '<p class="bw-note">Bodyweight exercise, nothing to log.</p>' : weightLogger(x, i, inf, plan.byId[state.active.sid])}
        ${x.was ? `<p class="swap-note">Instead of ${esc(plan.exercises[x.was].name)}, today only.</p>` : ''}
        <p class="cue">${esc(inf.cue)} <button class="link sm" data-act="terms">What do RIR &amp; % mean?</button></p>
        ${setsCtl(x.sets.length)}
        <div class="x-end">${swapOptions(plan.byId[state.active.sid], i).length ? '<button class="btn sm" data-act="swap">Swap for today</button>' : ''}<button class="btn sm" data-act="collapse">Close</button></div>
      </div>
    </div>`;
}

// Today's weight, and what it was last time if that's less.
function metaHtml(inf, log) {
  const now = loggedText(inf, log);
  const last = lastSet(inf);
  const top = Math.max(...log.map((e) => num(e.w) ?? -1));
  if (!now) return last ? `<span>Last ${weightText(inf, last.w)}</span>` : '';
  return `<span class="today-w">${now}</span>${last && top > last.w ? `<span>↑ from ${weightText(inf, last.w)}</span>` : ''}`;
}

// Save a weight. 'all' sets every set; a single set also carries down to the sets
// below it with the same target and weight, unless you've set those yourself.
function writeWeight(s, i, k, v, src) {
  const log = state.active.log[i], sets = s.ex[i].sets;
  if (k === 'all') log.forEach((e) => { e.w = v; e.auto = false; });
  else {
    const was = log[+k].w;
    Object.assign(log[+k], { w: v, auto: false });
    for (let j = +k + 1; j < log.length; j++) {
      if (target(sets[j]) !== target(sets[+k]) || !(log[j].w === '' || (log[j].auto && log[j].w === was))) break;
      Object.assign(log[j], { w: v, auto: true });
    }
  }
  save();
  const row = document.querySelector(`#view .xrow[data-ex="${i}"]`); // not there while you're on another tab
  if (!row) return;
  row.querySelectorAll('.in').forEach((el) => {
    if (el !== src) el.value = el.dataset.k === 'all' ? log[0].w : log[+el.dataset.k].w;
  });
  row.querySelector('.xmeta').innerHTML = metaHtml(info(s.ex[i]), log);
}

// − / +: the first tap on an empty box takes the suggestion, if there is one.
function stepWeight(s, i, k, dir) {
  const inf = info(s.ex[i]);
  const cur = num(state.active.log[i][k === 'all' ? 0 : +k].w);
  const v = cur != null ? stepBy(inf, cur, dir) : todaysWeights(s.ex[i], s)[k === 'all' ? 0 : +k] ?? stepBy(inf, 0, dir);
  writeWeight(s, i, k, fmtW(v));
}

// ---- logging on the rest timer: the phone is in your hand and that screen is open
// anyway. − / + if you used another weight; after an exercise's last set, one tap if
// every set got to the top of the range (heavier next time), and what's next.

function topChip(x, i, s, act) {
  const reps = topReps(x, s);
  if (reps == null) return '';
  const a = state.active, inf = info(x), on = !!a.top[i];
  const w = Math.max(...a.log[i].map((e) => num(e.w) ?? -1));
  if (w < 0) return ''; // no weight, nothing to raise
  if (act === 'data-act') return `<button class="chip topchip" data-act="top" data-ex="${i}" aria-pressed="${on}">${on ? '✓ ' : ''}All ${reps}</button>`;
  return `<button class="chip topchip" data-p="top" data-ex="${i}" aria-pressed="${on}">${on
    ? `✓ Next time ${weightText(inf, stepBy(inf, w, 1))}` : `Got ${reps} on every set`}</button>`;
}

timerPanel({
  draw(ids) {
    const s = liveSession(), a = state.active;
    if (!s || !a.filled) return '';
    const rows = ids.filter((i) => s.ex[i] && !noWeight(s.ex[i])).map((i) => {
      const x = s.ex[i], inf = info(x), n = x.sets.length, d = Math.min(n, a.done[i] || 0);
      const k = perMode(x, i) ? Math.max(0, d - 1) : 'all';
      const w = num(a.log[i][k === 'all' ? 0 : k].w);
      const name = ids.length > 1 ? `<div class="tl-name">${esc(inf.name)}</div>` : '';
      const data = `data-ex="${i}" data-k="${k}"`;
      return `<div class="tl-row">${name}${w == null
        ? `<button class="btn tl-add" data-p="open" ${data}>${inf.lift === 'pullup' ? 'Add weight' : 'Set weight'}</button>`
        : `<div class="tl-step">
            <button class="stp" data-p="step" ${data} data-d="-1" aria-label="Less weight">−</button>
            <button class="tl-w" data-p="open" ${data} aria-label="Type the weight">${weightText(inf, w)}</button>
            <button class="stp" data-p="step" ${data} data-d="1" aria-label="More weight">+</button>
          </div>`}${d >= n ? topChip(x, i, s) : ''}</div>`;
    });
    const p = progress(s);
    let next = '';
    if (p.next && ids.every((i) => (a.done[i] || 0) >= s.ex[i].sets.length)) {
      const x = s.ex[+p.next.key], w = loggedText(info(x), a.log[+p.next.key]);
      next = `<div class="tl-next">Next: <b>${esc(info(x).name)}</b>${w ? ` · ${w}` : ''}</div>`;
    }
    return rows.join('') + next;
  },
  act(b) {
    const s = liveSession(), i = +b.dataset.ex;
    if (!s) return;
    if (b.dataset.p === 'step') stepWeight(s, i, b.dataset.k, +b.dataset.d);
    else if (b.dataset.p === 'top') { state.active.top[i] = !state.active.top[i]; save(); }
    else if (b.dataset.p === 'open') { setMini(true); openCard(i); }
  },
});

// Show an exercise's card, opened, to type its weight.
function openCard(i) {
  if (location.hash !== '#/today') { openMemo = { id: state.active.start, key: String(i) }; location.hash = '#/today'; return; }
  const root = document.getElementById('view');
  const row = root.querySelector(`.xrow[data-ex="${i}"]`);
  if (!row) return;
  if (!row.classList.contains('open')) toggleRow(root, row);
  row.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function switchMode(s, row, per) {
  const i = +row.dataset.ex, log = state.active.log[i];
  state.active.per = { ...(state.active.per || {}), [i]: per };
  if (!per) {
    const first = log.find((e) => e.w !== '')?.w || '';
    log.forEach((e) => { e.w = first; e.auto = false; });
  }
  save();
  row.outerHTML = exRow(s.ex[i], i, true);
  paint(document.getElementById('view'), s);
}

let openMemo = null; // { id: workout start, key: card } — the card you have open

// ---- swap an exercise for today (see swap.js)
function swapSheet(root, s, i) {
  document.getElementById('toast')?.classList.remove('show'); // an Undo from the last swap would cover the list
  const planned = plan.byId[s.id].ex[i];
  const row = (id, back) => {
    const inf = plan.exercises[id], last = inf.bw ? null : lastSet(inf);
    const what = [Object.keys(inf.muscles).join(', '), last && `last ${weightText(inf, last.w)}`, inf.bw && 'bodyweight'].filter(Boolean).join(' · ');
    return `<button class="swap-row" data-pick="${id}"><span><b>${back ? 'Back to ' : ''}${esc(inf.name)}</b><small>${esc(what)}</small></span>${ICON.chevR}</button>`;
  };
  const sh = sheet(`
    <h3>Swap for today</h3>
    <p class="muted">Instead of ${esc(info(s.ex[i]).name)}, in this workout only. Your plan stays the same.</p>
    <div class="swaps">${s.ex[i].was ? row(planned.e, true) : ''}${swapOptions(s, i).map((id) => row(id)).join('')}</div>`);
  sh.el.onclick = (ev) => {
    const b = ev.target.closest('[data-pick]');
    if (!b) return;
    sh.close();
    swapTo(root, s, i, b.dataset.pick === planned.e ? null : plan.exercises[b.dataset.pick].name);
  };
}

// name: the exercise to do instead, or null for the plan's own. Its weights are filled
// in afresh; the sets you've already ticked stay ticked.
function swapTo(root, s, i, name) {
  const a = state.active;
  const before = JSON.stringify({ swap: a.swap || {}, log: a.log, per: a.per || {}, top: a.top });
  a.swap = { ...(a.swap || {}), [i]: name };
  if (!name) delete a.swap[i];
  if (a.per) delete a.per[i];
  delete a.top[i];
  s.ex[i] = liveSession().ex[i];
  a.log[i] = s.ex[i].sets.map(() => ({ w: '' }));
  fillWeights(a, s, i);
  save();
  if (openMemo && openMemo.key === String(i)) openMemo = null;
  root.querySelector(`.xrow[data-ex="${i}"]`).outerHTML = exRow(s.ex[i], i);
  paint(root, s);
  toast(name ? `${info(s.ex[i]).name} for today` : `Back to ${info(s.ex[i]).name}`, {
    undo: () => { if (state.active === a) { Object.assign(a, JSON.parse(before)); save(); rerender(); } },
  });
}

function toggleRow(root, row) {
  const wasOpen = row.classList.contains('open');
  root.querySelectorAll('.xrow.open').forEach(collapseRow);
  if (wasOpen) return;
  openMemo = { id: state.active.start, key: row.dataset.ex };
  row.classList.add('open');
  row.querySelector('.xbody').hidden = false;
  // No auto-focus: − / + and the chips need no keyboard. On iPhone a
  // surprise keyboard makes the pinned header and tab bar jump around.
  row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function collapseRow(row) {
  if (!row) return;
  if (openMemo && openMemo.key === row.dataset.ex) openMemo = null;
  row.classList.remove('open');
  row.querySelector('.xbody').hidden = true;
  if (row.contains(document.activeElement)) document.activeElement.blur();
}

export function updateElapsed() {
  const el = document.getElementById('elapsed');
  if (el && state.active) el.textContent = clock((Date.now() - state.active.start) / 1000);
}

// Every set counts as done; a set's weight is exactly what its box shows.
function summarize(s) {
  const a = state.active;
  let sets = 0, vol = 0, reps = 0, logged = 0;
  const ex = s.ex.map((x, i) => {
    const inf = info(x);
    const top = !!a.top?.[i]; // got to the top of the range on every set
    const done = x.sets.map((t, k) => {
      const w = num(a.log[i][k].w);
      const r = isHold(t.reps) ? null : (top && topReps(x, s)) || firstInt(t.reps) || null;
      sets += 1;
      if (r) reps += r;
      if (w != null) logged += 1;
      if (w && r) vol += w * r;
      return { w, r };
    });
    return { n: inf.name, lift: inf.lift || null, m: inf.muscles, sets: done, ...(top ? { top } : {}) };
  });
  const durSec = Math.min(Math.round((Date.now() - a.start) / 1000), 4 * 3600);
  return { ex, sets, vol: Math.round(vol), reps, logged, dur: durSec };
}

const statBox = (label, value) => `<div class="stat"><span>${label}</span><b>${value}</b></div>`;

// Finish: one look at the weights. They're already filled in, so usually it's one tap.
function finishSheet(root, s) {
  const a = state.active, p = progress(s);
  const list = s.ex.map((x, i) => ({ x, i, inf: info(x) })).filter((e) => !noWeight(e.x));
  const row = ({ x, i, inf }) => {
    const w = loggedText(inf, a.log[i]);
    return `<div class="rv-row"><span class="rv-name">${esc(inf.name)}</span>
      <button class="rv-w ${w ? '' : 'none'}" data-act="fix" data-ex="${i}" aria-label="Change the weight">${w || 'Add kg'}</button>
      ${topChip(x, i, s, 'data-act') || '<i></i>'}</div>`;
  };
  const eg = list.map(({ x, i, inf }) => (loggedText(inf, a.log[i]) ? topReps(x, s) : null)).find((r) => r != null);
  const sh = sheet(`
    <h3>Finish workout?</h3>
    <p class="muted">${p.next ? `${p.full} of ${p.list.length} ticked off. Finishing marks all ${s.ex.length} exercises as done.` : 'Everything is ticked off. Nice work.'}
      ${eg ? `Got ${eg} reps on every set? Tap <b>All ${eg}</b> and next time starts heavier.` : ''}</p>
    <div class="review">${list.map(row).join('')}</div>
    <button class="btn primary big" data-act="save">${ICON.check}<span>Finish &amp; save</span></button>
    <button class="btn ghost" data-act="close">Keep going</button>`);
  sh.el.onclick = (ev) => {
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act, i = +b.dataset.ex;
    if (act === 'top') {
      a.top[i] = !a.top[i];
      save();
      b.outerHTML = topChip(s.ex[i], i, s, 'data-act');
      return;
    }
    sh.close();
    if (act === 'save') saveWorkout(root, s, summarize(s));
    else if (act === 'fix') openCard(i);
  };
}

function saveWorkout(root, s, sum) {
  const a = state.active;
  // Compare logged weights with your previous session, before saving this one.
  const changes = sum.ex.map((x) => {
    const top = Math.max(...x.sets.map((st) => st.w || 0));
    if (!top) return null;
    const prev = lastSet({ name: x.n, lift: x.lift });
    const best = Math.max(0, ...state.workouts.flatMap((w) => w.ex.filter((e) => e.n === x.n).flatMap((e) => e.sets.map((st) => st.w || 0))));
    return { n: x.n, top, prev: prev ? prev.w : null, pr: best > 0 && top > best };
  }).filter(Boolean);
  const w = {
    id: Date.now().toString(36),
    sid: s.id, title: s.title, dayName: s.dayName, day: s.day, week: s.week, month: s.month, kind: s.kind,
    start: a.start, end: a.start + sum.dur * 1000, dur: sum.dur,
    ex: sum.ex, sets: sum.sets, vol: sum.vol, reps: sum.reps,
  };
  state.workouts.push(w);
  state.status[s.id] = 'done';
  state.active = null;
  save();
  clearTimer();
  document.querySelector('#tabbar [data-tab="today"]')?.classList.remove('live');
  const next = nextSession();
  root.innerHTML = `
    <section class="complete">
      <div class="big-check">${ICON.check}</div>
      <h1>Workout complete</h1>
      <p class="muted">${esc(s.title)} · ${esc(s.dayName)}</p>
      <div class="stat-grid">
        ${statBox('Duration', dur(w.dur))}${statBox('Exercises', s.ex.length)}
        ${statBox('Sets', w.sets)}${statBox('Volume', w.vol ? `${kg(w.vol)} kg` : '–')}
      </div>
      ${s.day === 'A' ? '<div class="stretch"><b>Before you go: chest stretch, 30 s per side</b><small>Forearm on a door frame, then step through until you feel it across your chest.</small></div>' : ''}
      ${backupDue() ? `<div class="backup-ask"><p><b>Save a backup?</b> Your ${state.workouts.length} ${state.workouts.length === 1 ? 'workout is' : 'workouts are'} only on this phone${connected() ? " (Duet's copy can't bring them back)" : ''}.</p>
        <div class="row"><button class="btn sm primary" data-act="backup">Save a backup</button><button class="btn sm" data-act="backup-later">Not now</button></div></div>` : ''}
      ${changes.length ? `<div class="changes"><div class="card-title">Weights today</div>${changes.map((c) => {
        const d = c.prev == null ? null : Math.round((c.top - c.prev) * 10) / 10;
        const tag = isEasy(w.kind) ? '<span class="muted">easy week</span>'
          : c.pr ? '<span class="pr">New best</span>'
          : d == null ? '<span class="muted">first time</span>'
          : d > 0 ? `<span class="up">↑ ${fmt1(d)} kg</span>` : d < 0 ? `<span class="down">↓ ${fmt1(-d)} kg</span>` : '<span class="muted">same as last</span>';
        return `<div class="chg"><span>${esc(c.n)}</span><b>${fmt1(c.top)} kg</b>${tag}</div>`;
      }).join('')}</div>` : ''}
      ${next ? `<p class="muted">Next up: <b>${esc(next.title)}</b> · ${esc(next.dayName)}</p>` : ''}
      <a class="btn primary big" href="#/stats">See your stats</a>
      <button class="btn ghost" data-act="home">Back to Today</button>
    </section>`;
  root.onclick = async (ev) => {
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    const ask = b.closest('.backup-ask');
    if (b.dataset.act === 'home') rerender();
    if (b.dataset.act === 'backup' && await exportData()) ask.innerHTML = `<p class="ok">${ICON.check} Backup saved</p>`;
    if (b.dataset.act === 'backup-later') { state.backupLater = Date.now(); save(); ask.remove(); }
  };
  root.oninput = null;
  root.onkeydown = null;
  scroller().scrollTop = 0;
}

// ------------------------------------------------------------------ Plan
const openMonths = new Set(); // remembered while the app is open

export function renderPlan(root) {
  const next = nextSession();
  const total = plan.sessions.length;
  const done = plan.sessions.filter((s) => state.status[s.id] === 'done').length;
  const handled = plan.sessions.filter((s) => state.status[s.id]).length;
  const cur = next ? next.month : 12;
  if (!openMonths.size) openMonths.add(cur);
  root.innerHTML = `
    <header class="top"><div class="grow"><div class="eyebrow">52 weeks · 3 sessions a week</div><h1>Plan</h1></div></header>
    <section class="card">
      <div class="row-between"><b>${next ? `Up next: ${esc(next.title)}` : 'Plan complete'}</b><span class="muted">${done} done</span></div>
      <div class="progress"><i style="width:${(handled / total) * 100}%"></i></div>
      <div class="legend-row"><span class="dchip mini done"></span>Done <span class="dchip mini skipped"></span>Skipped <span class="dchip mini next"></span>Next</div>
    </section>
    ${plan.months.map((m) => monthBlock(m, openMonths.has(m.n), next)).join('')}`;
  root.onclick = (ev) => {
    const b = ev.target.closest('[data-sid]');
    if (b) location.hash = `#/session/${b.dataset.sid}`;
  };
  root.querySelectorAll('details.month').forEach((d) => d.addEventListener('toggle', () => {
    if (d.open) openMonths.add(+d.dataset.m); else openMonths.delete(+d.dataset.m);
  }));
  if (!planScrolled && next && next.month > 1) {
    planScrolled = true;
    requestAnimationFrame(() => root.querySelector('button.dchip.next')?.closest('.wk-row')?.scrollIntoView({ block: 'center' }));
  }
}
let planScrolled = false;

function monthBlock(m, open, next) {
  const sess = plan.sessions.filter((s) => s.month === m.n);
  const weeks = [...new Set(sess.map((s) => s.week))];
  const doneN = sess.filter((s) => state.status[s.id] === 'done').length;
  return `
    <details class="card month" data-m="${m.n}" ${open ? 'open' : ''}>
      <summary>
        <div class="grow"><div class="eyebrow">Month ${m.n} · Weeks ${m.weeks[0]}-${m.weeks[1]}</div><div class="m-title">${esc(m.title)}</div></div>
        <span class="m-count">${doneN}/${sess.length}</span>${ICON.chevR}
      </summary>
      <p class="m-goal">${esc(m.goal)}</p>
      ${weeks.map((wk) => {
        const list = sess.filter((s) => s.week === wk);
        return `<div class="wk-row"><span class="wk-n">Week ${wk} ${kindBadge(list[0].kind)}</span><div class="wk-days">${list
          .map((s) => `<button class="dchip ${state.status[s.id] || ''} ${next && next.id === s.id ? 'next' : ''}" data-sid="${s.id}" aria-label="${esc(s.title)}">${s.day}</button>`)
          .join('')}</div></div>`;
      }).join('')}
    </details>`;
}

// ------------------------------------------------------------------ Session preview
export function renderSession(root, id) {
  const s = plan.byId[id];
  if (!s) { location.hash = '#/plan'; return; }
  const st = state.status[id];
  const logged = state.workouts.filter((w) => w.sid === id).at(-1);
  const isNext = nextSession()?.id === id;
  let status = '';
  if (st === 'done') status = `<div class="pill ok">${ICON.check} Done${logged ? ` · ${dateStr(logged.start)}` : ''}</div>`;
  else if (st === 'skipped') status = '<div class="pill">Skipped</div>';
  else if (isNext) status = '<div class="pill ok">Up next</div>';
  root.innerHTML = `
    <header class="top">
      <button class="icon-btn" data-act="back" aria-label="Back">${ICON.back}</button>
      <div class="grow"><div class="eyebrow">${esc(s.title)} · Month ${s.month}</div><h1 class="h2">${esc(s.dayName)}</h1></div>
    </header>
    <div class="row-wrap">${status}${kindBadge(s.kind)}<span class="pill">≈ ${dur(s.est * 60)}</span></div>
    ${previewList(s)}
    <button class="btn primary big" data-act="start">${ICON.play}<span>${st === 'done' ? 'Do it again' : 'Start this workout'}</span></button>
    ${st ? '<button class="btn ghost" data-act="reset">Mark as not done</button>' : '<button class="btn ghost" data-act="skip">Skip</button>'}`;
  root.onclick = (ev) => {
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'back') { if (history.length > 1) history.back(); else location.hash = '#/plan'; }
    if (act === 'start') startSession(id);
    if (act === 'skip') skipSession(id);
    if (act === 'reset') {
      const was = state.status[id];
      delete state.status[id];
      save();
      rerender();
      toast('Marked as not done', { undo: () => { state.status[id] = was; save(); rerender(); } });
    }
    if (act === 'terms') openTerms();
  };
}
