import { cors, fail, gate, google } from '../lib.js';
// 只放行网页用到的几种请求：看图、文字翻译、念出来
const OK = /^(models\/gemini-(3\.8-flash|3\.6-flash|3\.5-flash|3\.5-flash-lite|3\.1-flash-lite|flash-latest|flash-lite-latest):(generateContent|streamGenerateContent\?alt=sse)|interactions)$/;
const TTS = /^gemini-3\.8-flash(-lite)?-tts$/;
export const OPTIONS = (req) => new Response(null, { status: 204, headers: cors(req) });
export async function POST(req) {
  const path = new URL(req.url, 'http://x').searchParams.get('p') || '';
  if (!OK.test(path)) return fail(req, 404, 'path');
  const no = await gate(req, 'rest', 300);
  if (no) return no;
  const body = await req.text();
  if (body.length > 4e6) return fail(req, 413, 'too large');
  if (path === 'interactions') {
    let m = '';
    try { m = JSON.parse(body).model; } catch {}
    if (!TTS.test(m)) return fail(req, 404, 'model');
  }
  const r = await google(path, body, req.signal);
  return new Response(r.body, { status: r.status, headers: { ...cors(req), 'Content-Type': r.headers.get('content-type') || 'application/json' } });
}
