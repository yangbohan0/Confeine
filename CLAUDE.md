# Confeine：给 Claude 的项目说明

Confeine（confeine.com）是给学者用的学术会议社区：查全球学术会议（按国家、领域、月份），看同行去哪，加好友，结伴参会，聊天，学者影响力排行。一人公司项目，面向国际市场，主要不在中国大陆。种子用户来自马来亚大学和博特拉大学。

## 和用户合作的约定

- **一律用简体中文回复用户**，代码、注释、提交信息用英文。
- 商定好的下一步直接做完，不要每步都问；只有花钱、命名、账号、法律、产品方向这类事情才停下来问。
- **后台（数据中心）必须和公开网站完全分开**：后台页面在 `admin.html` + `assets/admin*.js`，地址是随机的 `ADMIN_PATH`；公开页面和 App 里不能出现任何后台入口或后台代码（`scripts/build_app.js` 会把它们排除）。
- **不做人脸识别**（用户已决定）。照片里的人靠"标记 + 本人确认"。
- 涉及别人的信息一律"对方确认后才公开"：照片标记、好友关系标注（导师/学生等）都是这个模式，新功能照此设计。
- 不依赖别人的会议 API 或聚合站：会议数据由我们自己的登记库 + 爬取官网的追踪器维护，完整数据库不对外开放。
- 改完要跑测试（`npm test`），能在浏览器里走一遍的就用 Playwright 走一遍，再提交推送。

## 技术栈

- Node.js ≥ 22.13，零依赖服务器（`node:http`、`node:sqlite`），前端是原生 JS 单页应用（hash 路由），不需要构建。
- 数据库：SQLite（`DATA_DIR/confeine.db`），表结构在 `server/db.js`（用户、社交）和 `server/registry.js`（会议登记库）。新表直接加 `CREATE TABLE IF NOT EXISTS`；给旧表加列用 `db.js` 里的迁移列表。
- 实时消息：SSE（`/api/stream`）。手机推送：`server/push.js`（FCM + APNs，无依赖）。
- 手机 App：Capacitor 8（`ios/`、`android/`），App 内容由 `scripts/build_app.js` 生成到 `app-web/`。

## 目录

