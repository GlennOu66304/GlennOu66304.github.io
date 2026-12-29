// 自动测“电视字幕”网页 tv.html：真的谷歌听写接口，仓库里现成的录音，假装成手机麦克风录到的声音
//   FANYI_TEST_CODE=邀请码 node fanyi-web/test-tv/run.js
// 翻译那一步用假的回答，不占文字模型的次数；TV_MT=1 才用真的。TV_MOCK=1 连谷歌也用假的，只检查脚本和音量
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '../..'), SITE = 'https://glennou66304.github.io', SERVER = 'https://fanyi-server.vercel.app';
const MOCK = !!process.env.TV_MOCK, code = MOCK ? 'mock' : (process.env.FANYI_TEST_CODE || '').trim();
const list = (k, d) => (process.env[k] || d).split(',').map((x) => x.trim()).filter(Boolean);
const note = (t) => { console.log(t); if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, t + '\n'); };

// 语言设置。page = 网页自己怎么填就怎么来，不插手
const SETS = { vi: ['vi-VN'], zh: ['cmn-Hans-CN'], both: ['vi-VN', 'cmn-Hans-CN'], none: [], page: null };
const SETN = { vi: '只填越南语', zh: '只填中文', both: '两个都填', none: '留空', page: '网页原样' };
// 谁来判断“有人开始说话”：auto 网页自己怎么设就怎么来，high 谷歌调到最灵敏，manual 不让谷歌判断、一直算在说
const VADN = { auto: '网页原样', high: '谷歌判断，最灵敏', manual: '不靠谷歌判断' };
// music = 配乐有说话的几成响。说话最响多少、底噪多少（跟网页记录里的“最响”“底噪”同一种算法）；room = 加上房间回声
const VOLS = { normal: { hi: 0.1, lo: 0.0003, name: '正常音量' }, phone: { hi: 0.001, lo: 0.0003, name: '手机音量' }, room: { hi: 0.001, lo: 0.0003, room: 1, name: '手机音量＋房间回声' }, low: { hi: 0.0007, lo: 0.0003, room: 1, name: '最轻＋房间回声' }, music: { hi: 0.001, lo: 0.0003, room: 1, music: 0.5, name: '手机音量＋回声＋配乐' } };
// “节目”：同一种话连着播
const SHOWS = { vi: ['22', '23', '24', '25', '26b', '27b'], zh: ['02', '03', '05', '11', '14', '18'] }, SHOWN = { vi: '越南语节目', zh: '中文节目' };

const cases = JSON.parse(fs.readFileSync(path.join(ROOT, 'fanyi/test/cases.json'), 'utf8')).flatMap((c) => c.turns);
const show = (k) => SHOWS[k].map((n) => { const t = cases.find((x) => x.file === n + '.mp3'); return { text: t.text, start: t.start, end: t.end, b64: fs.readFileSync(path.join(ROOT, 'fanyi/test', t.file)).toString('base64') }; });
const bare = (t) => t.toLowerCase().normalize('NFC').replace(/[^\p{L}\d]+/gu, '');
// 一句原话有多少字按顺序出现在听写里
function cover(a, b) { a = bare(a); b = bare(b); let p = new Array(b.length + 1).fill(0); for (const x of a) { const q = [0]; for (let j = 1; j <= b.length; j++) q[j] = x === b[j - 1] ? p[j - 1] + 1 : Math.max(p[j], q[j - 1]); p = q; } return a.length ? p[b.length] / a.length : 0; }

