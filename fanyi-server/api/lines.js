import { cors, fail } from '../lib.js';
import { vip, basic, tired, miss } from '../codes.js';
import { look, isFree } from '../cards.js';
import { peek } from '../free.js';
// 这个邀请码能用哪几条线路，先用哪条。顺序写在环境变量 LINES 里，不写就是 gpt,gemini。
// 以后接新的翻译接口：加一个 api/xxx.js，在这里写上它要哪个密钥、是不是只给高级码，页面的 LINES 里也加一条
const NEED = { gpt: { key: 'OPENAI_API_KEY', vip: true }, gemini: { key: 'GEMINI_KEY', vip: false } };
export const OPTIONS = (req) => new Response(null, { status: 204, headers: cors(req) });
export async function POST(req) {
  if (!cors(req)['Access-Control-Allow-Origin']) return fail(req, 403, 'origin');
  if (tired(req)) return fail(req, 429, 'too many tries');
  let b = {};
  try { b = JSON.parse(await req.text()) || {}; } catch (e) { return fail(req, 400, 'json'); }
  const v = vip(b.code);
  // 付费的开通码：告诉页面到哪天、今天用了几秒；到期或作废回 402，页面会请他续
  let c = null;
  if (!v && !basic(b.code)) {
    try { c = isFree(b.code) ? await peek(b.code) : await look(b.code); } catch (e) { return fail(req, 503, 'db'); }
    if (!c) { if (!isFree(b.code)) miss(req); return fail(req, 401, 'invite'); }
    if (!c.free && !c.ok) return fail(req, 402, 'expired');
  }
  const lines = (process.env.LINES || 'gpt,gemini').split(/[,，]/).map((x) => x.trim()).filter((x) => NEED[x] && process.env[NEED[x].key] && (c?.free ? x === 'gpt' : v || c || !NEED[x].vip));
  return new Response(JSON.stringify({ vip: !!(v || c), mins: v ? v.mins : c ? c.v.m : 0, lines, ...(c?.free ? { free: true, used: c.used } : c ? { paid: true, used: c.used, exp: c.v.exp, name: c.v.p, days: c.v.d } : {}) }), { headers: { ...cors(req), 'Content-Type': 'application/json' } });
}
