// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/**
 * An MCP server as the one who answers: one of its tools gets the conversation as a text and gives a text back. Only what that
 * needs of the protocol, over HTTP. Newest version first (2026-07-28, no session), then the older ones, which want a handshake.
 */

const NEW = '2026-07-28', OLD = '2025-11-25', WHO = { name: 'Nihonic', version: '1.0' };

export interface Tool { name: string; /** The argument that takes our text. */ text: string; /** Newer servers want some arguments in a header too. */ header?: string }
export class McpError extends Error {
  readonly status: number;
  constructor(status: number, detail: string) { super(detail); this.status = status; }
}

interface Reply { id?: number; result?: any; error?: { code: number; message: string; data?: any } }

/** One JSON object, or a stream of events that has it at its end. */
function parse(body: string, id: number): Reply | null {
  const pieces = /^\s*[{[]/.test(body) ? [body] : body.split(/\r?\n\r?\n/).map(e => e.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5)).join('\n')).filter(Boolean);
  for (const p of pieces) {
    try {
      for (const o of [JSON.parse(p)].flat() as Reply[]) if ((o.result || o.error) && (o.id === id || o.id === undefined || o.id === null)) return o;
    } catch { /* Not for us. */ }
  }
  return null;
}
/** Headers know only plain English letters. */
function safe(s: string): string {
  if (/^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(s) && !s.startsWith('=?base64?')) return s;
  return `=?base64?${btoa(String.fromCharCode(...new TextEncoder().encode(s)))}?=`;
}

export class Mcp {
  private readonly url: string;
  private readonly key: string;
  private readonly get: typeof fetch;
  /** Set once the server turned out to be an older one. */
  private old: { version: string; session: string } | null = null;
  private n = 0;
  signal: AbortSignal | undefined;

  constructor(url: string, key: string, get: typeof fetch) { this.url = url; this.key = key; this.get = get; }