```
server/index.js        所有接口、实时消息、静态文件、图片代理（createApp）
server/db.js           用户与社交表：users, sessions, attendance, groups, messages,
                       photos, photo_tags, friends, invites, blocks, reports, devices …
server/registry.js     会议登记库：series（会议系列）/ editions（每届）/ 追踪记录 / 审核队列
server/search.js       服务器端搜索、分页、筛选、热度和"附近"推荐
server/tracker/        自有追踪器：抓官网（遵守 robots.txt）、抽取日期地点和投稿截止、发现新会议（没有届次的系列也会去找）
server/importer/       批量导入：INSPIRE-HEP（CC0）+ data/import/series.json 学会会议系列 + editions-*.json，一律进审核队列（可按来源批量通过）
server/cityphoto.js    官网没有宣传图时，用举办城市照片（data/city_images.json）
server/profilefill.js  注册/设置时按 ORCID 或学校主页自动填资料（ORCID 公开接口 + OpenAlex，主页只读公网地址、遵守 robots.txt）
server/forum.js        会议讨论区（Discuss）：报告帖/综合帖、回复、点赞、@提及、讲稿上传、报告人确认、通知
server/deadlines.js    投稿截止：截稿日历、关注会议/方向、提前 N 天提醒（消息页 + 邮件 + 推送）、私人日历订阅 /cal/<token>.ics
server/travel.js       出行准备：签证官网入口与时间线、预算估算、住宿搜索链接（数据在 data/travel.json，手工维护的粗略参考值）
server/onsite.js       会中工具：会议日程（talks）、我的日程/提醒/变更通知、在场与约见（presence/meetings）、电子名片（card_contacts）
server/analytics.js    运营看板的自有统计：访客（每日轮换盐的哈希，只存每日汇总，无 Cookie）、来源、锁定功能点击→注册、日活；/api/t 收集，/api/admin/analytics 汇总（排除测试账号和管理员）
server/organizers.js   主办方登记会议：#/submit 默认先上传材料（PDF/Word/PowerPoint/图片/文字）或填官网，AI（ai.readConference）整理成预填表格供核对，材料私存并随提交给审核人员（submission_docs）；没有 ANTHROPIC_API_KEY 时直接显示表格（?manual=1 也可手填）；新会议/信息更新都进数据中心“会议提交”审核（改动对比）、会议简介/会场/征稿/注册链接（conf_details）、主办方身份（conf_managers）、随附日程按标题合并（保留收藏并通知变更）
server/records.js      参会档案：报告认领（姓名一致且账号已验证自动确认，否则数据中心审核）、纸质日程拍照识别后由参会者发布（标“参会者整理”，数据中心可核实或撤下）、报销文件（私有，AI 读金额日期，ZIP 导出含费用清单）、笔记/文献线索/合作灵感与跟进提醒
server/industry.js     企业合作：机构账号（营业执照人工认证、paid_until 付费期和每月邀请配额由数据中心手工设置，尚未接支付）、学者自愿开放合作意向、合作邀请（接受后才能私信并看到工作邮箱）；机构不进学者列表，不能加好友或直接私信
server/features.js     站点开关与月活里程碑：enterprise 开关（企业机构 + 付费咨询，默认关闭；关闭时相关页面、入口、费用说明全部隐藏，接口返回 404，数据中心“运营看板”一键开放）；月活学者里程碑（默认 500 / 1000，可在看板调整，首次达到时邮件通知 ADMIN_EMAILS）
server/ai.js           调 Claude 读日程/收据/主办方会议材料；server/officedoc.js 读 .docx/.pptx 文字（ANTHROPIC_API_KEY，没有就关闭）；server/zip.js 无压缩 ZIP
server/feedback.js     意见反馈：#/feedback（访客也可提交，可附截图，自动附带页面/浏览器/屏幕信息），截图私存 DATA_DIR/private/feedback，数据中心“用户反馈”标签处理，邮件发 FEEDBACK_EMAIL / ADMIN_EMAILS
assets/about.js        关于我们 #/about（英文为主，附中文；不提企业/付费功能）和意见反馈页 #/feedback；公开客服邮箱默认 support@confeine.com（Alex 2026-12-02 定，靠域名邮件转发，见 DEPLOY.md），CONTACT_EMAIL 可改，=off 只显示反馈表单；用户协议/隐私政策也用它
server/seo.js          搜索引擎与分享预览：真实网址 /conferences/<id>（schema.org Event）、/conferences/country/<国家>、/conferences/field/<领域>[/<方向>]、/deadlines、sitemap.xml、robots.txt；服务器把 index.html 填好标题/描述/canonical/Open Graph 和纯 HTML 内容，浏览器再照常启动（core.js CN.pathRoute）；只用公开会议数据，学者主页、名单、照片一律不进搜索引擎；静态文件加 ?v= 版本号长期缓存
server/similarity.js   研究方向相似度；server/moderation.js 内容过滤；server/mailer.js 邮件
assets/core.js         公共：多语言 L()、API、SSE、封面图、领域两级菜单 CN.fieldPicker
assets/i18n/<code>.json 界面翻译（繁中、西、法、德、葡、意、俄、土、阿拉伯、日、韩、马来、印尼、越、泰；按英文原文做键，机器翻译待母语审阅）。代码里照旧写 L("中文", "English")，带变量用 L("还剩 {n} 天", "{n} days left", { n })，计数用 CN.Lp(n, "{n} 天", "{n} day", "{n} days")，不要用字符串拼接；新增文字后运行 node scripts/i18n.js check / missing <code> 补翻译。右上角地球图标选语言（?lang=de 也可），阿拉伯语从右到左（CSS 用 margin-inline 等逻辑属性）；后台只有中英文；用户协议/隐私政策在其他语言下显示英文并注明以英文为准
assets/home.js         首页会议墙；assets/pages.js 其他页面（会议、学者、主页、消息、好友、邀请…）
assets/forum.js        讨论区前端：CN.forum(box, confId) 可嵌入任意页面；#/discuss/<confId>、#/topic/<id>
assets/onsite.js       会议页"日程""约见"两栏、名片页 #/card（视图可单独挂载给 App 用）
assets/app.js          路由、导航、角标、手机浏览器底部标签栏（CN.phoneWeb()，body.m-web，≤640px 且不是 App）；assets/mobile.js 仅 App 使用（推送、返回键）
assets/welcome.js      注册后引导 #/welcome（选研究方向 → 关注推荐会议 → 导师/同行 → 功能一览，可跳过；users.onboarding 标记；首页“为您推荐”用 /api/me/recommended）
assets/deadlines.js    截稿日历页 #/deadlines（列表 + 月历、我的提醒、同步到 Google/Apple/Outlook 日历）
assets/trip.js         会议页“出行准备”：签证与邀请函申请邮件、预算（会场周边酒店价格区间，粗略估算）、选出发国家后地图显示会场位置与距离、住宿搜索链接（合住功能已于 2026-12-02 按 Alex 决定去掉，room_shares 表保留不用）
assets/submit.js       主办方介绍页 #/organizers、登记/更新表单 #/submit（?conf=<id> 更新已收录会议，?sid=<n> 修改待审提交）
assets/coaching.js     会议概览底部“投稿辅导”板块和咨询表单（存 coaching_requests，数据中心“投稿咨询”处理，邮件发 COACHING_EMAIL / ADMIN_EMAILS）
assets/records.js      会议页“我的档案”标签 ?tab=record、日程里的“这是我的报告”和纸质日程上传、#/records 档案总览、主页“会议报告”
server/consult.js      学者付费咨询：学者自愿开通（简介、自定服务与价格：按小时/固定/项目报价、条款含遵守学校校外工作规定、收款）、公开预约页 #/expert/<slug>（短链 /x/<slug>，三种样式 profile/menu/letter）、预约→专家接受定价→客户付款托管→专家标记完成→客户确认或 7 天自动放款；争议由数据中心放款或退款；服务费分段累退（data/consult.json）
server/payments.js     Stripe Connect（Checkout 收款、Express 账户收款设置、transfer 放款、退款、Webhook 验签），没有 STRIPE_SECRET_KEY 时改为银行转账+数据中心手工确认
assets/consult.js      #/expert/<slug> 预约页、#/consulting 学者开通（?setup=1，分 4 步：简介、服务与价格、条款、收款与发布；Alex 2026-12-02 选定分步）与管理、#/consults 客户预约与详情（?doc=invoice 收据 / ?doc=record 学校申报记录单）
assets/admin-consult.js 数据中心“付费咨询”标签
assets/industry.js     #/industry 企业合作介绍、#/org 机构账号（申请/认证/找专家/发邀请）、#/collab 学者合作意向与收到的邀请
assets/admin-industry.js 数据中心“报告认领”“企业机构”标签
assets/admin-analytics.js 数据中心“运营看板”标签（注册、日活/周活/月活、访客转化、关注最多的会议、来源、投稿咨询、邮件订阅）
assets/legal.js        用户协议、隐私政策、帮助页（草稿，方括号处待公司注册后补全）
data/                  conferences.json（生成，勿手改）、curated/*.yml、manual.yml、images.json、
                       city_images.json、blocklist.json（掠夺性会议）、moderation.json
scripts/               build_data.py、fetch_images.py、fetch_city_images.js、demo_data.js（测试数据：add/remove/status）、demo/（示例照片和讲稿）、
                       build_app.js、store_shots.js、version.js、brand_assets.js（logo 全套文件：网页图标、分享图、App 图标和启动画面，一处修改全部重新生成；网页顶部的 logo 在 core.js 的 CN.brandMark / CN.brandWord）
deploy/                setup.sh（一键安装）、update.sh（更新）、backup.sh、refresh-data.sh（每周）
tests/                 node --test：api / friends / extract / tracker / push / imgproxy / profilefill / trip
DEPLOY.md              服务器上线手册（中文）    APP.md  上架 App Store / Google Play 手册（中文）
```

