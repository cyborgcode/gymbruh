// Connect to Duet (Settings): keeps a private copy of your finished workouts online, so
// an AI assistant that has your key can read them. Off until you turn it on. The key is
// made on this phone and kept apart from your data, so it's never in a backup file.
// Training never waits for this: it sends when a workout is saved, or later if you're offline.
import { state } from './store.js';

const KEY = 'gymbruh:duet';
const MONTH = 30 * 864e5;
// key: null when off · at: last sent · sent: what was sent (a fingerprint) · drop: keys
// turned off while offline, whose copies are still to be deleted
const link = (() => {
  try { return { key: null, at: 0, sent: '', drop: [], ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (e) { return { key: null, at: 0, sent: '', drop: [] }; }
})();
const keep = () => {
  try { localStorage.setItem(KEY, JSON.stringify(link)); } catch (e) { console.warn('Could not save', e); }
};

export const connected = () => !!link.key;
export const connection = () => ({ key: link.key, at: link.at, address: `${location.origin}/api/mcp` });

const call = async (method, key, body) => {
  const res = await fetch('/api/sync', { method, body, headers: { Authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(`sync ${res.status}`);
};

// What goes online: which sessions are done, and the finished workouts. The time zone
// makes "today" and the dates yours.
const copy = () => JSON.stringify({
  v: 1,
  tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  status: state.status,
  workouts: state.workouts.filter((w) => !w.sample),
});
const fingerprint = (text) => {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = (h * 33 + text.charCodeAt(i)) | 0;
  return `${text.length}.${h}`;
};

async function send(key) {
  const text = copy();
  const print = fingerprint(text);
  if (link.key === key && link.sent === print && Date.now() - link.at < MONTH) return; // unused copies expire: renew monthly
  await call('PUT', key, text);
  Object.assign(link, { key, sent: print, at: Date.now() });
  keep();
}

// One at a time, in order, so an old copy can't land on top of a newer one.
let queue = Promise.resolve();
const inTurn = (job) => {
  const done = queue.then(job);
  queue = done.catch(() => {});
  return done;
};

// Send what's new and delete what's been turned off. Nothing finished changes during a
// workout, and sample data isn't yours: both wait.
export const syncNow = () => inTurn(async () => {
  for (const key of [...link.drop]) {
    await call('DELETE', key);
    link.drop = link.drop.filter((k) => k !== key);
    keep();
  }
  if (link.key && !state.active && !state.sample) await send(link.key);
}).then(() => window.dispatchEvent(new Event('synced')), () => window.dispatchEvent(new Event('synced')));

// Turning it on sends the first copy, so it needs internet; it throws if that fails.
export const connect = () => inTurn(async () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const key = `gb_${btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')}`;
  try {
    await send(key);
  } catch (e) {
    link.drop.push(key); // it may have arrived all the same
    keep();
    throw e;
  }
});

// Turning it off works offline too: the copy is deleted as soon as there's internet.
// Resolves to true once it's gone.
export function disconnect() {
  if (link.key) link.drop.push(link.key);
  Object.assign(link, { key: null, at: 0, sent: '' });
  keep();
  return syncNow().then(() => !link.drop.length);
}

// Is everything on the phone online too?
export const upToDate = () => link.sent === fingerprint(copy());

let soon;
const later = () => {
  if (!link.key && !link.drop.length) return;
  clearTimeout(soon);
  soon = setTimeout(syncNow, 300);
};
export function startSync() {
  window.addEventListener('saved', later);
  window.addEventListener('online', later);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) later(); });
  later();
}
