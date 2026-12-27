import { cors, fail, gate, google } from '../lib.js';
// 发一张短期通行证：只能开一次实时语音，最长 30 分钟
export const OPTIONS = (req) => new Response(null, { status: 204, headers: cors(req) });
export async function POST(req) {
  const no = await gate(req, 'token', 400);
  if (no) return no;
  const at = (min) => new Date(Date.now() + min * 6e4).toISOString();
  const r = await google('auth_tokens', JSON.stringify({ uses: 1, expireTime: at(30), newSessionExpireTime: at(12) }));
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.name) return fail(req, r.ok ? 502 : r.status, String(j.error?.message || 'token').slice(0, 200));
  return new Response(JSON.stringify({ token: j.name }), { headers: { ...cors(req), 'Content-Type': 'application/json' } });
}
