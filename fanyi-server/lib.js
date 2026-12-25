// 中转站：谷歌密钥只放在 Vercel 的环境变量 GEMINI_KEY 里，不写进代码，也不会发给浏览器。
const ORIGINS = ['https://glennou66304.github.io'];
const BASE = process.env.GBASE || 'https://generativelanguage.googleapis.com/v1beta/';
const hits = new Map();

export const cors = (req) => {
  const o = req.headers.get('origin') || '';
  const h = { 'Vary': 'Origin', 'Cache-Control': 'no-store' };
  if (ORIGINS.includes(o) || (process.env.DEV_ORIGIN && o === process.env.DEV_ORIGIN)) {
    h['Access-Control-Allow-Origin'] = o;
    h['Access-Control-Allow-Headers'] = 'content-type,x-invite';
    h['Access-Control-Allow-Methods'] = 'POST,OPTIONS';
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
};
export const fail = (req, status, message) =>
  new Response(JSON.stringify({ error: { message } }), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });

// 检查来源、邀请码和每小时次数。计数只在单个实例的内存里，是粗略的刹车；真正的上限靠谷歌那边的消费上限。
export function gate(req, kind, perHour) {
  if (!cors(req)['Access-Control-Allow-Origin']) return fail(req, 403, 'origin');
  const codes = (process.env.INVITE || '').split(',').map((x) => x.trim()).filter((x) => x.length >= 8);
  const code = req.headers.get('x-invite') || '';
  if (!codes.includes(code)) return fail(req, 401, 'invite');
  if (!process.env.GEMINI_KEY) return fail(req, 500, 'GEMINI_KEY missing');
  const slot = `${kind}|${code}|${Math.floor(Date.now() / 36e5)}`;
  if (hits.size > 500) hits.clear();
  const n = (hits.get(slot) || 0) + 1;
  hits.set(slot, n);
  return n > perHour ? fail(req, 429, 'hourly limit') : null;
}
export const google = (path, body, signal) =>
  fetch(BASE + path, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_KEY }, body });
