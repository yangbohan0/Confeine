# Confeine

*Where great minds meet.* 让思想相遇，让学术连接。
The social network for the global academic community. 面向全球学术群体的社交网络。

为学者做的平台：查全球学术会议，看哪些学者也会去，约上研究方向相近的人一起出发。

## 功能

**会议**
- 全球会议墙：每场会议配宣传图（自动从会议官网读取分享图），没有图的会议显示按会议生成的封面
- 按国家 / 地区、研究领域、月份、评级（CCF / CORE / TH-CPL）、是否还能投稿筛选
- 会议卡片显示“最有影响力的参会学者”和报名人数，可按参会学者影响力排序
- 会议详情：投稿截止倒计时（本地时间）、参会学者（按被引排序并显示与你的相似度）、结伴小组、讨论区、现场相册、加入日历

**学者**
- 注册登录；个人资料包含头像、真实姓名、职位、任职学校、国家城市、工作邮箱（可验证，验证后公开显示“已验证 @学校域名”）
- 关联 Google Scholar、ORCID、ResearchGate、个人主页、LinkedIn、X、Facebook、Instagram、微信号；主页可一键分享到 Facebook / X / LinkedIn
- 一键从 OpenAlex 导入论文、被引次数、h 指数、i10 指数和研究主题
- **排行榜**：按总被引 / h 指数 / i10 指数 / 论文数，可按领域、国家筛选。只统计导入的数据，自己填的数字不计入
- **研究相似度**：根据研究主题、研究兴趣、领域和论文标题计算两位学者的相似度，并列出共同方向；在学者页、主页、参会名单和私信顶部都会显示。“和我方向相近”页面按相似度推荐学者

**交流**
- 私信、结伴小组群聊、会议讨论区，消息实时送达（Server-Sent Events），未读提醒

## 核心数据系统

Confeine 的会议数据存在自己的**会议注册库**里（`server/registry.js`），不依赖任何第三方接口：

- **会议系列库**：每个会议系列一条记录，带主标签（学科 + 细分方向）、副标签、主办方、官网、举办频率、等级
- **届次库**：每一届的日期、地点、截稿、来源，以及何时在哪个官网核实过
- **追踪程序**（`server/tracker/`）：定期访问各系列的官网，自动识别本届和下一届的日期与城市。
  遵守 robots.txt，同一网站每 5 秒最多访问一次。确认过的日期会记录核实时间；
  发现的新届次和日期变动进入审核队列，由管理员确认后上线
- **自动发现新系列**（`server/tracker/discover.js`）：定期读取各学会的“会议日历 / Events”页面（“发现来源”，首次运行时用已收录学会的官网作为起点，后台可以添加），
  找出数据库里还没有的会议，作为“新会议系列”进入审核队列；审核通过即成为新系列，以后每一届自动追踪
- **数据中心**（独立后台页面，默认网址 `/admin`，网站上没有入口）：审核追踪结果和学者投稿、管理会议系列、手动添加会议、查看各学科覆盖情况
- **数据来源**：开源数据（CCF Deadlines）每周导入；`data/curated/*.yml` 是按学科人工核实过的旗舰会议；
  学者和主办方可在 `#/submit` 投稿。所有来源都经过 `data/blocklist.json` 的掠夺性会议过滤

### 数据保护

会议数据库是 Confeine 的核心资产，不对外整份提供：

- 网站每次只向浏览器发送当前一页（24 场）和筛选计数（`/api/search`），没有可整份下载的文件
- 未登录的访客每次搜索最多看 5 页，更多需要注册；每个 IP 每分钟最多 90 次搜索、每天最多 4000 次
- 管理员可在后台导出完整数据（`/api/admin/export`）
- 部署时：服务器磁盘加密、数据库定期加密备份（见“部署”）

手动运行追踪：

```bash
node --no-warnings server/tracker/cli.js --limit 50            # 检查 50 个到期的系列
node --no-warnings server/tracker/cli.js --series egu-earth --dry-run
```

## 关于几个外部平台的说明

