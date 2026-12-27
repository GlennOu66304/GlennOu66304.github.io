// 小数据库：在 Vercel 的 Storage 里接一个 Upstash Redis，网址和口令会自动写进环境变量。
// 存三样东西：开通码、每天用了几秒、哪张订单对应哪个码。没接的话，收款相关的功能全部不出现，其他照常。
const env = (name) => (process.env[name] || Object.entries(process.env).find(([k, v]) => v && k.endsWith('_' + name))?.[1] || '').trim();
const url = () => (env('KV_REST_API_URL') || env('UPSTASH_REDIS_REST_URL')).replace(/\/+$/, '');
export const dbKey = () => env('KV_REST_API_TOKEN') || env('UPSTASH_REDIS_REST_TOKEN');
export const hasDb = () => !!(url() && dbKey());

// 一次发几条命令，按顺序拿回几个结果
export async function db(...cmds) {
  const r = await fetch(url() + '/pipeline', {
    method: 'POST',
    signal: AbortSignal.timeout(6000),
    headers: { Authorization: 'Bearer ' + dbKey(), 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds.map((c) => c.map(String))),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !Array.isArray(j)) throw Error('db ' + r.status);
  const bad = j.find((x) => x?.error);
  if (bad) throw Error('db ' + bad.error);
  return j.map((x) => x.result);
}

// 同一个网络一小时内试了几次。超过就先不让试
export async function tooMany(req, kind, max) {
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || '-';
  const k = `hit:${kind}:${ip}:${Math.floor(Date.now() / 36e5)}`;
  const [n] = await db(['INCR', k], ['EXPIRE', k, 3700]);
  return n > max;
}