## 常用命令

```bash
npm test                         # 全部测试（不需要联网）
npm run demo                     # 本地带测试数据启动（38 位虚构学者，主账号 aina@confeine-demo.invalid，密码 demo12345）
node --no-warnings scripts/demo_data.js remove   # 删除全部测试数据（正式服务器用 deploy/demo-data.sh add|remove|status）
node --no-warnings scripts/remove_test_data.js   # 上线清理：默认只列清单；--confirm 先备份再删测试账号（保留 Gong Jiankun、管理员、真实用户、全部会议；服务器用 deploy/remove-demo-data.sh）
npm start                        # 启动（PORT、DATA_DIR、ADMIN_EMAILS、ADMIN_PATH 等见 README）
python3 scripts/build_data.py    # 重新生成 data/conferences.json
node --no-warnings scripts/fetch_city_images.js   # 补城市照片
node server/tracker/cli.js --dry-run              # 试跑追踪器
node server/importer/cli.js --source all --dry-run   # 试跑批量导入（正式服务器用 deploy/import-conferences.sh）
npm run app:sync / app:ios / app:android          # 打包 App（iOS 需要 Mac）
npm run app:shots / app:version 1.0.1             # 商店截图 / 改版本号
```

## 部署现状（2026-11-29）

- 正式网站已上线：**谷歌云** Compute Engine 虚拟机 `confeine`（新加坡 asia-southeast1-a，外网 IP 34.2.153.194），Ubuntu + Caddy + systemd，代码在 `/opt/confeine`，数据在 `/var/lib/confeine`，每晚加密备份。域名和 DNS 在阿里云（confeine.com 的 A 记录指向上述 IP）。登录服务器：谷歌云控制台 → 虚拟机实例 → confeine → SSH（网页版命令窗口）；密钥等设置在 `/etc/confeine.env`。
- 服务器跟踪的分支是 `claude/laughing-hamilton-dx2cld`（目前仓库唯一的分支，也是默认分支）。
- 更新正式网站：在服务器上运行 `sudo bash /opt/confeine/deploy/update.sh`（会跟随服务器当前所在的分支）。开发环境连不上服务器，更新要用户或 Codex 在服务器上执行。
- 测试数据：`scripts/demo_data.js` 围绕今天前后的真实会议生成全功能数据（账号都是 @confeine-demo.invalid、is_demo=1、不发邮件），有真实用户的库必须加 --live；update.sh 不会运行它。
- 推送通知、工作邮箱验证的邮件服务都还没配置（缺 Firebase / APNs 密钥和邮件服务）。

