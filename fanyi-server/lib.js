// 中转站：谷歌密钥只放在 Vercel 的环境变量 GEMINI_KEY 里，不写进代码，也不会发给浏览器。
import { vip, basic } from './codes.js';
import { good } from './cards.js';
// 哪些网址可以用这个中转站。自己的域名写在环境变量 ORIGINS 里，多个用逗号隔开
const ORIGINS = ['https://glennou66304.github.io', ...(process.env.ORIGINS || '').split(/[,，\s]+/).filter(Boolean).map((x) => (x.includes('://') ? x : 'https://' + x).replace(/\/+$/, '').toLowerCase())];
// Cloudflare 上的页面：正式版是 fanyi.账号.workers.dev，测试版前面多一截
const CF = /^https:\/\/([a-z0-9-]+-)?fanyi\.[a-z0-9-]+\.workers\.dev$/;
const BASE = process.env.GBASE || 'https://generativelanguage.googleapis.com/v1beta/';
const hits = new Map();

export const cors = (req) => {
  const o = req.headers.get('origin') || '';
  const h = { 'Vary': 'Origin', 'Cache-Control': 'no-store' };
  if (ORIGINS.includes(o) || CF.test(o) || (process.env.DEV_ORIGIN && o === process.env.DEV_ORIGIN)) {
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
export async function gate(req, kind, perHour) {
  if (!cors(req)['Access-Control-Allow-Origin']) return fail(req, 403, 'origin');
  // 请求头里只能放英文，码里有中文时页面会先转一道
  let code = req.headers.get('x-invite') || '';
  try { code = decodeURIComponent(code); } catch {}
  if (!basic(code) && !vip(code)) {
    // 付费的开通码在数据库里查；没到期就能用谷歌这条线
    try { if (!(await good(code))) return fail(req, 401, 'invite'); } catch (e) { return fail(req, 503, 'db'); }
  }
  if (!process.env.GEMINI_KEY) return fail(req, 500, 'GEMINI_KEY missing');
  const slot = `${kind}|${code}|${Math.floor(Date.now() / 36e5)}`;
  if (hits.size > 500) hits.clear();
  const n = (hits.get(slot) || 0) + 1;
  hits.set(slot, n);
  return n > perHour ? fail(req, 429, 'hourly limit') : null;
}
export const google = (path, body, signal) =>
  fetch(BASE + path, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_KEY }, body });
