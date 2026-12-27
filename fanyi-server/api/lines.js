import { cors, fail } from '../lib.js';
import { vip, basic, tired, miss } from '../codes.js';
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
  if (!v && !basic(b.code)) { miss(req); return fail(req, 401, 'invite'); }
  const lines = (process.env.LINES || 'gpt,gemini').split(/[,，]/).map((x) => x.trim()).filter((x) => NEED[x] && process.env[NEED[x].key] && (v || !NEED[x].vip));
  return new Response(JSON.stringify({ vip: !!v, mins: v ? v.mins : 0, lines }), { headers: { ...cors(req), 'Content-Type': 'application/json' } });
}
