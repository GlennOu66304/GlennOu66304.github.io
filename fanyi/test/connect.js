// 量“点球到能说话”要多久：老办法和提前连好各跑几次。GitHub 自动任务用（.github/workflows/fanyi-connect.yml）
//   FANYI_TEST_CODE=高级邀请码 FANYI_SERVER=后端网址 node fanyi/test/connect.js
const { chromium } = require('playwright');
const SITE = 'https://glennou66304.github.io', code = (process.env.FANYI_TEST_CODE || '').trim(), server = process.env.FANYI_SERVER || 'https://fanyi-server.vercel.app', spare = +process.env.SPARE || 0;
(async () => {
  if (!code) throw Error('缺密钥：没有 FANYI_TEST_CODE');
  const b = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ permissions: ['microphone'] });
  await ctx.route(SITE + '/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>x' }));
  const p = await ctx.newPage(); await p.goto(SITE + '/x');
  const run = (f, a) => p.evaluate(f, a).catch((e) => ({ err: e.message.slice(0, 300) }));
  await p.evaluate(([code, server]) => {
    window.api = async (o) => { const q = await fetch(server + '/api/live', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ code, ...o }) }), t = await q.text(); let j; try { j = JSON.parse(t); } catch (e) { throw Error(q.status + ' 不是 JSON ' + t.slice(0, 80)); } if (!q.ok) throw Error(q.status + ' ' + JSON.stringify(j).slice(0, 200)); return j; };
    window.make = async (mic) => {
      const pc = new RTCPeerConnection(), dc = pc.createDataChannel('oai-events'), ev = [], w = {};
      const sender = mic ? (pc.addTrack(mic.getAudioTracks()[0], mic), null) : pc.addTransceiver('audio').sender;
      dc.onopen = () => { w.open = performance.now(); }; dc.onmessage = (e) => { const m = JSON.parse(e.data); ev.push(m.type); if (m.type === 'session.started') { w.started = performance.now(); w.id = m.session?.id; } if (m.type === 'session.closed') w.closed = m; if (m.type === 'error') w.error = m.error; };
      await pc.setLocalDescription(await pc.createOffer());
      if (pc.iceGatheringState !== 'complete') await new Promise((r) => { setTimeout(r, 2000); pc.addEventListener('icegatheringstatechange', () => pc.iceGatheringState === 'complete' && r()); });
      return { pc, dc, sender, w, ev };
    };
    window.done = async (x) => { for (let i = 0; i < 150 && !(x.w.open && x.w.started); i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 1500)); try { x.dc.send(JSON.stringify({ type: 'session.close', event_id: 'bye' })); } catch (e) {} for (let i = 0; i < 40 && !x.w.closed; i++) await new Promise((r) => setTimeout(r, 100)); x.pc.close(); };
  }, [code, server]);
  await run(() => fetch('https://fanyi-server.vercel.app/api/lines', { method: 'POST', body: '{}' }).catch(() => {}));
  for (let i = 0; i < 3; i++) console.log('老办法', JSON.stringify(await run(async () => {
    const t = performance.now(), mic = await navigator.mediaDevices.getUserMedia({ audio: true }), t1 = performance.now(), x = await make(mic), t2 = performance.now(), j = await api({ sdp: x.pc.localDescription.sdp }), t3 = performance.now();
    await x.pc.setRemoteDescription({ type: 'answer', sdp: j.sdp }); await done(x);
    return { 麦克风: t1 - t | 0, 准备: t2 - t1 | 0, 后端: t3 - t2 | 0, 直连: x.w.open - t3 | 0, 一共: x.w.open - t | 0, 会话开始: x.w.started - t | 0, model: j.model, 用量: x.w.closed?.usage, err: x.w.error };
  })));
  for (let i = 0; i < 3; i++) console.log('提前连好', JSON.stringify(await run(async (i) => {
    const t0 = performance.now(), x = await make(), j = await api({ pre: 1, sdp: x.pc.localDescription.sdp }), t1 = performance.now(); if (!j.exp) { x.pc.close(); throw Error('后端还不会发连接票'); }
    await new Promise((r) => setTimeout(r, 2000 + i * 9000)); const left = j.exp - Date.now() / 1000 | 0;
    const t = performance.now(); const [, mic] = await Promise.all([x.pc.setRemoteDescription({ type: 'answer', sdp: j.sdp }), navigator.mediaDevices.getUserMedia({ audio: true })]); await x.sender.replaceTrack(mic.getAudioTracks()[0]); const t2 = performance.now(); await done(x);
    return { 提前准备: t1 - t0 | 0, 票还剩几秒: left, 麦克风接上: t2 - t | 0, 一共: Math.max(x.w.open, t2) - t | 0, 会话开始: x.w.started - t | 0, id: String(x.w.id).slice(0, 8), 方向: x.pc.getTransceivers?.()[0]?.currentDirection, model: j.model, notes: j.notes, 用量: x.w.closed?.usage, ev: x.ev, err: x.w.error };
  }, i)));
  if (spare) { let n = 0, e = ''; for (let i = 0; i < spare; i++) { const r = await run(async () => { const x = await make(); await api({ pre: 1, sdp: x.pc.localDescription.sdp }); x.pc.close(); return 1; }); if (r === 1) n++; else e = r.err; } console.log('领了不用的票', n, e, new Date().toISOString()); }
  // 真的翻译网页：等它提前连好，再点球。填了码的、没填码的（免费）各一次，每次点两回
  const html = require('fs').readFileSync(require('path').join(__dirname, '../../fanyi-web/public/index.html'), 'utf8');
  for (const [name, store] of [['有码', { 'fy-inv': JSON.stringify(code) }], ['免费', {}]]) {
    const c = await b.newContext({ permissions: ['microphone'], serviceWorkers: 'block' });
    await c.route(SITE + '/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
    await c.addInitScript((s) => { for (const k in s) localStorage.setItem(k, s[k]); }, { 'fy-hi': '1', ...store });
    const q = await c.newPage(); q.on('pageerror', (e) => console.log('网页报错', e.message)); await q.goto(SITE + '/y');
    for (let i = 0; i < 2; i++) try {
      await q.waitForFunction((n) => FY.LOG.filter((l) => /提前连好|没能提前连/.test(l)).length > n, i, { timeout: 15000 });
      const ms = await q.evaluate(async () => { const t = performance.now(); document.getElementById('live').click(); let say = 0; while (!FY.live()?.ready && performance.now() - t < 15000) { if (!say && FY.live()?.miced) say = performance.now() - t | 0; await new Promise((r) => setTimeout(r, 10)); } return '能开口 ' + (say || performance.now() - t | 0) + 'ms，接通 ' + (performance.now() - t | 0); });
      await q.waitForTimeout(3000); const y = await q.evaluate(() => ({ on: !!FY.live()?.ready, msg: document.getElementById('msg').textContent, lcr: document.getElementById('lcr').textContent, gm: document.getElementById('gm').textContent }));
      console.log('网页 ' + name + ' 第' + (i + 1) + '次', ms + 'ms', JSON.stringify(y)); await q.evaluate(() => document.getElementById('live').click()); await q.waitForTimeout(500);
    } catch (e) { console.log('网页 ' + name + ' rror', e.message.slice(0, 200)); }
    console.log((await q.evaluate(() => FY.LOG.join('\n'))).split('\n').filter((l) => !/线路/.test(l)).map((l) => '  网页日志 ' + l.slice(0, 160)).join('\n').split(code).join('***'));
    await c.close();
  }
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
