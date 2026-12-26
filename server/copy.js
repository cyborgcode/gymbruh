// The private online copy of your workouts (Settings → Connect to Duet). It's stored
// encrypted with your key, under a name made from your key, and the key itself is never
// stored: without it nobody can find or read the copy, including whoever runs this server.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { del, get, list, put } from '@vercel/blob';

const FOLDER = 'copies/';
const KEEP_DAYS = 180;  // a copy the app stopped updating deletes itself
const MAX_COPIES = 20;  // the app is public: strangers can't fill the storage
const MAX_BYTES = 2e6;  // a year of workouts is about 0.3 MB

const nameOf = (key) => `${FOLDER}${createHash('sha256').update(`gymbruh name ${key}`).digest('hex')}`;
const secretOf = (key) => Buffer.from(hkdfSync('sha256', key, '', 'gymbruh copy', 32));

export const storageReady = () => !!(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);

// The key a request carries: "Authorization: Bearer gb_…", or null.
export function keyOf(request) {
  const value = request.headers.get('authorization') || '';
  return value.match(/^(?:Bearer\s+)?(gb_[\w-]{43})$/i)?.[1] || null;
}

export async function readCopy(key) {
  const file = await get(nameOf(key), { access: 'private', useCache: false });
  if (file?.statusCode !== 200) return null;
  const data = Buffer.from(await new Response(file.stream).arrayBuffer());
  const open = createDecipheriv('aes-256-gcm', secretOf(key), data.subarray(0, 12));
  open.setAuthTag(data.subarray(12, 28));
  return JSON.parse(gunzipSync(Buffer.concat([open.update(data.subarray(28)), open.final()])));
}

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isWorkout = (w) => isObject(w) && Number.isFinite(w.start) && Array.isArray(w.ex)
  && w.ex.every((x) => isObject(x) && typeof x.n === 'string' && Array.isArray(x.sets) && x.sets.every(isObject));
export const isCopy = (c) => isObject(c) && c.v === 1 && isObject(c.status) && Array.isArray(c.workouts) && c.workouts.every(isWorkout);

// Resolves to null when it's saved, or to the reason it wasn't.
export async function writeCopy(key, text) {
  if (Buffer.byteLength(text) > MAX_BYTES) return 'too big';
  let copy;
  try { copy = JSON.parse(text); } catch (e) { return 'not a copy'; }
  if (!isCopy(copy)) return 'not a copy';
  const name = nameOf(key);
  const { blobs } = await list({ prefix: FOLDER, limit: 1000 });
  if (blobs.length >= MAX_COPIES && !blobs.some((b) => b.pathname === name)) return 'full';
  const iv = randomBytes(12);
  const lock = createCipheriv('aes-256-gcm', secretOf(key), iv);
  const body = Buffer.concat([lock.update(gzipSync(text)), lock.final()]);
  await put(name, Buffer.concat([iv, lock.getAuthTag(), body]), {
    access: 'private', allowOverwrite: true, contentType: 'application/octet-stream', ttlDays: KEEP_DAYS,
  });
  return null;
}

export const deleteCopy = (key) => del(nameOf(key));