## 已完成的主要功能

会议墙（全学科 14 个领域 / 84 个细分方向，服务器端搜索、分页、热度、附近）、会议详情（概览讲会议本身：简介、关键信息、重要日期、日程预览；出行准备是单独的标签 ?tab=trip；报名"我会参加"自动包含"感兴趣"、结伴小组、讨论区 Discuss（每个报告一个帖：报告人确认、讲稿、提问回答、@提及、点赞，新回复进“消息”和邮件提醒；实时聊天作为其中一个标签）、现场相册）、照片标记（本人确认）、好友与关系标注（名字旁的标签，对方确认后生效；拉黑即解除）、学术谱系 `#/tree/<id>`（导师/学生一层一层查看、学生按届（入学年份+学位）分组、同门、未注册导师/学生占位可认领（添加人确认）、会议页显示师门并可一键邀请；个人设置可隐藏导师或学生；注册时可选填导师和届次，注册后 `#/suggest` 推荐导师、同届同学和同门）、邀请参会（站内搜人、好友勾选、站外链接 `/j/<token>`，接受后自动成组）、私信与群聊、学者主页（OpenAlex 指标、相似度、共同参会、合照）、会前出行准备（签证官网入口和时间线、邀请函申请邮件草稿（我们不出具邀请函，护照号不上传）、可改的预算估算（住宿按会场周边中档酒店价格区间估算）、选出发国家后用 OpenStreetMap 地图显示会场位置、距离和大致飞行时间、住宿搜索链接；不提供拼房/合住，参会者自行私聊）、截稿日历（"我关注的"只含点了铃铛关注、要参加或感兴趣的会议；订阅的方向只发每周汇总，不进日历；默认提前 7 天和 1 天提醒；投稿开放日当天也提醒（后台录入"投稿开放"日期）；订阅方向有新会议时每日汇总发邮件（注册时的研究方向自动订阅，可取消）；会议页把投稿截止和会议举行日期分开显示；后台每届可填摘要/论文/录用通知/终稿/注册截止；正式服务器需设置 PUBLIC_URL 才能生成正确的日历链接）、排行榜、举报/拉黑/内容过滤/注销账号、会议投稿与审核、自有追踪器与发现、后台数据中心、App 外壳与上架资料、手机网页版（≤640px：底部五个标签 会议·截稿·学者·消息·我；首页是紧凑会议列表 + 快捷筛选 + 底部弹出筛选面板；“我”是分组菜单，设置拆成 #/me?part=profile/import/contact/email/lineage/privacy 小页面；学者列表紧凑；会议页顶部是窄图片条 + 白底标题和两行按钮）、会中工具（会议页 ?tab=schedule 日程与我的日程、开始前提醒、换会场/改时间推送；?tab=people 在场学者与约见；#/card 电子名片，现场二维码每 10 分钟更换、扫码互存并加好友，长期链接只保存+好友请求；日程在数据中心"会议日程"录入）。

