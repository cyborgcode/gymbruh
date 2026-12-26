// Settings sheet: plan position, offline status, Duet, backup, reset, light mode.
import { state, save, plan, replaceState, BACKUP_KEY } from './store.js';
import { sheet, toast, dkey, shortDate, timeStr, ICON } from './util.js';
import { connect, connected, connection, disconnect, upToDate } from './sync.js';

const rerender = () => window.dispatchEvent(new Event('rerender'));

export function openSettings() {
  const sh = sheet(body());
  wire(sh);
}

function body() {
  const nextWeek = plan.sessions.find((s) => !state.status[s.id])?.week || 1;
  return `
    <h3>Settings</h3>

    <div class="field">
      <span>Start the plan at week</span>
      <div class="row">
        <select id="startWeek" aria-label="Week">${Array.from({ length: 52 }, (_, i) => `<option value="${i + 1}" ${i + 1 === nextWeek ? 'selected' : ''}>Week ${i + 1}</option>`).join('')}</select>
        <button class="btn sm" data-act="jump">Apply</button>
      </div>
      <small>Unfinished sessions before that week are marked as skipped.</small>
    </div>

    ${state.sample ? `<div class="field">
      <span>Sample data</span>
      <div class="sample-on">${ICON.info} Sample data is loaded</div>
      <button class="btn" data-act="sample-off">Remove sample data</button>
      <small>Brings back your own data exactly as it was. Workouts you logged in the meantime are kept.</small>
    </div>` : ''}

    <div class="field">
      <span>Offline</span>
      <div class="offline-status" id="offlineStatus">Checking…</div>
      <small>Workouts, timers, weight logging and stats all run on your phone with no internet. Open the app online now and then to get updates.</small>
    </div>

    <div class="field">
      <div class="switch-head">
        <label for="duetToggle">Connect to Duet</label>
        <input type="checkbox" id="duetToggle" data-lg-switch ${connected() ? 'checked' : ''}>
      </div>
      <div id="duetInfo">${duetInfo()}</div>
    </div>

    <div class="field split">
      <div>
        <span>Backup</span>
        <div class="row">
          <button class="btn sm" data-act="export">Export</button>
          <label class="btn sm">Import<input type="file" accept="application/json,.json" id="importFile" hidden></label>
        </div>
      </div>
      <div class="split-end">
        <label for="lightToggle">Light mode</label>
        <input type="checkbox" id="lightToggle" data-lg-switch ${state.light ? 'checked' : ''}>
      </div>
      <small id="backupNote">${backupNote()}</small>
    </div>

    <button class="btn danger" data-act="reset">Reset all data</button>

    <p class="muted small center">GymBruh · 12-month strength &amp; aesthetics plan</p>`;
}

// What Duet can see, and how to add it there. The key is shown as dots: it opens your workouts.
function duetInfo(busy) {
  if (busy) return '<small>Connecting…</small>';
  if (!connected()) return "<small>Lets Claude's Duet read your plan, workouts and weights. It puts a private copy online, and it can't change anything here.</small>";
  const { at, address } = connection();
  const row = (what, label, value) => `<div class="copy-row"><div><b>${label}</b><span class="one-line">${value}</span></div>
    <button class="btn sm" data-act="copy" data-what="${what}" aria-label="Copy the ${label.toLowerCase()}">Copy</button></div>`;
  const day = dkey(at) === dkey(new Date()) ? 'today' : shortDate(at);
  return `
    <div class="offline-status ${upToDate() ? 'ok' : ''}">${upToDate() ? ICON.check : ICON.info}<span>${upToDate() ? `Up to date · sent ${day} at ${timeStr(at)}` : 'New workouts are sent when you have internet'}</span></div>
    ${row('address', 'Address', address.replace('https://', ''))}
    ${row('key', 'Key', 'gb_••••••••••••')}
    <ol class="steps">
      <li>Open <a href="https://claude.ai/customize/connectors" target="_blank" rel="noopener">Claude's connectors</a>, then <b>Add</b> → <b>Add custom connector</b>.</li>
      <li>Paste the address, then <b>Continue</b>.</li>
      <li>For the sign-in, choose <b>API key</b>, paste the key, and send it as <b>Authorization: Bearer</b>.</li>
      <li>Tap <b>Add</b>, then ask “What's my next workout?”</li>
    </ol>
    <small>Anyone with the key can read your workouts, so keep it to yourself. Turning this off deletes the online copy and ends the key.</small>`;
}

