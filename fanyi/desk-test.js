// 测“放桌上”：把越南语录音当成麦克风放进去，看字幕对不对、几秒后亮出什么提示。连的是真的谷歌线路，不用 GPT。
//   FANYI_TEST_CODE=邀请码 node fanyi/desk-test.js
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..'), SITE = 'https://glennou66304.github.io', PAGE = SITE + '/fanyi-web/public/index.html';
const code = (process.env.FANYI_TEST_CODE || '').trim();
const note = (t) => { console.log(t); if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, t + '\n'); };
const CASES = JSON.parse(fs.readFileSync(path.join(__dirname, 'test/cases.json'), 'utf8')).flatMap((c) => c.turns).filter((t) => t.k === 'vi');

async function main() {
  if (!code) throw Error('缺密钥：仓库的 Secrets 里没有 FANYI_TEST_CODE。没有测试。');
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined, args: ['--autoplay-policy=no-user-gesture-required'] });
  try {
    const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 780 } });
    await ctx.route(SITE + '/**', (r) => (r.request().url().split(/[?#]/)[0] === PAGE
      ? r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(ROOT, 'fanyi-web/public/index.html')) })
      : r.fulfill({ status: 404, body: '' })));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('页面报错', e.message));
    await page.addInitScript((c) => {
      localStorage.setItem('fy-inv', JSON.stringify(c));
      let ac, out;
      navigator.mediaDevices.getUserMedia = async () => {
        ac = ac || new AudioContext(); out = ac.createMediaStreamDestination();
        // 一点点底噪，像真的麦克风
        const n = ac.createBufferSource(), b = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = b.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() - 0.5) * 0.002;
        n.buffer = b; n.loop = true; n.connect(out); n.start();
        return out.stream;
      };
      window.sayIn = async (b64) => {
        const a = await ac.decodeAudioData(Uint8Array.from(atob(b64), (x) => x.charCodeAt(0)).buffer), s = ac.createBufferSource();
        s.buffer = a; s.connect(out); s.start(); await new Promise((r) => { s.onended = r; });
      };
    }, code);
    await page.goto(PAGE);
    await page.waitForTimeout(1500);
    await page.evaluate(() => document.querySelectorAll('.sheet').forEach((e) => { e.hidden = true; }));
    await page.click('#desk');
    const text = (id) => page.evaluate((i) => (document.getElementById(i).hidden ? '' : document.getElementById(i).innerText.replace(/\s+/g, ' ').trim()), id);
    await page.waitForFunction(() => /正在听，不出声/.test(document.getElementById('st').textContent), null, { timeout: 30000 }).catch(async () => { throw Error('没连上：' + (await text('st')) + ' ' + (await text('msg'))); });
    note('## “放桌上”测试\n\n| 对方说 | 字幕 | 字幕出现 | 提示句 | 提示出现 |\n|---|---|---|---|---|');
    let bad = 0;
    for (const c of CASES) {
      const lines = () => page.evaluate(() => [...document.querySelectorAll('#roll p')].map((p) => p.textContent));
      const before = (await lines()).length;
      await page.evaluate((b) => window.sayIn(b), fs.readFileSync(path.join(__dirname, 'test', c.file)).toString('base64'));
      const t0 = Date.now(); let cap = null, tip = null, out = '', hint = '';
      while (Date.now() - t0 < 16000 && tip === null) {
        const l = await lines();
        if (cap === null && l.length > before && !l.slice(before).includes('…')) { cap = Date.now() - t0; out = l.slice(before).join(' / '); }
        if (cap !== null) { out = l.slice(before).join(' / '); const h = await text('hint'); if (h && !/先跟大家说/.test(h)) { tip = Date.now() - t0; hint = h; if (await page.isVisible('#hn')) { await page.click('#hn'); hint += ' ｜ ' + (await text('hint')); } hint = hint.replace(/换一句/g, ''); } }
        await page.waitForTimeout(150);
      }
      const ok = c.must.every((m) => RegExp(m, 'i').test(out)) && !c.not.some((m) => RegExp(m, 'i').test(out));
      if (!ok) bad++;
      const s = (x) => (x === null ? '没有' : (x / 1000).toFixed(1) + ' 秒');
      note(`| ${c.text} | ${ok ? '' : '**错** '}${out || '（没有）'} | ${s(cap)} | ${hint.replace(/\|/g, '/') || '（没有）'} | ${s(tip)} |`);
      await page.waitForTimeout(1500);
    }
    note(`\n字幕错 ${bad} 句，共 ${CASES.length} 句。`);
    console.log(await page.evaluate(() => { try { return (window.FY.LOG).join('\n'); } catch (e) { return ''; } }));
  } finally { await browser.close(); }
}
main().catch((e) => { note('**' + e.message + '**'); process.exit(1); });
