import { hasDb } from '../db.js';
import { hasHook, isOrder, fulfil, realStripe } from '../money.js';
// Stripe 付款成功的通知。用户付完没等跳回来就关了页面，码也照样发出来，在发码页里看得到。
// 在 Stripe 后台加一个 Webhook，网址填 https://fanyi-server.vercel.app/api/stripe，勾两个事件：
// checkout.session.completed、checkout.session.async_payment_succeeded
const say = (status, t) => new Response(t, { status });
export async function POST(req) {
  if (!hasHook() || !hasDb()) return say(503, 'not set up');
  const raw = await req.text();
  if (!realStripe(req.headers.get('stripe-signature'), raw)) return say(400, 'signature');
  let e = {};
  try { e = JSON.parse(raw); } catch (x) { return say(400, 'json'); }
  const id = e.data?.object?.id;
  if (!/^checkout\.session\.(completed|async_payment_succeeded)$/.test(e.type) || !isOrder(id)) return say(200, 'skip');
  // 没发成就回 500，Stripe 过一会儿会再通知
  try { await fulfil(id); } catch (x) { console.error('hook', id, x.message); return say(500, 'retry'); }
  return say(200, 'ok');
}