// Is a complete offline copy of this version stored on the phone?
async function showOfflineStatus(sh) {
  const el = sh.el.querySelector('#offlineStatus');
  if (!el) return;
  let ready = false, version = '';
  try {
    if ('caches' in window) {
      const keys = (await caches.keys()).filter((k) => k.startsWith('gymbruh-'));
      version = keys.sort().pop()?.replace('gymbruh-', '') || '';
      ready = !!(await caches.match('/plan.json')) && !!(await caches.match('/js/app.js')) && !!navigator.serviceWorker?.controller;
    }
  } catch (e) { /* not available */ }
  el.classList.toggle('ok', ready);
  el.innerHTML = ready
    ? `${ICON.check}<span>Ready to use offline${version ? ` · version ${version.replace('v', '')}` : ''}</span>`
    : `${ICON.info}<span>Not ready yet: keep the app open with internet for a few seconds, then check again.</span>`;
}

function wire(sh) {
  showOfflineStatus(sh);
  wireDuet(sh);
  sh.el.onclick = async (ev) => {
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'jump') {
      const wk = +sh.el.querySelector('#startWeek').value;
      for (const s of plan.sessions) {
        if (s.week < wk && !state.status[s.id]) state.status[s.id] = 'skipped';
        if (s.week >= wk && state.status[s.id] === 'skipped') delete state.status[s.id];
      }
      save();
      sh.close();
      toast(`Plan set to start at week ${wk}`);
      rerender();
    }
    if (act === 'sample-off') removeSample(sh);
    if (act === 'export' && await exportData()) sh.el.querySelector('#backupNote').textContent = backupNote();
    if (act === 'copy') {
      const what = b.dataset.what;
      try {
        await navigator.clipboard.writeText(connection()[what]);
        toast(what === 'key' ? 'Key copied' : 'Address copied');
      } catch (e) { toast("Couldn't copy it"); }
    }
    if (act === 'reset') {
      if (!confirm(`Delete all workouts and progress on this phone${connected() ? ', and the copy for Duet' : ''}?`)) return;
      if (!confirm('Are you sure? This cannot be undone.')) return;
      if (connected()) disconnect();
      localStorage.removeItem(BACKUP_KEY);
      replaceState({});
      sh.close();
      rerender();
    }
  };

  // The knob slides first and the page changes as it lands: redrawing the whole page is
  // the heaviest thing the app does, and done at once it held the knob still.
  let landing;
  sh.el.querySelector('#lightToggle').onchange = (ev) => {
    state.light = ev.target.checked;
    save();
    clearTimeout(landing);
    landing = setTimeout(applyAppearance, KNOB_SLIDE);
  };

  sh.el.querySelector('#importFile').onchange = async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data.v !== 1 || !Array.isArray(data.workouts)) throw new Error('bad file');
      if (!confirm(`Replace your data with this backup (${data.workouts.length} workouts)?`)) return;
      localStorage.removeItem(BACKUP_KEY);
      replaceState({ ...data, active: null, timer: null, sample: false, backedUp: Date.now() }); // that file is a backup
      sh.close();
      toast('Backup restored');
      rerender();
    } catch (e) {
      toast('That file is not a GymBruh backup');
    }
  };
}

