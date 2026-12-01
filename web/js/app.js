// Entry point: router, tab bar, 1-second ticker, service worker.
import { state, loadPlan } from './store.js';
import { renderToday, renderPlan, renderSession, updateElapsed } from './workout.js';
import { renderHistory, renderStats } from './stats.js';
import { tick } from './timer.js';
import { ICON, dkey, toast, scroller } from './util.js';
import { applyTheme } from './theme.js';
import { removeSample } from './settings.js';
import { initGlass, tabBar } from './glass.js';

applyTheme(state.theme);

const view = document.getElementById('view');
const tabbar = document.getElementById('tabbar');
const TABS = [['today', 'Today'], ['plan', 'Plan'], ['history', 'History'], ['stats', 'Stats']];
const ROUTES = { today: renderToday, plan: renderPlan, history: renderHistory, stats: renderStats };

// The tab bar is Glisse's (see glass.js): a glass capsule whose selection
// springs between tabs, follows a drag along the bar, and lifts into a lens
// while held. Its tabs are links, so letting go on one opens it.
initGlass();
const tabs = tabBar(tabbar, TABS.map(([k, label]) => ({ key: k, label, icon: ICON[k], href: `#/${k}` })));
const tabIndex = (name) => Math.max(0, TABS.findIndex(([k]) => k === name));

function route() {
  const [, name = 'today', arg] = (location.hash || '#/today').split('/');
  const tab = name === 'session' ? 'plan' : ROUTES[name] ? name : 'today';
  tabs.select(tabIndex(tab));
  tabbar.querySelectorAll('a[data-tab]').forEach((a) => {
    const on = a.dataset.tab === tab;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  view.oninput = null;
  view.onkeydown = null;
  view.style.minHeight = '';
  if (name === 'session') renderSession(view, decodeURIComponent(arg || ''));
  else ROUTES[tab](view);
  document.body.classList.toggle('in-workout', tab === 'today' && !!state.active);
  // Dot on the Today tab while a workout is in progress.
  tabbar.querySelector('[data-tab="today"]').classList.toggle('live', !!state.active);
  renderedDay = dkey(new Date());
}
let renderedDay = '';

// Tapping the tab you're already on reloads it and scrolls to the top
// (otherwise e.g. the "Workout complete" screen could never be left via the tab).
tabbar.addEventListener('click', (ev) => {
  // The bar opens a tab itself when you let go on it, and cancels the browser's
  // own click that follows, which is not another tap.
  if (ev.defaultPrevented) return;
  const a = ev.target.closest('a[data-tab]');
  if (!a || a.getAttribute('href') !== location.hash) return;
  ev.preventDefault();
  route();
  scroller().scrollTo({ top: 0, behavior: 'smooth' });
});

// The sample-data banner's "Remove" button works on every screen.
document.addEventListener('click', (ev) => {
  if (!ev.target.closest('[data-act="remove-sample"]')) return;
  if (confirm('Remove the sample data and bring back your own?')) removeSample();
});

// Leaving a workout for another tab and coming back returns you to the same
// spot (instead of the top, where you'd have to find your exercise again).
const inToday = (hash) => !hash || hash === '#' || hash.startsWith('#/today');
let workoutScroll = null; // { id: workout start, y }
// The new page is drawn just after the next frame. By then the tab bar's selection
// has started gliding to its tab, on the browser's animation thread (see glisse.js),
// so drawing the page can't stop it halfway; the page itself comes a frame later.
let routing = 0;
window.addEventListener('hashchange', (ev) => {
  if (state.active && inToday(new URL(ev.oldURL).hash)) workoutScroll = { id: state.active.start, y: scroller().scrollTop };
  document.querySelectorAll('.sheet-wrap').forEach((el) => el.remove());
  const turn = ++routing;
  const draw = () => {
    if (turn !== routing) return; // a later change of page draws instead
    route();
    const back = state.active && inToday(location.hash) && workoutScroll && workoutScroll.id === state.active.start;
    scroller().scrollTop = back ? workoutScroll.y : 0;
  };
  if (document.hidden) draw(); // no frames are drawn in the background
  else requestAnimationFrame(() => setTimeout(draw));
});
window.addEventListener('rerender', route);
// iOS only shows :active press styles when the page listens for touches.
document.addEventListener('touchstart', () => {}, { passive: true });

// While typing, hide the tab bar and unpin the header: iOS moves pinned
// elements around when the keyboard is open.
document.addEventListener('focusin', (ev) => {
  if (!ev.target.matches('input, select')) return;
  document.body.classList.add('typing');
  // Weight boxes: select the current value so typing replaces it.
  if (ev.target.matches('.in')) {
    ev.target.dataset.fresh = '1';
    setTimeout(() => selectAll(ev.target), 30);
  }
});
// iOS moves the caret to the tap point after focusing, which clears the
// selection, so select again on that first tap.
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('.in');
  if (!el || !el.dataset.fresh) return;
  delete el.dataset.fresh;
  selectAll(el);
});
function selectAll(el) {
  try { el.setSelectionRange(0, el.value.length); } catch (e) { /* ignore */ }
}
// iOS can leave the page shifted after the keyboard closes; nudge it back.
document.addEventListener('focusout', (ev) => {
  if (!ev.target.matches('input, select')) return;
  setTimeout(() => {
    if (!document.activeElement || !document.activeElement.matches('input, select')) document.body.classList.remove('typing');
    window.scrollTo(0, 0); // the page itself never scrolls; iOS may have moved it for the keyboard
  }, 80);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  tick();
  updateElapsed();
  // Back after midnight: refresh dates and "today" (but never mid-workout).
  if (dkey(new Date()) !== renderedDay && !(state.active && location.hash.startsWith('#/today'))) route();
});

// ---- offline support
function registerOffline() {
  if (!('serviceWorker' in navigator)) return;
  // When a new version is deployed, the new service worker takes over and
  // we reload once so the update shows up straight away.
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    location.reload();
  });
  navigator.serviceWorker.register('/sw.js').then((reg) => reg.update()).catch(() => {});
  // If this page loaded just as the offline copy finished installing, it can
  // be left out of the worker's control until the next launch: ask to be taken in.
  navigator.serviceWorker.ready.then((reg) => {
    if (!navigator.serviceWorker.controller && reg.active) reg.active.postMessage('claim');
  }).catch(() => {});
  // Ask iOS to keep the offline copy and your workouts even when storage is low.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}
window.addEventListener('offline', () => toast("You're offline. Everything still works."));
window.addEventListener('online', () => toast('Back online'));

async function boot() {
  registerOffline(); // first, so the offline copy is set up even if the plan fails to load
  try {
    await loadPlan();
  } catch (e) {
    view.innerHTML = `<div class="empty">Couldn't load the plan. The app needs internet the very first time it opens; after that it works offline.
      <button class="btn primary" style="margin-top:16px" onclick="location.reload()">Try again</button></div>`;
    return;
  }
  route();
  tick();
  setInterval(() => { tick(); updateElapsed(); }, 500);
}

boot();
