// 免费体验：没有邀请码的手机，每天送几分钟 GPT。页面自己生成一个编号（fr 开头），当成码来用。
// 环境变量 FREE：每台手机每天几分钟|全站每天一共几分钟，不写就是 3|60；写 0 就关掉。要接好数据库才会开。
// 分钟数是页面报上来的，只能管住正常使用的人；真正的上限靠 OpenAI 后台的每月消费上限。
import { db, hasDb } from './db.js';
import { isFree, today, usedToday } from './cards.js';

const PER_IP = 6, OPENS = 10, KEEP = 2 * 86400; // 同一个网络每天最多 6 台；一台每天最多连 10 次
const conf = () => {
  const [m, all] = (process.env.FREE || '3|60').split(/[|｜]/).map((x) => +x.trim() || 0);
  return { m, seats: m > 0 ? Math.floor((all || 60) / m) : 0 };
};
export const freeMins = () => (hasDb() ? conf().m : 0);
// 今天用了几秒。没开免费体验，或者不是免费编号，就返回 null
export async function peek(code) {
  if (!isFree(code) || !freeMins()) return null;
  return { code, free: true, v: { m: conf().m, exp: 1 }, used: await usedToday(code) };
}
// 开会话之前占一个名额。一台手机一天只占一个，断线重连不再占。
// 返回 '' 是可以开；'free full' 是今天的名额发完了；'used up' 是这台手机今天用完了
export async function enter(req, x) {
  if (x.used >= x.v.m * 60) return 'used up';
  const d = today(), all = 'free:all:' + d, open = `free:open:${x.code}:${d}`;
  const [fresh, n, , , times] = await db(['SADD', all, x.code], ['SCARD', all], ['EXPIRE', all, KEEP], ['SET', open, 0, 'EX', KEEP, 'NX'], ['INCR', open]);
  if (!fresh) return times > OPENS ? 'used up' : '';
  x.fresh = true;
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || '-', k = `free:ip:${ip}:${d}`;
  const [mine] = await db(['INCR', k], ['EXPIRE', k, KEEP]);
  if (n <= conf().seats && mine <= PER_IP) return '';
  await leave(x);
  return 'free full';
}
// GPT 没开成，把刚占的名额还回去
export const leave = async (x) => { if (x?.fresh) { x.fresh = false; await db(['SREM', 'free:all:' + today(), x.code]); } };
// 连接票一天能领几张：付费码 60 张；免费手机每台 12 张，全站是名额的三倍。领完了页面就走老办法，点球再连
export async function tickets(x) {
  const d = today(), k = `tick:${x.code}:${d}`, all = 'tick:free:' + d;
  const [n, , m] = await db(['INCR', k], ['EXPIRE', k, KEEP], ...(x.free ? [['INCR', all], ['EXPIRE', all, KEEP]] : []));
  return x.free ? n <= 12 && m <= conf().seats * 3 : n <= 60;
}