// Turning Duet on needs internet, for the first copy; if that fails the switch goes back.
function wireDuet(sh) {
  const toggle = sh.el.querySelector('#duetToggle');
  const draw = (busy) => {
    sh.el.querySelector('#duetInfo').innerHTML = duetInfo(busy);
    sh.el.querySelector('#backupNote').textContent = backupNote();
  };
  const turn = (on) => { toggle.checked = on; toggle.dispatchEvent(new Event('change')); };
  let busy = false;
  toggle.onchange = async () => {
    if (busy || toggle.checked === connected()) return;
    if (!toggle.checked) {
      const gone = disconnect();
      draw();
      toast(await gone ? 'Off. The online copy is deleted' : "Off. The online copy goes when you're online");
      return;
    }
    if (state.sample) { turn(false); toast('Remove the sample data first'); return; }
    busy = true;
    draw(true);
    let error = null;
    await connect().catch((e) => { error = e; });
    busy = false;
    draw();
    if (error) {
      toast(navigator.onLine ? "Couldn't connect. Try again later" : 'You need internet to turn this on');
      turn(false);
    } else toggle.onchange(); // switched back while it was connecting
  };
  const synced = () => {
    if (!sh.el.isConnected) window.removeEventListener('synced', synced);
    else if (!busy) draw();
  };
  window.addEventListener('synced', synced);
}

const KNOB_SLIDE = 200; // ms

// Light or dark: Glisse's glass and the app's colours follow data-theme on <html>.
// The page's head does the same before anything is drawn (index.html), so the app
// opens in the right one; iOS reads the status bar's style when the app opens.
export function applyAppearance() {
  const light = !!state.light;
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  const meta = (name, value) => document.querySelector(`meta[name="${name}"]`)?.setAttribute('content', value);
  meta('theme-color', light ? '#f2f2f7' : '#000000');
  meta('color-scheme', light ? 'light' : 'dark');
  meta('apple-mobile-web-app-status-bar-style', light ? 'default' : 'black');
  // Everything changes at once. Buttons and fields fade when pressed, and would fade
  // to their new colour too, behind the rest of the page.
  document.getAnimations?.().forEach((a) => { if (a.transitionProperty && !a.currentTime) a.finish(); });
}

export function removeSample(sh) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(BACKUP_KEY) || 'null'); } catch (e) { /* ignore */ }
  // Keep anything you really logged while the sample was loaded.
  const real = state.workouts.filter((w) => !w.sample);
  const base = saved && saved.v === 1 ? saved : {};
  const workouts = [...(base.workouts || []), ...real];
  const status = { ...(base.status || {}) };
  real.forEach((w) => { status[w.sid] = 'done'; });
  replaceState({ ...base, workouts, status, sample: false, active: state.active || base.active || null });
  localStorage.removeItem(BACKUP_KEY);
  if (sh) sh.close();
  toast('Sample data removed');
  rerender();
}

// Slim banner shown on the main screens while sample data is loaded.
export function sampleBanner() {
  if (!state.sample) return '';
  return `<div class="sample-banner">${ICON.info}<span>You're looking at <b>sample data</b></span>
    <button class="link" data-act="remove-sample">Remove</button></div>`;
}

const MONTH = 28 * 864e5;
const backupNote = () => `${connected() ? "Duet's copy can't bring your workouts back: a backup can." : 'Your workouts are stored only on this phone.'} ${state.backedUp ? `Last backup: ${shortDate(state.backedUp)}.` : 'No backup yet.'}`;

// Time to ask for a backup (on the finish screen)? About once a month: four weeks after
// the last one, or your first workout, or the last "Not now".
export function backupDue() {
  if (state.sample || !state.workouts.length) return false;
  const since = state.backedUp || Math.min(...state.workouts.map((w) => w.start));
  return Date.now() - Math.max(since, state.backupLater || 0) >= MONTH;
}

// Save a copy of everything, through the share sheet or as a download. Resolves to
// true, or false if you closed the share sheet.
export async function exportData() {
  const saved = () => { state.backedUp = Date.now(); save(); return true; };
  const name = `gymbruh-backup-${dkey(new Date())}.json`;
  const blob = new Blob([JSON.stringify(state)], { type: 'application/json' });
  const file = new File([blob], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'GymBruh backup' });
      return saved();
    }
  } catch (e) {
    if (e.name === 'AbortError') return false;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return saved();
}