// 在网页里先跑的代码：假麦克风 + 记下跟谷歌的来往
function inject({ clips, vol, set, code, vad }) {
  localStorage.setItem('fy-tv-code', JSON.stringify(code));
  const X = window.X = { msg: [], sent: 0, setup: [], t0: 0 };
  window.TV_TEST = { on: {} };
  const send = WebSocket.prototype.send;
  WebSocket.prototype.send = function (d) {
    if (typeof d === 'string' && d.startsWith('{"setup"')) { const j = JSON.parse(d); if (set) j.setup.inputAudioTranscription = { languageCodes: set }; if (vad !== 'auto') j.setup.realtimeInputConfig = { automaticActivityDetection: vad === 'high' ? { startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH' } : { disabled: true } }; d = JSON.stringify(j); X.setup.push(j.setup); this.addEventListener('message', (m) => { try { const j = JSON.parse(typeof m.data === 'string' ? m.data : new TextDecoder().decode(m.data)), c = j.serverContent; X.msg.push({ t: Math.round(performance.now() - X.t0), i: c?.interimInputTranscription?.text, f: c?.inputTranscription?.text, c: c?.inputTranscription?.languageCode, o: c?.interimInputTranscription || c?.inputTranscription ? undefined : JSON.stringify(j).slice(0, 200) }); } catch (e) {} }); }
    else if (typeof d === 'string' && d.includes('"audio"')) { X.sent++; if (vad === 'manual') { if (!this.act) { this.act = 1; send.call(this, '{"realtimeInput":{"activityStart":{}}}'); } else if (++this.act > 60) { this.act = 1; send.call(this, '{"realtimeInput":{"activityEnd":{}}}'); send.call(this, '{"realtimeInput":{"activityStart":{}}}'); } } }
    else if (vad === 'manual' && typeof d === 'string' && d.includes('audioStreamEnd')) { this.act = 0; d = '{"realtimeInput":{"activityEnd":{}}}'; }
    return send.call(this, d);
  };
  navigator.mediaDevices.getUserMedia = async () => {
    const C = new AudioContext({ sampleRate: 48000 }), R = C.sampleRate, parts = [];
    for (const c of clips) { const b = await C.decodeAudioData(Uint8Array.from(atob(c.b64), (x) => x.charCodeAt(0)).buffer), d = b.getChannelData(0); parts.push(d.slice(Math.max(0, (c.start - 100) * R / 1000 | 0), Math.min(d.length, (c.end + 150) * R / 1000 | 0)), new Float32Array(R * 0.45 | 0)); }
    const n = parts.reduce((s, p) => s + p.length, 0), off = new OfflineAudioContext(1, n, R), buf = off.createBuffer(1, n, R);
    { let k = 0; for (const p of parts) { buf.copyToChannel(p, 0, k); k += p.length; } }
    // 跟网页一样滤掉低频再量音量；回声用半秒衰减的随机响应
    const src = off.createBufferSource(); src.buffer = buf; let from = src;
    if (vol.music) { const x = buf.getChannelData(0); let e = 0; for (const v of x) e += v * v; const g = Math.sqrt(e / n) * vol.music; for (let i = 0; i < n; i++) { const t = i / R, c = [[220, 277, 330], [196, 247, 294], [175, 220, 262], [165, 208, 247]][(t / 1.5 | 0) % 4], a = Math.exp(-2 * (t % 0.375)); for (const f of c) for (const h of [1, 2, 3]) x[i] += g * a * Math.sin(6.2832 * f * h * t) / h; } }
    if (vol.room) { const ir = off.createBuffer(1, R * 0.5 | 0, R), h = ir.getChannelData(0); for (let i = 0; i < h.length; i++) h[i] = (Math.random() * 2 - 1) * Math.exp(-6.9 * i / h.length) * 0.05; h[0] = 1; const cv = off.createConvolver(); cv.normalize = false; cv.buffer = ir; from.connect(cv); from = cv; }
    from.connect(off.destination); src.start(); const s = (await off.startRendering()).getChannelData(0).slice();
    const nz = new Float32Array(n); { let a = 0; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; a = a * 0.9 + w * 0.1; nz[i] = a; } }
    const level = async (x, q) => { const o = new OfflineAudioContext(1, n, R), b = o.createBuffer(1, n, R); b.copyToChannel(x, 0); const z = o.createBufferSource(); z.buffer = b; let f = z; for (let k = 0; k < 2; k++) { const h = o.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = 120; h.Q.value = 0.7; f.connect(h); f = h; } f.connect(o.destination); z.start(); const d = (await o.startRendering()).getChannelData(0), r = []; for (let i = 0; i + 2048 <= n; i += 2048) { let e = 0, m = 0; for (let j = i; j + 3 <= i + 2048; j += 3) { const v = (d[j] + d[j + 1] + d[j + 2]) / 3; e += v * v; m++; } r.push(Math.sqrt(e / m)); } r.sort((p, q) => p - q); return r[r.length * q | 0]; };
    const gs = vol.hi / await level(s, 0.95), gn = vol.lo / await level(nz, 0.5), mix = C.createBuffer(1, n, R), m = mix.getChannelData(0); for (let i = 0; i < n; i++) m[i] = s[i] * gs + nz[i] * gn;
    const out = C.createMediaStreamDestination(), z = C.createBufferSource(); z.buffer = mix; z.loop = true; z.connect(out); await C.resume(); z.start(); X.t0 = performance.now(); X.len = n / R; return out.stream;
  };
}

async function one(browser, k, setK, volK, vad) {
  const clips = show(k), ctx = await browser.newContext({ permissions: ['microphone'], serviceWorkers: 'block' });
  try {
    await ctx.route(SITE + '/**', (r) => { const f = path.join(ROOT, decodeURIComponent(new URL(r.request().url()).pathname)); return f.startsWith(ROOT + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile() ? r.fulfill({ contentType: f.endsWith('.html') ? 'text/html; charset=utf-8' : 'image/png', body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' }); });
    const head = { 'Access-Control-Allow-Origin': SITE, 'Access-Control-Allow-Headers': 'content-type,x-invite' };
    if (!process.env.TV_MT) await ctx.route(SERVER + '/api/g*', (r) => { const q = r.request(); if (q.method() !== 'POST') return r.fulfill({ status: 204, headers: head }); const n = JSON.parse(JSON.parse(q.postData()).contents[0].parts[0].text).lines.length; return r.fulfill({ status: 200, headers: head, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ out: Array(n).fill('ok') }) }] } }] }) }); });
    if (MOCK) { await ctx.route(SERVER + '/api/token', (r) => r.fulfill({ status: 200, headers: head, contentType: 'application/json', body: '{"token":"x"}' })); await ctx.routeWebSocket(/generativelanguage/, (w) => w.onMessage((m) => { if (String(m).startsWith('{"setup"')) w.send('{"setupComplete":{}}'); })); }
    await ctx.addInitScript(inject, { clips, vol: VOLS[volK], set: SETS[setK], code, vad });
    const page = await ctx.newPage(); page.on('pageerror', (e) => console.log('页面报错', e.message));
    await page.goto(SITE + '/fanyi-web/public/tv.html'); await page.click('#go');
    await page.waitForFunction(() => window.X.len, null, { timeout: 30000 });
    const sec = Math.min(40, await page.evaluate(() => window.X.len) + 4); await page.waitForTimeout(sec * 1000);
    const r = await page.evaluate(() => ({ X: window.X, log: window.TV_TEST.on.LOG, rows: window.TV_TEST.on.rows() }));
    await page.click('#go').catch(() => {});
    const fin = r.X.msg.filter((m) => m.f), seen = r.X.msg.filter((m) => m.f || m.i), txt = fin.map((m) => m.f).join(' '), hit = clips.filter((c) => cover(c.text, txt) >= 0.7).length;
    return { k, setK, volK, vad, hit, n: clips.length, first: seen[0]?.t, ints: seen.length - fin.length, txt, r };
  } finally { await ctx.close(); }
}

