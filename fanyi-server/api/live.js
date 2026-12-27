import { cors, fail } from '../lib.js';
import { RULES } from '../live-rules.js';
import { vip, basic, vips, tired, miss } from '../codes.js';
// 开一次 GPT-Live 会话：浏览器给连接信息（SDP），中转站带上密钥和口译规则，替它向 OpenAI 换回应。
// 声音走浏览器和 OpenAI 之间的直连，不经过这里。
// 环境变量：OPENAI_API_KEY 是密钥；LIVE_CODE 是高级邀请码，只有填了高级码的手机才能用（按分钟花钱），见 codes.js。
const API = (process.env.OBASE || 'https://api.openai.com') + '/v1/live/sessions';
export const OPTIONS = (req) => new Response(null, { status: 204, headers: cors(req) });
export async function POST(req) {
  if (!cors(req)['Access-Control-Allow-Origin']) return fail(req, 403, 'origin');
  const key = (process.env.OPENAI_API_KEY || '').trim();
  if (!key) return fail(req, 503, 'OPENAI_API_KEY missing');
  if (!vips()) return fail(req, 503, 'LIVE_CODE missing');
  if (tired(req)) return fail(req, 429, 'too many tries');
  let b = {};
  try { b = JSON.parse(await req.text()) || {}; } catch (e) { return fail(req, 400, 'json'); }
  if (!vip(b.code)) { if (!basic(b.code)) miss(req); return fail(req, 401, 'code'); }
  if (typeof b.sdp !== 'string' || !b.sdp.startsWith('v=0') || b.sdp.length > 65536) return fail(req, 400, 'sdp');
  const past = typeof b.past === 'string' ? b.past.trim().slice(-3000) : '';
  const session = {
    model: process.env.LIVE_MODEL || 'gpt-live-1.2',
    instructions: RULES + (past ? '\n\n# Already said and translated\nContext only. Never say any of it again.\n' + past : ''),
    speech_eagerness: ['low', 'medium', 'high'].includes(b.eager) ? b.eager : 'medium',
    // 没人说话 20 秒就转待机价，一开口自动醒
    wake_policy: { type: 'speech' },
    idle_timeout_s: 20,
    ...(/^[a-z]{3,16}$/.test(b.voice || '') ? { audio: { output: { voice: b.voice } } } : {}),
  };
  const drop = { speech_eagerness: 1, wake_policy: 1, idle_timeout_s: 1, audio: 1 }, notes = [];
  for (let n = 0; n < 6; n++) {
    let r, j;
    try {
      r = await fetch(API, {
        method: 'POST',
        signal: AbortSignal.timeout(20000),
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ session, transport: { type: 'webrtc', sdp: b.sdp } }),
      });
      j = await r.json().catch(() => ({}));
    } catch (e) {
      return fail(req, 504, 'openai ' + (e.name === 'TimeoutError' ? 'timeout' : 'network'));
    }
    if (r.ok && j.transport?.sdp) {
      return new Response(JSON.stringify({ id: j.session?.id || '', sdp: j.transport.sdp, model: session.model, notes }), { headers: { ...cors(req), 'Content-Type': 'application/json' } });
    }
    const e = j.error || {}, at = String(e.param || '') + ' ' + String(e.message || '');
    // 某个可选设置它不认，就去掉再开；只在“请求写得不对”时重试，这种情况不收费
    const bad = r.status === 400 && Object.keys(drop).find((k) => k in session && at.includes(k === 'audio' ? 'voice' : k));
    if (bad) { delete session[bad]; if (bad === 'wake_policy') delete session.idle_timeout_s; notes.push('no ' + bad); continue; }
    if (session.model !== 'gpt-live-1.1' && /model/i.test(at + (e.code || '')) && [400, 403, 404].includes(r.status)) { session.model = 'gpt-live-1.1'; notes.push('1.1'); continue; }
    return new Response(JSON.stringify({ error: { message: String(e.message || 'openai ' + r.status).slice(0, 300), code: String(e.code || e.type || ''), up: r.status } }), { status: 502, headers: { ...cors(req), 'Content-Type': 'application/json' } });
  }
  return fail(req, 502, 'openai refused');
}