- **Google Scholar** 没有开放接口，也禁止抓取。所以学者填写 Scholar 链接用于展示，学术指标从 [OpenAlex](https://openalex.org)（收录 2.5 亿篇论文，数据开放）导入
- **Facebook / Instagram**：Facebook 只向应用提供“也授权了同一应用”的好友，Instagram 已于 2024 年底关闭个人账号接口，因此无法导入好友列表。目前支持关联主页链接和一键分享，以后可以加“用 Facebook 登录”（需要在 Meta 开发者后台申请应用）
- **影响因子**是期刊指标，不是个人指标；个人影响力用总被引、h 指数、i10 指数衡量

## 本地运行

需要 Node.js 22.13 或更高版本（使用内置 SQLite，无需安装任何依赖）。

```bash
npm start            # http://localhost:3000
npm run demo         # 先写入示例数据（8 位虚构的示例学者，密码 demo12345）再启动
npm test             # 运行接口测试
```

示例学者和学校都是虚构的，页面上带“示例账号”标记。**不要在正式环境运行 `npm run demo`。**

## 更新会议数据

```bash
pip install pyyaml
python3 scripts/build_data.py      # 从 CCF Deadlines 和 data/manual.yml 生成 data/conferences.json
python3 scripts/fetch_images.py    # 读取各会议官网的宣传图
python3 scripts/build_data.py      # 把图片写进会议数据
```

GitHub Actions 每周一自动执行以上步骤并提交。其他学科的会议加在 `data/manual.yml`，格式见文件开头；网站上的“提交会议”按钮会打开 GitHub Issue 表单。

## 部署

**正式上线请看 [DEPLOY.md](DEPLOY.md)**：在阿里云吉隆坡服务器上运行 `deploy/setup.sh`，自动完成 Node.js、HTTPS 证书、开机自启、防火墙、每日加密备份和每周数据更新。

以下是 Docker 方式（可选）：

这是一个带后端的网站（账号、聊天需要服务器），不能放在 GitHub Pages 上。任何能跑 Node 22 的服务器都可以：

```bash
docker build -t confeine .
docker run -d -p 3000:3000 -v confeine-data:/data \
  -e PUBLIC_URL=https://你的域名 -e COOKIE_SECURE=1 confeine
```

| 环境变量 | 作用 |
| --- | --- |
| `PORT` | 端口，默认 3000 |
| `DATA_DIR` | 数据库和上传文件目录，默认 `./var`，务必持久化并备份 |
| `PUBLIC_URL` | 网站地址，用于验证邮件里的链接 |
| `COOKIE_SECURE=1` | 使用 HTTPS 时开启 |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM` | 发信服务（SMTP，见 `server/mailer.js`）：工作邮箱验证邮件，以及邀请、好友请求、关系确认、照片标记的邮件提醒。端口默认 465（全程加密）；587 会自动升级 STARTTLS。不配置时不发任何邮件，网站照常运行 |
| `MAIL_WEBHOOK_URL` / `MAIL_WEBHOOK_TOKEN` | 不用 SMTP 时的另一种发信方式：一个接收 JSON 的接口 |
| `EMAIL_DELAY_MINUTES` / `EMAIL_GAP_HOURS` | 邮件提醒先等多久再发（默认 15 分钟，期间在网站上处理了就不发），以及同一个人两封提醒之间至少隔多久（默认 6 小时，期间的提醒合并成一封） |
| `ADMIN_EMAILS` | 管理员的登录邮箱（逗号分隔），这些账号可以进入数据中心 |
| `COACHING_EMAIL` | 会议页“预约投稿咨询”发到哪个邮箱（逗号分隔）；不设置时发给 `ADMIN_EMAILS`。需要先配置邮件服务 |
| `FEEDBACK_EMAIL` | 用户“意见反馈”发到哪个邮箱（逗号分隔）；不设置时发给 `ADMIN_EMAILS`。需要先配置邮件服务 |
| `CONTACT_EMAIL` | “关于我们”“帮助与支持”、用户协议和隐私政策里公开显示的客服邮箱，默认 `support@confeine.com`（需先按 DEPLOY.md“开通客服邮箱”设置转发）；设为 `off` 则只显示意见反馈表单 |
| `ADMIN_PATH` | 数据中心（后台）的网址，默认 `/admin`。建议改成只有你知道的地址，比如 `/ops-7f3k` |
| `TRACKER` | `1` 开启、`0` 关闭自动追踪；正式环境（`NODE_ENV=production`）默认开启，每小时检查一批 |
| `TRACKER_BROWSER=1` | 追踪时对“能打开但内容靠脚本显示”的官网用模拟浏览器再读一次（需要 `npm install playwright && npx playwright install chromium`，或用 `BROWSER_PATH` 指向已有的 Chromium）。只用于正常可访问的页面，不会绕过拦截程序访问的网站 |
| `TRUST_PROXY=1` | 部署在反向代理（Caddy、Nginx）后面时开启，用访客真实 IP 计算访问频率 |
| `IMAGE_PROXY=0` | 关闭图片代理（默认开启：由服务器转发并缓存会议宣传图，国内访问更稳定） |

前面放一个 HTTPS 反向代理（如 Nginx、Caddy）。如果用 Nginx，`/api/stream` 需要关闭缓冲（服务器已发送 `X-Accel-Buffering: no`）。

**在中国大陆上线**还需要：服务器备案（ICP），以及有聊天、用户发布内容功能的网站需要办理相关许可、实名认证和内容审核。建议上线前咨询专业人士。

## 目录

```
server/index.js         接口、实时消息、静态文件、图片代理
server/db.js            数据库结构（SQLite）
server/similarity.js    研究相似度
server/mailer.js        邮件发送
assets/                 前端（原生 JS，无需构建）：core / home / pages / app / style
data/conferences.json   生成的会议数据（不要手改）
data/images.json        会议宣传图
data/manual.yml         手工收录的会议
scripts/                数据脚本和示例数据
scripts/build_app.js    生成手机 App 页面（见 APP.md）
ios/ android/           iOS 和安卓原生项目（Capacitor）
tests/                  接口测试
```

上架 App Store 和 Google Play 的完整步骤见 [APP.md](APP.md)。

## 数据来源

- 会议：[CCF Deadlines](https://github.com/ccfddl/ccf-deadlines)（MIT 协议），目前以计算机科学为主；其他学科由社区提交
- 学术指标：[OpenAlex](https://openalex.org)（CC0）
- 宣传图：各会议官网公开的分享图，图片链接回官网
- 城市照片：会议官网没有宣传图时，用举办城市的照片（[Wikimedia Commons](https://commons.wikimedia.org)，CC 授权或公有领域），会议页面注明作者和授权（`scripts/fetch_city_images.js` → `data/city_images.json`）
