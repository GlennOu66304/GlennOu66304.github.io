// Stripe：开付款页、核对有没有付、核对通知是不是真的 Stripe 发来的。
// 环境变量：STRIPE_KEY 是密钥（建一个只给 Checkout Sessions 写权限的受限密钥就够）；STRIPE_HOOK 是通知的签名密钥，whsec_ 开头。
import { createHmac, timingSafeEqual } from 'node:crypto';
import { db } from './db.js';
import { codeFor, issue, extend, tidy } from './cards.js';

const key = () => (process.env.STRIPE_KEY || '').trim();
export const hasStripe = () => !!key();
export const hasHook = () => !!(process.env.STRIPE_HOOK || '').trim();
export const isTest = () => /^[a-z]+_test_/.test(key());
export const isOrder = (id) => /^cs_(test|live)_[A-Za-z0-9]{10,250}$/.test(String(id || ''));

async function stripe(path, form) {
  const r = await fetch((process.env.SBASE || 'https://api.stripe.com') + '/v1/' + path, {
    method: form ? 'POST' : 'GET',
    signal: AbortSignal.timeout(15000),
    headers: { Authorization: 'Bearer ' + key(), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    ...(form ? { body: new URLSearchParams(form) } : {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(Error(String(j.error?.message || 'stripe ' + r.status).slice(0, 300)), { s: r.status });
  return j;
}

// 开一个付款页。能用哪些付款方式（支付宝、微信、银行卡）在 Stripe 后台勾选，这里不写死
export async function checkout(p, back, renew) {
  const f = {
    mode: 'payment',
    locale: 'zh',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'cny',
    'line_items[0][price_data][unit_amount]': String(Math.round(p.yuan * 100)),
    'line_items[0][price_data][product_data][name]': '中越对话翻译 高级版 ' + p.name,
    'line_items[0][price_data][product_data][description]': `每天 ${p.mins} 分钟 GPT 实时翻译，第一次使用开始算 ${p.days} 天。一次付清，不自动续费。`,
    'payment_method_options[wechat_pay][client]': 'web',
    // 卖的是什么跟着订单走，以后改价格也不影响已经付了的人
    'metadata[app]': 'fanyi',
    'metadata[name]': p.name,
    'metadata[yuan]': String(p.yuan),
    'metadata[days]': String(p.days),
    'metadata[mins]': String(p.mins),
    ...(renew ? { 'metadata[renew]': renew } : {}),
    success_url: back + '?pay={CHECKOUT_SESSION_ID}',
    cancel_url: back + '?buy=1',
  };
  try { return await stripe('checkout/sessions', f); } catch (e) {
    // 账户没开微信支付时，可能不认这一项：去掉再开，别的付款方式照样能用
    if (e.s !== 400 || !/wechat/i.test(e.message)) throw e;
    delete f['payment_method_options[wechat_pay][client]'];
    return stripe('checkout/sessions', f);
  }
}

// 按订单发码。Stripe 的通知和用户的页面都会来，来几次都是同一个码
export async function fulfil(id) {
  const [had] = await db(['GET', 'pay:' + id]);
  if (had) return { code: had };
  const s = await stripe('checkout/sessions/' + id), m = s.metadata || {};
  if (m.app !== 'fanyi') return { other: true }; // 同一个 Stripe 账户里收的别的钱
  if (s.payment_status !== 'paid') return { wait: true, over: s.status === 'expired' };
  const p = { name: m.name, yuan: +m.yuan, days: +m.days, mins: +m.mins };
  // 续费就加在原来的码上；原来的码已经没了，才发新的
  const code = m.renew && (await extend(m.renew, p, id)) ? tidy(m.renew) : codeFor(id);
  if (code !== tidy(m.renew)) await issue(code, { p: p.name, y: p.yuan, d: p.days, m: p.mins, from: 'stripe', ref: id, who: s.customer_details?.email || '' });
  await db(['SET', 'pay:' + id, code, 'EX', 120 * 86400]);
  return { code };
}

// 通知头里是 t=时间,v1=签名。用密钥把“时间.原文”再算一遍，对得上、而且是五分钟内的才算数
export function realStripe(head, raw) {
  const p = String(head || '').split(',').map((x) => x.trim().split('=')), t = p.find((x) => x[0] === 't')?.[1];
  if (!t || Math.abs(Date.now() / 1000 - +t) > 300) return false;
  const want = createHmac('sha256', (process.env.STRIPE_HOOK || '').trim()).update(t + '.' + raw).digest();
  return p.some(([k, v]) => {
    if (k !== 'v1' || !/^[0-9a-f]{64}$/.test(v || '')) return false;
    return timingSafeEqual(want, Buffer.from(v, 'hex'));
  });
}