  private async post(body: object, more: Record<string, string>): Promise<{ res: Response; body: string }> {
    const res = await this.get(this.url, { method: 'POST', signal: this.signal ?? null, body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(this.key ? { authorization: `Bearer ${this.key}` } : {}), ...more } });
    return { res, body: await res.text() };
  }

  private async request(method: string, params: Record<string, unknown>, more: Record<string, string> = {}): Promise<any> {
    if (this.old) return this.older(method, params);
    const id = ++this.n;
    let got: { res: Response; body: string } | null = null;
    try {
      got = await this.post({ jsonrpc: '2.0', id, method, params: { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': NEW, 'io.modelcontextprotocol/clientInfo': WHO, 'io.modelcontextprotocol/clientCapabilities': {} } } },
        { 'mcp-protocol-version': NEW, 'mcp-method': method, ...(typeof params.name === 'string' ? { 'mcp-name': safe(params.name) } : {}), ...more });
    } catch (e) {
      if (this.signal?.aborted) throw e;
      // In a browser, an older server may refuse headers that it has never heard of. That looks like no answer at all.
    }
    if (got && (got.res.status === 401 || got.res.status === 403)) throw new McpError(got.res.status, 'the key');
    const o = got && parse(got.body, id);
    if (got?.res.ok && o?.result) return o.result;
    // Codes that only servers of the new kind know. -32022: another version, please.
    const code = o?.error?.code ?? 0, versions = o?.error?.data?.supported as string[] | undefined;
    if (o?.error && (code === -32020 || code === -32021 || code === -32601 || code === -32602 || code === -32022 && !versions?.some(v => v <= OLD))) throw new McpError(got!.res.status, o.error.message);
    this.old = await this.greet();
    return this.older(method, params);
  }

  private async greet(): Promise<{ version: string; session: string }> {
    const id = ++this.n, { res, body } = await this.post({ jsonrpc: '2.0', id, method: 'initialize', params: { protocolVersion: OLD, capabilities: {}, clientInfo: WHO } }, {});
    const o = parse(body, id);
    if (!res.ok || !o?.result) throw new McpError(res.status, o?.error?.message ?? `HTTP ${res.status}`);
    const hello = { version: String(o.result.protocolVersion ?? OLD), session: res.headers.get('mcp-session-id') ?? '' };
    await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' }, this.known(hello));
    return hello;
  }
  private known = (o: { version: string; session: string }): Record<string, string> => ({ 'mcp-protocol-version': o.version, ...(o.session ? { 'mcp-session-id': o.session } : {}) });

  private async older(method: string, params: Record<string, unknown>, again = true): Promise<any> {
    const id = ++this.n, { res, body } = await this.post({ jsonrpc: '2.0', id, method, params }, this.known(this.old!));
    // The server has forgotten us, such as after a restart.
    if (res.status === 404 && again && this.old!.session) {
      this.old = await this.greet();
      return this.older(method, params, false);
    }
    const o = parse(body, id);
    if (o?.result) return o.result;
    throw new McpError(res.status, o?.error?.message ?? `HTTP ${res.status}`);
  }

  /** The tools that can answer a text: one argument for it, and no other that has to be filled in. */
  async tools(): Promise<Tool[]> {
    const all: Tool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const r = await this.request('tools/list', cursor ? { cursor } : {});
      for (const t of (r.tools ?? []) as { name: string; inputSchema?: { properties?: Record<string, { type?: string; default?: unknown; 'x-mcp-header'?: string }>; required?: string[] } }[]) {
        const props = t.inputSchema?.properties ?? {}, must = (t.inputSchema?.required ?? []).filter(k => props[k]?.default === undefined);
        const texts = Object.keys(props).filter(k => props[k]!.type === 'string');
        const text = must.length === 1 && texts.includes(must[0]!) ? must[0] : must.length ? undefined : texts.find(k => /prompt|message|text|query|question|input|content/i.test(k));
        if (text) all.push({ name: t.name, text, ...(props[text]!['x-mcp-header'] ? { header: props[text]!['x-mcp-header'] } : {}) });
      }
      if (!(cursor = r.nextCursor)) break;
    }
    // Those that sound like somebody who answers come first.
    const likely = (t: Tool) => /chat|ask|answer|complet|generat|prompt|llm|talk|speak|speech|tts|say|voice/i.test(t.name) ? 0 : 1;
    return all.sort((a, b) => likely(a) - likely(b));
  }

  private use = (t: Tool, text: string) => this.request('tools/call', { name: t.name, arguments: { [t.text]: text } }, t.header ? { [`mcp-param-${t.header}`]: safe(text) } : {});

  /** For a tool that speaks: the sound, or null if it gave none. */
  async sound(t: Tool, text: string): Promise<ArrayBuffer | null> {
    this.signal = undefined;
    const r = await this.use(t, text), all = (r.content ?? []) as { type: string; text?: string; data?: string; resource?: { blob?: string; mimeType?: string } }[];
    if (r.isError) throw new McpError(500, all.map(c => c.text ?? '').join(' ').trim() || 'the tool failed');
    const data = all.find(c => c.type === 'audio')?.data ?? all.find(c => c.type === 'resource' && /^audio\//.test(c.resource?.mimeType ?? ''))?.resource!.blob;
    return data ? Uint8Array.from(atob(data), c => c.charCodeAt(0)).buffer : null;
  }

  async call(t: Tool, text: string): Promise<string> {
    const r = await this.use(t, text);
    const said = ((r.content ?? []) as { type: string; text?: string }[]).filter(c => c.type === 'text').map(c => c.text).join('\n') || (r.structuredContent ? JSON.stringify(r.structuredContent) : '');
    if (r.isError || !said) throw new McpError(500, said || 'the tool gave no text');
    return said;
  }

  /** Makes it look like any other AI, so that the rest of Nihonic needs to know nothing about MCP. */
  asChat(tool: Tool): typeof fetch {
    return async (_url, init) => {
      const { messages } = JSON.parse(String(init!.body)) as { messages: { role: string; content: string }[] };
      this.signal = init!.signal ?? undefined;
      const text = messages.map(m => m.role === 'system' ? m.content : `${m.role === 'user' ? 'LEARNER' : 'NIHONIC'}: ${m.content}`).join('\n\n');
      try {
        return Response.json({ model: tool.name, choices: [{ message: { content: await this.call(tool, text) } }] });
      } catch (e) {
        if (e instanceof McpError) return Response.json({ error: { message: e.message } }, { status: e.status >= 400 ? e.status : 502 });
        throw e;
      }
    };
  }
}
