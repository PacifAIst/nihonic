// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** Who speaks, if not the voice of the device: OpenRouter, any API with OpenAI's speech interface, VOICEVOX at home, or an MCP server. */
import { address, dollarsLeft, key, mcpAt, OPENROUTER, pay, reach, Refused, refused, whole } from './brain.ts';

export const SPEAKERS = ['device', 'own', 'api', 'local', 'mcp'] as const;
export type Speaker = typeof SPEAKERS[number];
export interface SpeakerChoice {
  speaker: Speaker;
  sayModel: string; sayVoice: string;
  sayApiUrl: string; sayApiModel: string; sayApiVoice: string;
  sayLocalUrl: string; sayLocalModel: string; sayLocalVoice: string;
  sayMcpUrl: string; sayMcpTool: string;
}
export interface Named { id: string; name: string }
type Limited = SpeakerChoice & { limit: number | null };

// ---- Lists ----

/** Names that look Japanese come first: jf_alpha, something_ja, Haruto. */
const japanese = (v: string) => /^j[fm]_|[_-]ja(\b|_)|japan|nihon|[\u3040-\u9fff]|^(Aoi|Asuka|Hana|Haruto|Hina|Hiroshi|Keiko|Kenji|Kenta|Masaru|Megumi|Michiko|Naoko|Riku|Satoshi|Sota|Takeshi|Yui|Yuki|Yuto)$/i.test(v) ? 0 : 1;
const sorted = (all: string[]): Named[] => all.map(id => ({ id, name: id })).sort((a, b) => japanese(a.id) - japanese(b.id));

interface SpeechModel { id: string; voices: string[]; /** Dollars for one character. */ price: number }
let speech: Promise<SpeechModel[]> | null = null;
/** All models at OpenRouter that speak, the cheapest first. */
export const speechModels = () => speech ??= reach(`${OPENROUTER}/models?output_modalities=speech`).then(async r => ((await r.json()) as { data: { id: string; supported_voices: string[] | null; pricing: { prompt: string } }[] }).data
  .map(m => ({ id: m.id, voices: m.supported_voices ?? [], price: Number(m.pricing.prompt) || 0 })).sort((a, b) => a.price - b.price)).catch(e => { speech = null; throw e; });

const rooms = new Map<string, Promise<Named[] | null>>();
/** The voices of VOICEVOX or AivisSpeech, which have an interface of their own. Null if it is something else. */
function voicevox(url: string): Promise<Named[] | null> {
  let v = rooms.get(url);
  if (!v) {
    v = reach(`${url}/speakers`).then(async r => r.ok ? ((await r.json()) as { name: string; styles: { name: string; id: number }[] }[]).flatMap(s => s.styles.map(x => ({ id: String(x.id), name: `${s.name} (${x.name})` }))) : null);
    rooms.set(url, v);
    v.catch(() => rooms.delete(url));
  }
  return v;
}
const root = (url: string) => whole(url).replace(/\/v1$/, '');

export async function voicesOf(c: SpeakerChoice): Promise<Named[]> {
  if (c.speaker === 'own') return sorted((await speechModels()).find(m => m.id === c.sayModel)?.voices ?? []);
  const url = c.speaker === 'local' ? c.sayLocalUrl : c.sayApiUrl, k = key(c.speaker === 'local' ? 'saylocal' : 'sayapi');
  if (!url) return [];
  if (c.speaker === 'local') { const v = await voicevox(root(url)); if (v) return v; }
  // Not part of OpenAI's interface, but many servers have it.
  const r = await reach(`${address(url)}/audio/voices`, { headers: k ? { authorization: `Bearer ${k}` } : {} }), o = r.ok ? await r.json() as { voices?: (string | { id?: string; name?: string })[] } : {};
  return sorted((o.voices ?? []).map(v => typeof v === 'string' ? v : v.id ?? v.name ?? '').filter(Boolean));
}

// ---- Speaking ----

/** The last sentences, so that hearing one again or saving it costs nothing. */
const recent = new Map<string, ArrayBuffer>();

/** An MP3 or a WAV with the voice. */
export async function synth(c: Limited, text: string, rate: number): Promise<ArrayBuffer> {
  const id = JSON.stringify([c.speaker, c.sayModel, c.sayVoice, c.sayApiUrl, c.sayApiModel, c.sayApiVoice, c.sayLocalUrl, c.sayLocalModel, c.sayLocalVoice, c.sayMcpUrl, c.sayMcpTool, rate, text]), had = recent.get(id);
  if (had) return had;
  let sound: ArrayBuffer;
  try {
    sound = await fetched(c, text, rate);
  } catch (e) {
    throw refused(e, c.speaker === 'own');
  }
  if (sound.byteLength < 100) throw new Refused('noSound');
  recent.set(id, sound);
  if (recent.size > 12) recent.delete(recent.keys().next().value!);
  return sound;
}

