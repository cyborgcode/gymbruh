// The address an AI assistant connects to (MCP over HTTP). Read-only: its tools
// (server/tools.js) answer from the plan and from the private copy the key opens.
import { createMcpHandler } from '@modelcontextprotocol/server';
import { keyOf, readCopy, storageReady } from '../server/copy.js';
import { createServer } from '../server/tools.js';

const handler = createMcpHandler((ctx) => createServer(ctx.authInfo.extra.copy), {
  onerror: (e) => console.error('mcp', e.message),
});

const refuse = (status, message, headers = {}) => Response.json(
  { jsonrpc: '2.0', id: null, error: { code: -32001, message } },
  { status, headers: { 'Cache-Control': 'no-store', ...headers } },
);
const noKey = (message) => refuse(401, message, { 'WWW-Authenticate': 'Bearer' });

export default {
  async fetch(request) {
    const key = keyOf(request);
    if (!key) return noKey('This needs the key from the GymBruh app: Settings, Connect to Duet.');
    if (!storageReady()) return refuse(503, 'The online copy is not set up yet.');
    let copy;
    try {
      copy = await readCopy(key);
    } catch (e) {
      console.error('mcp copy', e?.name, e?.message);
      return refuse(502, 'The online copy could not be read. Try again in a minute.');
    }
    if (!copy) return noKey('This key is no longer in use. Get the new one in the GymBruh app: Settings, Connect to Duet.');
    return handler.fetch(request, { authInfo: { token: key, clientId: 'gymbruh', scopes: [], extra: { copy } } });
  },
};
