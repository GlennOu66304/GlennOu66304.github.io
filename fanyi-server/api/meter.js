import { cors, fail } from '../lib.js';
import { count } from '../cards.js';
// 开通码用了多久：页面每隔一会儿报一次这次会话的总秒数，停下时再报最后一次。回的是今天一共用了几秒
export const OPTIONS = (req) => new Response(null, { status: 204, headers: cors(req) });
export async function POST(req) {
  if (!cors(req)['Access-Control-Allow-Origin']) return fail(req, 403, 'origin');
  let b = {};
  try { b = JSON.parse(await req.text()) || {}; } catch (e) { return fail(req, 400, 'json'); }
  try {
    const r = await count(b.code, b.id, b.s);
    if (!r) return fail(req, 401, 'code');
    return new Response(JSON.stringify(r), { headers: { ...cors(req), 'Content-Type': 'application/json' } });
  } catch (e) { return fail(req, 503, 'db'); }
}
