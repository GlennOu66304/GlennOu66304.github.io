# 翻译网页的中转站

让别人填一个邀请码就能用，不用自己准备密钥。所有密钥都只放在 Vercel 的环境变量里。

| 环境变量 | 是什么 |
| --- | --- |
| `OPENAI_API_KEY` | OpenAI 的密钥，GPT 线路用，按分钟收费 |
| `GEMINI_KEY` | 谷歌的密钥，普通线路和拍照翻译用。建议单独建一个项目，并设好每月消费上限 |
| `LIVE_CODE` | 高级邀请码：先用 GPT，不行自动换谷歌。可以写 `abcd1234:10`，表示每天最多 10 分钟 GPT；不写数字就是不限 |
| `INVITE` | 普通邀请码：只用谷歌 |
| `LINES` | 线路的先后，不写就是 `gpt,gemini` |
| `ORIGINS` | 网页换成自己的域名后填在这里，比如 `https://example.com` |

邀请码至少 8 位，多个用英文逗号隔开。换掉一个码，用它的手机就失效。

## 收款

没配置下面这些，网页上什么都不会多出来，照旧用邀请码。

**先测试。做两步，就能自己发码：**

1. 在 Vercel 打开这个项目 → Storage → 接一个 Upstash Redis（机房选新加坡），连到这个项目。网址和口令会自动写进环境变量。
2. 加环境变量 `OWNER`（发码页的密码，至少 10 位，别用别处用过的），再 Redeploy。

然后打开网页地址后面加 `fa.html` 的页面，填密码，就能发开通链接、续费、作废。先给自己发一个“体验”试。

**开始收钱之前，先办两件事：**

1. Vercel 免费版只许个人、非商用，收款要先升到 Pro（每月 20 美元）。
2. 网页改用 Cloudflare 的网址。GitHub Pages 不许拿来卖软件服务。

办好再填 `PAY_WECHAT` 或 `STRIPE_KEY`，价格和付款方式才会出现在网页上。

| 环境变量 | 是什么 |
| --- | --- |
| `OWNER` | 发码页的密码 |
| `PAY_WECHAT` | 微信号。填了，网页的开通界面就显示“微信转账” |
| `STRIPE_KEY` | Stripe 密钥。填了，就显示“去付款”。建议建受限密钥，只给 Checkout Sessions 写权限（要是报权限不够，按它的提示补）；`rk_test_`、`sk_test_` 开头的是测试，不会真扣钱 |
| `STRIPE_HOOK` | Stripe 通知的签名密钥，`whsec_` 开头。客户付完没跳回来，也能在发码页看到他的码 |
| `PLANS` | 套餐：`名字\|多少元\|几天\|每天几分钟 GPT`，多个用分号隔开。不写就是 `3 天\|19.9\|3\|10;7 天\|39\|7\|10` |
| `PAY_NOTE` | 开通界面最下面的一句话，比如退款怎么算、出问题找谁 |

接 Stripe：后台先在付款方式里打开支付宝、微信支付；再加一个 Webhook，网址填 `https://fanyi-server.vercel.app/api/stripe`，勾 `checkout.session.completed` 和 `checkout.session.async_payment_succeeded`。

开通码 `vn` 开头，12 位。第一次点球才开始算天数，60 天内要开始用。每天的 GPT 分钟数由后台记（越南时间零点换天），清浏览器、换手机都不会重新算。续费是在原来的码上加天数。

数据库里存着开通码、买家在 Stripe 填的邮箱、你写的备注，120 天后自动删。

GPT 每分钟成本 0.05 美元，改套餐时先算一下：天数加一天（按 24 小时算，会跨到第二天）× 每天分钟 × 0.35 元，别超过售价。

改环境变量以后，要在 Vercel 里 Redeploy 一次才生效。改代码不用管，推到 GitHub 会自己部署。

## 文件

- `live-rules.js`：GPT 怎么翻、什么时候开口。
- `api/live.js`：开一次 GPT 会话。
- `api/lines.js`：告诉页面这个码能用哪几条线路。以后接新的翻译接口，在这里和页面的 `LINES` 里各加一条。
- `api/token.js`、`api/g.js`：谷歌那条线。
- `cards.js`、`db.js`：开通码、每天用了多久。`money.js`：跟 Stripe 打交道。
- `api/pay.js`：套餐、付款、领码、发码。`api/stripe.js`：收 Stripe 的付款通知。`api/meter.js`：页面报用了几秒。
