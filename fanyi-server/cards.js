// 开通码：付了钱（或者 Glenn 手动发）得到的码，vn 开头，一共 12 位。
// 和 LIVE_CODE 里的高级码一样能用两条线路，只是有到期时间，每天的 GPT 分钟数由后台记，清掉浏览器、换手机都不会重新算。
import { createHmac, randomBytes } from 'node:crypto';
import { db, dbKey, hasDb } from './db.js';

const DAY = 864e5, KEEP = 120 * 86400, START_WITHIN = 60; // 买了以后 60 天内要开始用
// 套餐写在环境变量 PLANS 里：名字|多少元|几天|每天几分钟 GPT，多个用分号隔开。不写就用下面这两个
const PLANS = '3 天|19.9|3|10;7 天|39|7|10';
export const plans = () => (process.env.PLANS || PLANS).split(/[;；\n]/).map((s) => {
  const [name, yuan, days, mins] = s.split(/[|｜]/).map((x) => x.trim());
  return { id: [yuan, days, mins].join('-'), name, yuan: +yuan, days: +days, mins: +mins };
}).filter((p) => p.name && p.yuan >= 1 && p.days >= 1 && p.mins >= 1);
// 只在发码页里出现：送人试用，不收钱
export const TRIAL = { id: 'try', name: '体验 1 天', yuan: 0, days: 1, mins: 5 };

// 去掉了容易看错的 0 1 i l o
const ABC = '23456789abcdefghjkmnpqrstuvwxyz';
const spell = (buf) => 'vn' + [...buf.subarray(0, 10)].map((b) => ABC[b % 31]).join('');
export const newCode = () => spell(randomBytes(10));
// 同一张订单永远算出同一个码：Stripe 通知和页面同时来领，也不会发两个
export const codeFor = (order) => spell(createHmac('sha256', dbKey()).update(order).digest());
export const tidy = (c) => String(c || '').trim().toLowerCase();
export const isCard = (c) => /^vn[2-9a-hjkmnp-z]{10}$/.test(c);
export const isFree = (c) => /^fr[0-9a-f]{24}$/.test(String(c || '')); // 没有码的手机自己生成的编号，见 free.js

export const today = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10); // 按越南时间换天
const sum = (a) => (a || []).reduce((n, x) => n + (+x || 0), 0);
export const alive = (v) => !v.dead && Date.now() < (v.exp || v.at + START_WITHIN * DAY);

export const usedToday = async (code) => sum((await db(['HVALS', `use:${code}:${today()}`]))[0]);

const near = new Map(); // 查过的码，见 good()
// 记一个新码。已经有了就不动它
export async function issue(code, v) {
  const [ok] = await db(['SET', 'code:' + code, JSON.stringify({ at: Date.now(), exp: 0, ...v }), 'NX', 'EX', KEEP]);
  if (ok) await db(['LPUSH', 'cards', code], ['LTRIM', 'cards', 0, 299]);
}
// 续费：在原来的码上加天数，不用换码。order 记在码里，同一张订单来几次也只加一次
export async function extend(code, p, order) {
  const x = await look(code);
  if (!x || x.v.dead) return false;
  const v = x.v, got = v.got || [];
  if (order && got.includes(order)) return true;
  if (v.exp) v.exp = Math.max(v.exp, Date.now()) + p.days * DAY;
  else { v.d += p.days; if (!x.ok) v.at = Date.now(); }
  await save(x.code, { ...v, p: p.name, y: p.yuan, m: p.mins, got: order ? [...got, order].slice(-20) : got });
  near.delete(x.code);
  return true;
}
const save = (code, v) => db(['SET', 'code:' + code, JSON.stringify(v), 'EX', KEEP]);

// 查一个码：还能不能用、今天用了几秒。不是开通码就返回 null
export async function look(code) {
  const c = tidy(code);
  if (!hasDb() || !isCard(c)) return null;
  const [raw, used] = await db(['GET', 'code:' + c], ['HVALS', `use:${c}:${today()}`]);
  if (!raw) return null;
  const v = JSON.parse(raw);
  return { code: c, v, ok: alive(v), used: sum(used) };
}
// 谷歌那条线问得勤，结果在内存里放半分钟；数据库一时连不上，就先按上次查到的算
export async function good(code) {
  const c = tidy(code);
  if (!hasDb() || !isCard(c)) return false;
  const h = near.get(c);
  if (h && Date.now() - h.at < 3e4) return alive(h.v);
  try {
    const x = await look(c);
    if (near.size > 500) near.clear();
    if (!x) return false;
    near.set(c, { at: Date.now(), v: x.v });
    return x.ok;
  } catch (e) {
    if (h) return alive(h.v);
    throw e;
  }
}

// 开了一次 GPT 会话：第一次用就从现在开始算天数；OpenAI 每次至少收 15 秒，这里也先记 15 秒
export async function opened(x, id) {
  if (!x.v.exp) { x.v.exp = Date.now() + x.v.d * DAY; await save(x.code, x.v); }
  const d = today(), k = `use:${x.code}:${d}`;
  await db(['SET', 'sess:' + id, JSON.stringify({ c: x.code, d, at: Date.now() }), 'EX', 14400], ['HSET', k, id, 15], ['EXPIRE', k, 3 * 86400]);
}
// 页面报来这次会话一共用了几秒。只增不减，也不会比真实过去的时间还长；记在开始的那一天
export async function count(code, id, s) {
  const c = tidy(code);
  if (!hasDb() || !(isCard(c) || isFree(c)) || !/^[\w-]{4,120}$/.test(String(id || ''))) return null;
  const [raw] = await db(['GET', 'sess:' + id]);
  const x = raw && JSON.parse(raw);
  if (!x || x.c !== c) return null;
  const k = `use:${c}:${x.d}`, sec = Math.round(Math.min(Math.max(0, +s || 0), (Date.now() - x.at) / 1000 + 15));
  const [old] = await db(['HGET', k, id]);
  if (sec > (+old || 0)) await db(['HSET', k, id, sec], ['EXPIRE', k, 3 * 86400]);
  const [all] = await db(['HVALS', `use:${c}:${today()}`]);
  return { used: sum(all) };
}

// 给发码页看：最近发出去的码
export async function recent(n = 50) {
  const [codes] = await db(['LRANGE', 'cards', 0, n - 1]);
  if (!codes.length) return [];
  const d = today(), r = await db(['MGET', ...codes.map((c) => 'code:' + c)], ...codes.map((c) => ['HVALS', `use:${c}:${d}`]));
  return codes.map((c, i) => {
    const v = r[0][i] && JSON.parse(r[0][i]);
    return v && { code: c, name: v.p, yuan: v.y, mins: v.m, from: v.from, who: v.who || '', at: v.at, exp: v.exp, dead: !!v.dead, ok: alive(v), used: sum(r[i + 1]) };
  }).filter(Boolean);
}
export async function kill(code) {
  const x = await look(code);
  if (!x) return false;
  await save(x.code, { ...x.v, dead: 1 });
  near.delete(x.code);
  return true;
}
