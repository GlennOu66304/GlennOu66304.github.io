# 翻译网页（前端）

`public/index.html` 就是整个网页，以后直接改这个文件。推到 `main`，Cloudflare 会自己更新，不用点别的。

| 放在哪 | 管什么 |
| --- | --- |
| Cloudflare（这个文件夹） | 网页、网址、域名 |
| Vercel（`fanyi-server` 文件夹） | 密钥、邀请码、每天几分钟、收款 |

`public/fa.html` 是发码页，只有你知道密码才能用。收款怎么开，看 `fanyi-server/README.md`。

第一次在 Cloudflare 上导入这个仓库时，项目名填 `fanyi`，根目录（Root directory）填 `fanyi-web`，构建命令留空。

换成自己的域名以后，在 Vercel 的环境变量里加一条 `ORIGINS`，填新网址，后端才会放行。

后端先不要搬到 Cloudflare：它就近选机房，从越南访问时可能被分到谷歌或 OpenAI 不放行的地区。Vercel 那边已经固定在新加坡。