(async () => {
  if (!code) throw Error('缺密钥：仓库的 Secrets 里没有 FANYI_TEST_CODE。没有测试。');
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined, args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream'] }), out = [];
  try {
    for (const v of list('TV_VOLS', 'normal,phone')) for (const vad of list('TV_VAD', 'auto')) for (const s of list('TV_SETS', 'vi,zh,both,none')) for (const o of await Promise.all(list('TV_SHOWS', 'vi,zh').map((k) => one(browser, k, s, v, vad)))) {
      const k = o.k; out.push(o);
      console.log(`\n—— ${VADN[vad]}｜${SETN[s]}｜${VOLS[v].name}｜${SHOWN[k]}：认出 ${o.hit}/${o.n}，最早 ${o.first ?? '没有'} 毫秒，草稿 ${o.ints} 条，发了 ${o.r.X.sent} 段声音\n设置 ${JSON.stringify(o.r.X.setup)}\n${o.r.log.join('\n')}\n谷歌：\n${o.r.X.msg.map((m) => `${m.t} ${m.f ? '定稿 ' + (m.c || '') + ' ' + m.f : m.i ? '草稿 ' + m.i : m.o}`).join('\n')}\n字幕：\n${o.r.rows.map((x) => x.vi + ' => ' + x.zh).join('\n')}`);
      if (!o.r.X.msg.length) console.log('谷歌一个字都没回');
    }
  } finally { await browser.close(); }
  note('## 电视字幕录音测试\n\n| 音量 | 开口判断 | 语言设置 | 节目 | 认出 | 最早出字 | 听写 |\n|---|---|---|---|---|---|---|');
  for (const o of out) note(`| ${VOLS[o.volK].name} | ${VADN[o.vad]} | ${SETN[o.setK]} | ${SHOWN[o.k]} | ${o.hit}/${o.n} | ${o.first == null ? '没有' : (o.first / 1000).toFixed(1) + ' 秒'} | ${((process.env.TV_MT ? o.r.rows.map((x) => x.vi + ' ⇒ ' + (x.zh || '（没译出）')).join('；') : o.txt) || '（没有）').replace(/\|/g, '/').replace(/\s+/g, ' ')} |`);
  if (!MOCK && !out.some((o) => o.r.X.msg.some((m) => /setupComplete/.test(m.o || '')))) throw Error('一次都没连上谷歌，结果不算数');
})().catch((e) => { note('**' + e.message + '**'); process.exit(1); });
