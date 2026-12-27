import { cors, fail } from '../lib.js';
import { RULES } from '../live-rules.js';
// 开一次 GPT-Live 会话：浏览器给连接信息（SDP），中转站带上密钥和口译规则，替它向 OpenAI 换回应。
// 声音走浏览器和 OpenAI 之间的直连，不经过这里。
// 环境变量：OPENAI_API_KEY 是密钥；LIVE_CODE 是口令，至少 8 位，只有填对口令的手机才能用（按分钟花钱）。
const API = (process.env.OBASE || 'https://api.openai.com') + '/v1/live/sessions';
const wrong = new Map();
const same = (a, b) => {
  let d = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) d |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return d === 0;
};
export const OPTIONS = (req) => new Response(null, { status: 204, headers: cors(req) });
export async function POST(req) {
  if (!cors(req)['Access-Control-Allow-Origin']) return fail(req, 403, 'origin');
  const key = (process.env.OPENAI_API_KEY || '').trim(), code = (process.env.LIVE_CODE || '').trim();
  if (!key) return fail(req, 503, 'OPENAI_API_KEY missing');
  if (code.length < 8) return fail(req, 503, 'LIVE_CODE missing');
  // 口令输错太多次就先不让试
  const who = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() + '|' + Math.floor(Date.now() / 36e5);
  if ((wrong.get(who) || 0) > 20) return fail(req, 429, 'too many tries');
  let b = {};
  try { b = JSON.parse(await req.text()) || {}; } catch (e) { return fail(req, 400, 'json'); }
  if (!same(String(b.code || '').trim(), code)) {
    if (wrong.size > 500) wrong.clear();
    wrong.set(who, (wrong.get(who) || 0) + 1);
    return fail(req, 401, 'code');
  }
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
