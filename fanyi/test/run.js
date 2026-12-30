// 自动跑录音测试：打开 fanyi/test.html，填邀请码，先跑 1 句，通了再跑全部。GitHub 自动任务用，也能在电脑上跑：
//   FANYI_TEST_CODE=高级邀请码 node fanyi/test/run.js
// 网页文件用的是当前分支里的，不是线上的；中转站和 GPT 是线上真的
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '../..'), SITE = 'https://glennou66304.github.io';
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.mp3': 'audio/mpeg', '.png': 'image/png' };
// FANYI_TEST_LINE=gemini 测谷歌备用线；FANYI_TEST_EAR=old 或 new 选听写用哪一代
const GEM = process.env.FANYI_TEST_LINE === 'gemini', EAR = process.env.FANYI_TEST_EAR || '';
const NAME = GEM ? '谷歌备用线' + ({ old: '，旧听写', new: '，新听写' }[EAR] || '') : 'GPT 版';
const code = (process.env.FANYI_TEST_CODE || '').trim();
const sec = (ms) => (ms == null ? '没出声' : ms < 0 ? '没等说完就开口' : (ms / 1000).toFixed(1) + ' 秒');
const note = (t) => { console.log(t); if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, t + '\n'); };

async function main(hook) {
  if (!code) throw Error('缺密钥：仓库的 Secrets 里没有 FANYI_TEST_CODE（要填高级邀请码）。没有测试。');
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || undefined,
    args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(hook?.args || [])],
  });
  try {
    const ctx = await browser.newContext({ permissions: ['microphone'], serviceWorkers: 'block' });
    // 网址看起来是正式的（中转站只认它），内容从当前分支的文件里拿
    await ctx.route(SITE + '/**', (r) => {
      const f = path.join(ROOT, decodeURIComponent(new URL(r.request().url()).pathname));
      if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return r.fulfill({ status: 404, body: '' });
      return r.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    });
    if (hook) await hook.setup(ctx);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('页面报错', e.message));
    await page.goto(SITE + '/fanyi/test.html?c=0' + (GEM ? '&line=gemini&g=15000' + (EAR ? '&ear=' + EAR : '') : '') + (process.env.FANYI_TEST_PICK ? '&n=' + process.env.FANYI_TEST_PICK : ''));
    await page.fill('#pw', code);
    await page.click('#pf button');
    await page.waitForFunction(() => { const t = document.getElementById('pr').textContent; return document.getElementById('pf').hidden || (t && !/正在检查/.test(t)); }, null, { timeout: 40000 });
    if (!(await page.evaluate(() => document.getElementById('pf').hidden))) throw Error(await page.textContent('#pr'));
    console.log(await page.textContent('#sum'));
    const go = async (id, min) => {
      await page.click(id);
      await page.waitForFunction(() => window.TEST?.done, null, { timeout: min * 6e4, polling: 1000 });
      return page.evaluate(() => window.TEST);
    };
    const one = await go('#one', 3);
    if (one.err || one.score.n < 1 || (GEM && !one.rep[0].out)) { console.log(one.rep.flatMap((r) => r.log).join('\n')); throw Error('试跑 1 句没通：' + (one.err || one.rep[0]?.lost || '没有结果')); }
    console.log('试跑 1 句通了，' + sec(one.rep[0].ms) + '，' + one.rep[0].out);
    const all = await go('#all', GEM ? 45 : 25), s = all.score;
    note(`## 录音测试（${NAME}）\n\n**错 ${s.bad} 句，共 ${s.n} 句。** 说完到开口：一半在 ${sec(s.mid)} 内，九成在 ${sec(s.p90)} 内。`);
    const con = [...new Map(all.rep.filter((r) => r.conn).map((r) => [r.id, r.conn])).values()], ms = con.map((c) => c.ms).sort((a, b) => a - b);
    if (ms.length) note(`点球到能说话：一半在 ${sec(ms[ms.length >> 1])} 内，最慢 ${sec(ms.at(-1))}。${con.length} 次连线里 ${con.filter((c) => c.quick).length} 次用上了提前连好。\n`);
    note(`没出声 ${s.mute} 句，没等说完就开口 ${s.early} 句，掉线没测成 ${s.lost} 句。\n`);
    note('| | 原话 | 听写 | 译文 | 开口 |\n|---|---|---|---|---|');
    const cell = (x) => String(x || '（没有）').replace(/\|/g, '/').replace(/\s+/g, ' ');
    for (const r of all.rep) note(`| ${r.lost ? '没测成' : r.ok ? '对' : '**错**'} | ${cell(r.text)} | ${cell(r.src)} | ${cell(r.out)} | ${sec(r.ms)} |`);
    // 过程记录每句都留，翻对但开口慢的也查得到
    for (const r of all.rep) console.log('\n—— ' + r.id + '\n' + r.log.join('\n'));
    // 翻错不算任务失败，跑不完才算
    if (all.err) throw Error('没跑完：' + all.err);
    return all;
  } finally { await browser.close(); }
}
module.exports = { main };
if (require.main === module) main().catch((e) => { note('**' + e.message + '**'); process.exit(1); });
