import { createHash, timingSafeEqual } from 'node:crypto';
import { cors, fail } from '../lib.js';
import { hasDb, tooMany } from '../db.js';
import { plans, TRIAL, newCode, issue, extend, look, recent, kill, tidy } from '../cards.js';
import { hasStripe, hasHook, isTest, isOrder, checkout, fulfil } from '../money.js';
// 收款。页面用：list 有哪些套餐；buy 开付款页；claim 付完来领码。
// 发码页用（要带 OWNER 密码）：hand 手动发一个，带上 code 就是给这个码续；recent 最近的码；kill 作废。
const wechat = () => (process.env.PAY_WECHAT || '').trim();
const owner = () => (process.env.OWNER || '').trim();
const hash = (x) => createHash('sha256').update(String(x || '')).digest();
export const OPTIONS = (req) => new Response(null, { status: 204, headers: cors(req) });
export async function POST(req) {
  const h = cors(req), ok = (o) => new Response(JSON.stringify(o), { headers: { ...h, 'Content-Type': 'application/json' } });
  if (!h['Access-Control-Allow-Origin']) return fail(req, 403, 'origin');
  let b = {};
  try { b = JSON.parse(await req.text()) || {}; } catch (e) { return fail(req, 400, 'json'); }
  if (b.do === 'list') {
    const on = hasDb() && plans().length > 0 && (hasStripe() || !!wechat());
    return ok(on ? { on, plans: plans(), stripe: hasStripe(), test: hasStripe() && isTest(), wechat: wechat(), note: (process.env.PAY_NOTE || '').trim() } : { on });
  }
  try {
    if (['hand', 'recent', 'kill'].includes(b.do)) {
      if (owner().length < 10) return fail(req, 503, 'OWNER missing');
      if (!hasDb()) return fail(req, 503, 'db missing');
      if (!timingSafeEqual(hash(String(b.key || '').trim()), hash(owner()))) return fail(req, await tooMany(req, 'own', 8) ? 429 : 401, 'key');
      if (b.do === 'hand') {
        const p = [...plans(), TRIAL].find((x) => x.id === b.plan);
        if (!p) return fail(req, 409, 'plan');
        const code = b.code ? tidy(b.code) : newCode();
        if (b.code) { if (!(await extend(code, p))) return fail(req, 404, 'code'); }
        else await issue(code, { p: p.name, y: p.yuan, d: p.days, m: p.mins, from: 'hand', who: String(b.who || '').trim().slice(0, 40) });
        return ok({ code, name: p.name, yuan: p.yuan, days: p.days, mins: p.mins });
      }
      if (b.do === 'kill') return (await kill(b.code)) ? ok({ done: true }) : fail(req, 404, 'code');
      return ok({ list: await recent(), plans: [...plans(), TRIAL], stripe: hasStripe(), hook: hasHook(), test: hasStripe() && isTest(), wechat: !!wechat() });
    }
    if (!hasDb() || !hasStripe()) return fail(req, 503, 'pay off');
    if (b.do === 'buy') {
      const p = plans().find((x) => x.id === b.plan);
      if (!p) return fail(req, 409, 'plan');
      // 付完只能回到自己的网页
      let back;
      try { back = new URL(b.back); } catch (e) { return fail(req, 400, 'back'); }
      if (back.origin !== req.headers.get('origin')) return fail(req, 400, 'back');
      if (await tooMany(req, 'buy', 30)) return fail(req, 429, 'too many');
      // 续费：原来的码还在、没作废，才在它上面加天数
      const old = b.renew ? await look(b.renew) : null;
      const s = await checkout(p, back.origin + back.pathname, old && !old.v.dead ? old.code : '');
      return ok({ id: s.id, url: s.url });
    }
    if (b.do === 'claim') {
      if (!isOrder(b.id)) return fail(req, 400, 'id');
      if (await tooMany(req, 'claim', 200)) return fail(req, 429, 'too many');
      const r = await fulfil(b.id);
      return r.other ? fail(req, 404, 'id') : ok(r);
    }
  } catch (e) {
    console.error('pay', b.do, e.message);
    return fail(req, 502, String(e.message).slice(0, 200));
  }
  return fail(req, 400, 'do');
}