- 运营看板：数据中心第一个标签 `#/?tab=analytics`，范围 7/30/90 天/1 年。推广链接加 `?ref=名称`（或 utm_source）即可在“访问来源”和“注册来源”里区分渠道。服务器在 Caddy 后面需要 `TRUST_PROXY=1` 才能按真实 IP 去重访客。
- 企业合作与付费咨询目前**未上线**（Alex 2026-12-02 决定先只面向学者宣发）：代码保留，由 `server/features.js` 的 enterprise 开关控制，默认关。前端用 `CN.feature("enterprise")` 判断；新增相关入口或费用文字都要放在这个判断里。
- 账号：忘记密码（#/forgot 发一小时有效的重置链接 → #/reset，需要邮件服务；没配置时提示联系 support@confeine.com）、设置里修改密码；users.lang 记住网站语言，提醒邮件英文用户只发英文、中文用户中文在前。服务器上 `sudo bash /opt/confeine/deploy/check.sh` 列出还缺的设置。
- 访客转化：未登录时官网链接、加入日历、下载讲稿用 `CN.gate(reason)` 显示为带锁的灰色，点开是注册卡片（core.js）；未登录访客只看到参会人数，看不到名单（服务器只返回 counts）。`CN.guest.banner` 控制会议页底部注册条（默认关）。

## 还没做 / 待用户决定

- 用户试用反馈（用户正邀请几位学者试用）。
- App 上架：注册开发者账号（个人还是公司待定）、Firebase/APNs、在 Mac 上打包，见 `APP.md`。
- 用户协议和隐私政策要请律师审阅，并补全公司名称、地址和适用法律。
- 邮件服务（工作邮箱验证、邀请邮件）。
- 未来可选："帮我找照片"的自愿人脸匹配，用户已决定暂不做。
- 商店宣传图美化、Google Play 横幅图。