async function fetched(c: Limited, text: string, rate: number): Promise<ArrayBuffer> {
  if (c.speaker === 'mcp') {
    if (!c.sayMcpUrl) throw new Refused('errSetup');
    const { mcp, tools } = await mcpAt(c.sayMcpUrl, 'saymcp'), tool = tools.find(t => t.name === c.sayMcpTool) ?? tools[0];
    if (!tool) throw new Refused('noTool');
    const sound = await mcp.sound(tool, text);
    if (!sound) throw new Refused('noSound');
    return sound;
  }
  if (c.speaker === 'own') {
    if (!key('openrouter')) throw new Refused('errSetup');
    if (!dollarsLeft(c.limit)) throw new Refused('errLimit');
    const price = await speechModels().then(all => all.find(m => m.id === c.sayModel)?.price ?? 0).catch(() => 0);
    const sound = await openai(OPENROUTER, key('openrouter'), c.sayModel, c.sayVoice, text, rate);
    pay(price * text.length);
    return sound;
  }
  const local = c.speaker === 'local', url = local ? c.sayLocalUrl : c.sayApiUrl;
  if (!url || !local && !c.sayApiModel) throw new Refused('errSetup');
  if (local && await voicevox(root(url)).catch(() => null)) {
    const at = root(url), who = encodeURIComponent(c.sayLocalVoice || '1');
    const q = await reach(`${at}/audio_query?speaker=${who}&text=${encodeURIComponent(text)}`, { method: 'POST' }), plan = await q.json() as Record<string, unknown>;
    return bytes(await reach(`${at}/synthesis?speaker=${who}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...plan, speedScale: rate }), binary: true } as RequestInit));
  }
  return local ? openai(address(url), key('saylocal'), c.sayLocalModel || 'tts-1', c.sayLocalVoice, text, rate) : openai(address(url), key('sayapi'), c.sayApiModel, c.sayApiVoice, text, rate);
}

async function openai(url: string, k: string, model: string, voice: string, text: string, rate: number): Promise<ArrayBuffer> {
  const ask = (more: object) => reach(`${url}/audio/speech`, { method: 'POST', headers: { 'content-type': 'application/json', ...(k ? { authorization: `Bearer ${k}` } : {}) }, body: JSON.stringify({ model, input: text, ...(voice ? { voice } : {}), ...more }), binary: true } as RequestInit);
  let r = await ask({ response_format: 'mp3', speed: rate });
  // Not every model can speak slower.
  if (r.status === 400 || r.status === 422) r = await ask({ response_format: 'mp3' });
  return bytes(r);
}
async function bytes(r: Response): Promise<ArrayBuffer> {
  const b = await r.arrayBuffer();
  if (r.ok && b.byteLength && new Uint8Array(b)[0] !== 0x7b) return b;
  let words = '';
  try { const o = JSON.parse(new TextDecoder().decode(b)) as { error?: { message?: string } | string; detail?: unknown }; words = String((typeof o.error === 'object' ? o.error?.message : o.error) ?? JSON.stringify(o.detail ?? '')); } catch { /* Then only the number. */ }
  throw Object.assign(new Error(words), { status: r.ok ? 502 : r.status, words });
}

export const isMp3 = (b: ArrayBuffer) => { const v = new Uint8Array(b, 0, 3); return v[0] === 0xff && (v[1]! & 0xe0) === 0xe0 || v[0] === 0x49 && v[1] === 0x44 && v[2] === 0x33; };

// ---- The loudspeaker ----

let context: AudioContext | null = null, node: AudioBufferSourceNode | null = null;
/** Browsers only allow sound after somebody has touched the page. */
export function unlock() {
  if (!context) context = new AudioContext();
  if (context.state !== 'running') void context.resume().catch(() => {});
}
/** Resolves at the end, or when quiet() stops it. */
export async function play(data: ArrayBuffer): Promise<void> {
  unlock();
  let sound: AudioBuffer;
  try { sound = await context!.decodeAudioData(data.slice(0)); } catch { throw new Refused('noSound'); }
  quiet();
  await new Promise<void>((done, fail) => {
    const n = node = context!.createBufferSource();
    n.buffer = sound;
    n.connect(context!.destination);
    n.onended = () => done();
    n.start();
    setTimeout(() => { if (node === n && context!.state !== 'running') { quiet(); fail(new Refused('mute')); } }, 1500);
    setTimeout(done, sound.duration * 1000 + 3000);
  });
}
export function quiet() {
  const n = node;
  node = null;
  try { n?.stop(); } catch { /* It never began. */ }
}
