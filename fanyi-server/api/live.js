import { cors, fail } from '../lib.js';
import { RULES } from '../live-rules.js';
import { vip, basic, vips, tired, miss } from '../codes.js';
import { hasDb } from '../db.js';
import { look, opened, isFree } from '../cards.js';
import { peek, enter, leave, tickets } from '../free.js';
// 开一次 GPT-Live 会话：浏览器给连接信息（SDP），中转站带上密钥和口译规则，替它向 OpenAI 换回应。
// 声音走浏览器和 OpenAI 之间的直连，不经过这里。
// 环境变量：OPENAI_API_KEY 是密钥；LIVE_CODE 是高级邀请码，只有填了高级码的手机才能用（按分钟花钱），见 codes.js。
// 付费的开通码也能用，到期和每天的分钟数由后台管，见 cards.js。没有码的手机每天送几分钟，见 free.js。
// 提前连好（pre）：页面一打开先来领一张“连接票”，点球时直接用，不用再等中转站。票没用掉就作废。
// 用上了，页面马上来报到（began），那时才占免费名额、才开始记时间。
const API = (process.env.OBASE || 'https://api.openai.com') + '/v1/live/';
export const OPTIONS = (req) => new Response(null, { status: 204, headers: cors(req) });
export async function POST(req) {
  if (!cors(req)['Access-Control-Allow-Origin']) return fail(req, 403, 'origin');
  const key = (process.env.OPENAI_API_KEY || '').trim();
  if (!key) return fail(req, 503, 'OPENAI_API_KEY missing');
  if (!vips() && !hasDb()) return fail(req, 503, 'LIVE_CODE missing');
  if (tired(req)) return fail(req, 429, 'too many tries');
  let b = {};
  try { b = JSON.parse(await req.text()) || {}; } catch (e) { return fail(req, 400, 'json'); }
  let c = null;
  if (!vip(b.code)) {
    try { c = isFree(b.code) ? await peek(b.code) : await look(b.code); } catch (e) { return fail(req, 503, 'db'); }
    if (!c) { if (!basic(b.code) && !isFree(b.code)) miss(req); return fail(req, 401, 'code'); }
    if (!c.free && !c.ok) return fail(req, 402, 'expired');
    if (c.used >= c.v.m * 60) return fail(req, 402, 'used up');
  }
  if (b.began) {
    if (!/^[\w-]{4,120}$/.test(String(b.began))) return fail(req, 400, 'id');
    try {
      const no = c?.free ? await enter(req, c) : '';
      if (no) return fail(req, 402, no);
      if (c) await opened(c, b.began);
    } catch (e) { return fail(req, 503, 'db'); }
    return new Response(JSON.stringify(c ? { used: c.used, ...(c.free ? {} : { exp: c.v.exp }) } : {}), { headers: { ...cors(req), 'Content-Type': 'application/json' } });
  }
  if (typeof b.sdp !== 'string' || !b.sdp.startsWith('v=0') || b.sdp.length > 65536) return fail(req, 400, 'sdp');
  const pre = !!b.pre;
  if (pre && c) try { if (!(await tickets(c))) return fail(req, 429, 'tickets'); } catch (e) { return fail(req, 503, 'db'); }
  if (c?.free && !pre) {
    let no;
    try { no = await enter(req, c); } catch (e) { return fail(req, 503, 'db'); }
    if (no) return fail(req, 402, no);
  }
  const back = () => leave(c).catch((e) => console.error('leave', e.message));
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
      r = await fetch(API + (pre ? 'connections' : 'sessions'), {
        method: 'POST',
        signal: AbortSignal.timeout(20000),
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ session, transport: { type: 'webrtc', sdp: b.sdp } }),
      });
      j = await r.json().catch(() => ({}));
    } catch (e) {
      await back();
      return fail(req, 504, 'openai ' + (e.name === 'TimeoutError' ? 'timeout' : 'network'));
    }
    if (r.ok && j.transport?.sdp) {
      if (pre) return new Response(JSON.stringify({ sdp: j.transport.sdp, exp: j.expires_at, model: session.model, notes }), { headers: { ...cors(req), 'Content-Type': 'application/json' } });
      const id = j.session?.id || (c ? 'x' + crypto.randomUUID() : '');
      // 会话已经开了（也开始收钱了），这时数据库出错就先让他用
      if (c) try { await opened(c, id); } catch (e) { console.error('opened', e.message); }
      return new Response(JSON.stringify({ id, sdp: j.transport.sdp, model: session.model, notes, ...(c ? { used: c.used, ...(c.free ? {} : { exp: c.v.exp }) } : {}) }), { headers: { ...cors(req), 'Content-Type': 'application/json' } });
    }
    const e = j.error || {}, at = String(e.param || '') + ' ' + String(e.message || '');
    // 某个可选设置它不认，就去掉再开；只在“请求写得不对”时重试，这种情况不收费
    const bad = r.status === 400 && Object.keys(drop).find((k) => k in session && at.includes(k === 'audio' ? 'voice' : k));
    if (bad) { delete session[bad]; if (bad === 'wake_policy') delete session.idle_timeout_s; notes.push('no ' + bad); continue; }
    if (session.model !== 'gpt-live-1.1' && /model/i.test(at + (e.code || '')) && [400, 403, 404].includes(r.status)) { session.model = 'gpt-live-1.1'; notes.push('1.1'); continue; }
    await back();
    return new Response(JSON.stringify({ error: { message: String(e.message || 'openai ' + r.status).slice(0, 300), code: String(e.code || e.type || ''), up: r.status } }), { status: 502, headers: { ...cors(req), 'Content-Type': 'application/json' } });
  }
  await back();
  return fail(req, 502, 'openai refused');
}
