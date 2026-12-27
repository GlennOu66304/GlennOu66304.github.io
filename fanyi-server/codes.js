// 邀请码分两种，都写在 Vercel 的环境变量里，多个用英文逗号隔开，每个至少 8 位：
// LIVE_CODE 是高级码，两条线路都能用。后面可以加冒号和数字，表示每天最多几分钟 GPT，比如 abcd1234:10；不加就是不限。
// INVITE 是普通码，只能用谷歌那条。
const read = (s) => {
  const raw = s.trim(), m = /^(.*?)\s*[:：]\s*(\d+)$/.exec(raw);
  return m && m[1].length >= 8 ? { raw, code: m[1], mins: +m[2] } : { raw, code: raw, mins: 0 };
};
const list = (s) => (s || '').split(/[,，]/).map(read).filter((x) => x.raw.length >= 8);
const same = (a, b) => {
  let d = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) d |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return d === 0;
};
const find = (env, code) => {
  const c = String(code || '').trim(), all = (process.env[env] || '').trim();
  // 最后一条是照顾以前只填了一个码、码里本来就带逗号的情况
  return list(all).find((x) => same(c, x.code) || same(c, x.raw)) || (all.length >= 8 && same(c, all) ? { raw: all, code: all, mins: 0 } : null);
};
export const vip = (code) => find('LIVE_CODE', code);
export const basic = (code) => find('INVITE', code);
export const vips = () => list(process.env.LIVE_CODE).length;
// 猜错太多次就先不让试（只记在内存里，是粗略的刹车）
const wrong = new Map();
const who = (req) => (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() + '|' + Math.floor(Date.now() / 36e5);
export const tired = (req) => (wrong.get(who(req)) || 0) > 20;
export const miss = (req) => { if (wrong.size > 500) wrong.clear(); wrong.set(who(req), (wrong.get(who(req)) || 0) + 1); };
