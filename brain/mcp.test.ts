// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ask } from './client.ts';
import { Mcp } from './mcp.ts';

const ANSWER = '{"ja": "いいですね。{何|なん}の{映画|えいが}ですか。", "tr": "Nice. Which movie?", "fix_ja": "", "fix_why": ""}';
const TOOLS = [
  { name: 'add', inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'] } },
  { name: 'search', inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  { name: 'ask_model', inputSchema: { type: 'object', properties: { prompt: { type: 'string' }, temperature: { type: 'number' } }, required: ['prompt'] } },
];
const work = (o: any) => o.method === 'tools/list' ? { tools: TOOLS } : { content: [{ type: 'text', text: o.params.name === 'ask_model' && /LEARNER: 映画/.test(o.params.arguments.prompt) ? ANSWER : '?' }] };
type Server = (o: any, h: Headers) => Response;
const connect = (server: Server, log: string[] = []) => new Mcp('https://mcp.test/mcp', 'k', async (_u, init) => {
  const o = JSON.parse(String(init!.body)), h = new Headers(init!.headers);
  log.push(o.method);
  assert.equal(h.get('authorization'), 'Bearer k');
  return server(o, h);
});

/** 2026-07-28: every request says everything, in the body and in the headers. */
const modern: Server = (o, h) => {
  const right = o.params._meta['io.modelcontextprotocol/protocolVersion'] === h.get('mcp-protocol-version') && h.get('mcp-method') === o.method && (o.method !== 'tools/call' || h.get('mcp-name') === o.params.name);
  if (!right) return Response.json({ jsonrpc: '2.0', id: o.id, error: { code: -32020, message: 'Header mismatch' } }, { status: 400 });
  return new Response(`: ping\n\nevent: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\n\nevent: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: o.id, result: work(o) })}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
/** 2025: a handshake first, then a session. */
const legacy = (): Server => {
  let session = '', count = 0;
  return (o, h) => {
    if (o.method === 'initialize') return Response.json({ jsonrpc: '2.0', id: o.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} } } }, { headers: { 'mcp-session-id': session = `s${++count}` } });
    if (h.get('mcp-session-id') !== session) return h.has('mcp-session-id') ? new Response('', { status: 404 }) : Response.json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Bad Request: Server not initialized' } }, { status: 400 });
    assert.equal(h.get('mcp-protocol-version'), '2025-06-18');
    if (o.method === 'notifications/initialized') return new Response(null, { status: 202 });
    // It restarts after the first list and forgets everybody.
    if (o.method === 'tools/list') { const r = Response.json({ jsonrpc: '2.0', id: o.id, result: work(o) }); if (count === 1) session = 'gone'; return r; }
    return Response.json({ jsonrpc: '2.0', id: o.id, result: work(o) });
  };
};

test('an MCP server of the newest kind can answer', async () => {
  const log: string[] = [], m = connect(modern, log), tools = await m.tools();
  assert.deepEqual(tools, [{ name: 'ask_model', text: 'prompt' }, { name: 'search', text: 'query' }]);
  const a = await ask({ url: 'mcp', model: 'x', strict: true, fetch: m.asChat(tools[0]!) }, { level: 'beginner', tone: 'formal', language: 'en' }, [{ role: 'user', text: '映画を見ました。' }]);
  assert.deepEqual([a.translation, a.model], ['Nice. Which movie?', 'ask_model']);
  assert.deepEqual(log, ['tools/list', 'tools/call']);
});

test('an older one too, with a handshake, also after it was restarted', async () => {
  const log: string[] = [], m = connect(legacy(), log), [tool] = await m.tools();
  assert.match(await m.call(tool!, 'LEARNER: 映画'), /Which movie/);
  assert.deepEqual(log, ['tools/list', 'initialize', 'notifications/initialized', 'tools/list', 'tools/call', 'initialize', 'notifications/initialized', 'tools/call']);
});

test('a browser that may not send the new headers still finds an older server', async () => {
  const old = legacy(), m = connect((o, h) => { if (h.has('mcp-method')) throw new TypeError('Failed to fetch'); return old(o, h); });
  assert.equal((await m.tools()).length, 2);
});

test('what goes wrong is passed on', async () => {
  const chat = (s: Server) => connect(s).asChat({ name: 't', text: 'text' })('', { body: JSON.stringify({ messages: [{ role: 'user', content: 'x' }] }) });
  assert.equal((await chat(() => new Response('', { status: 401 }))).status, 401);
  const r = await chat(o => Response.json({ jsonrpc: '2.0', id: o.id, result: { isError: true, content: [{ type: 'text', text: 'no model loaded' }] } }));
  assert.deepEqual([r.status, await r.json()], [500, { error: { message: 'no model loaded' } }]);
});
