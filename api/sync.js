// The app sends its copy here (PUT), and deletes it when you turn Duet off (DELETE).
import { deleteCopy, keyOf, storageReady, writeCopy } from '../server/copy.js';

const reply = (status, data) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const STATUS = { 'too big': 413, full: 507, 'not a copy': 400 };

export default {
  async fetch(request) {
    const key = keyOf(request);
    if (!key) return reply(401, { error: 'no key' });
    if (!storageReady()) return reply(503, { error: 'no storage' });
    try {
      if (request.method === 'PUT') {
        const error = await writeCopy(key, await request.text());
        return error ? reply(STATUS[error], { error }) : reply(200, { ok: true });
      }
      if (request.method === 'DELETE') {
        await deleteCopy(key);
        return reply(200, { ok: true });
      }
      return reply(405, { error: 'PUT or DELETE' });
    } catch (e) {
      console.error('sync', e?.name, e?.message);
      return reply(502, { error: 'storage' });
    }
  },
};
