# Confeine 上线手册

从买服务器到网站上线，大约 1 小时。全程只需要复制粘贴命令。

## 0. 准备

- 域名 `confeine.com` 已在阿里云注册，并已完成**实名认证**（控制台 → 域名 → 域名列表，状态显示“正常”）
- 代码在 GitHub 仓库的默认分支 `claude/laughing-hamilton-dx2cld`（运行脚本时在前面加 `BRANCH=分支名` 可指定其他分支）

## 1. 买服务器（阿里云国际站或中国站均可）

1. 产品选 **云服务器 ECS** 或 **轻量应用服务器**
2. **地域选「马来西亚（吉隆坡）」**（或新加坡）。不要选中国大陆地域，否则需要 ICP 备案
3. 配置：2 核 CPU、2 GB 内存以上，系统盘 40 GB
4. 镜像：**Ubuntu 24.04**（22.04 也可以）
5. 系统盘勾选 **加密**（云盘加密，数据在硬盘上是加密存储的）
6. 安全组 / 防火墙放行端口：**22、80、443**
7. 记下服务器的 **公网 IP**，设置 root 密码或 SSH 密钥

## 2. 域名指向服务器

阿里云控制台 → **云解析 DNS** → `confeine.com` → 添加记录：

| 记录类型 | 主机记录 | 记录值 |
|---|---|---|
| A | `@` | 服务器公网 IP |
| A | `www` | 服务器公网 IP |

一般几分钟内生效。

## 3. 运行一键安装脚本

1. 登录服务器：`ssh root@服务器IP`（Windows 可用 PowerShell 或阿里云网页上的“远程连接”）
2. 在 GitHub 网页上打开仓库里的 `deploy/setup.sh`，点“Raw”，全选复制
3. 在服务器上输入 `nano setup.sh`，粘贴，按 `Ctrl+O` 回车保存，`Ctrl+X` 退出
4. 运行（把邮箱换成你自己的，这个邮箱就是管理员账号）：

```bash
sudo bash setup.sh confeine.com 你的邮箱@example.com
```

5. **第一次运行**时，脚本会显示一段以 `ssh-ed25519` 开头的公钥，并提示添加“部署密钥”：
   - GitHub 打开仓库 → **Settings → Deploy keys → Add deploy key**
   - Title 随便填（如 `confeine-server`），Key 粘贴那段公钥，**不要**勾选 “Allow write access”
   - 保存后，在服务器上**再运行一次同样的命令**

6. 运行成功后会显示：
   - 网站地址：`https://confeine.com`
   - **数据中心（后台）地址**：`https://confeine.com/ops-xxxxxxxx`（随机生成，只有你知道，请保存好）

## 4. 上线后的第一件事

1. 打开 `https://confeine.com`，用第 3 步填写的管理员邮箱**注册**账号
2. 打开数据中心地址，用这个账号登录
3. **保存备份密码**：在服务器上运行 `sudo cat /etc/confeine.env`，把 `BACKUP_PASSPHRASE=` 后面的内容存进你的密码管理器。没有它，备份无法打开
4. 正式上线前，请律师审阅 `#/terms`（用户协议）和 `#/privacy`（隐私政策），把其中方括号里的公司名称、地址和适用法律补全

## 上线检查

在服务器上运行下面的命令，会列出哪些设置已填写、哪些还缺（不会显示密码等内容）：

```bash
sudo bash /opt/confeine/deploy/check.sh
```

标 ✗ 的是正式宣传前必须补上的：最重要的是**发信服务（SMTP）**。没有它，用户忘记密码时无法通过邮件重置（页面会提示联系 support@confeine.com），各种提醒邮件也不会发出。

## 日常操作

| 要做的事 | 命令（在服务器上） |
|---|---|
| 更新到 GitHub 上的最新代码 | `sudo bash /opt/confeine/deploy/update.sh` |
| 查看运行日志 | `journalctl -u confeine -f` |
| 重启网站 | `sudo systemctl restart confeine` |
| 修改设置（管理员邮箱、后台地址等） | `sudo nano /etc/confeine.env`，改完重启 |
| 立即备份一次 | `sudo confeine-backup` |
| 查看备份 | `ls -lh /var/backups/confeine` |
| 批量导入会议（先看会加多少：加 `--dry-run`） | `sudo bash /opt/confeine/deploy/import-conferences.sh` |

### 批量导入会议

`import-conferences.sh` 从公开来源补充会议，**不会直接上线**：

- **INSPIRE-HEP**（CC0 公开数据）：全球即将举办的物理会议，进入数据中心“审核队列”，来源标为 INSPIRE-HEP。
- **学会旗舰会议清单**（`data/import/series.json`，约 200 个，13 个领域）：加为“会议系列”交给追踪器。追踪器读官网找到日期和投稿截止后，作为“发现新届次”进入审核队列。
- **人工核对过的届次清单**（`data/import/editions-*.json`，可选）：进入审核队列。

审核队列上方可以按来源筛选，选中一个来源后可“全部通过”。没有简称的条目要逐条补上再通过。已拒绝的条目以后不会再导入。

## 自动运行的任务

- **会议追踪**：每小时检查一批会议官网；每 6 小时读取一批学会会议日历，发现新会议
- **数据更新**：每周一更新开放数据中的会议，并把 INSPIRE-HEP 新出现的物理会议放进审核队列
- **备份**：每天凌晨 3 点做一次加密备份，保留 14 天。建议定期把 `/var/backups/confeine` 下载到你自己的电脑或阿里云 OSS

## 上线前删除测试用户（一次性）

```bash
sudo bash /opt/confeine/deploy/remove-demo-data.sh             # 第一步：只列清单，什么都不改
sudo bash /opt/confeine/deploy/remove-demo-data.sh --confirm   # 第二步：核对清单后真正删除（先自动备份数据库，删完重启网站）
```

只删除 @confeine-demo.invalid 的测试账号和它们产生的所有内容（帖子、消息、约见、照片、讲稿、演示日程等）。保留 Gong Jiankun 的账号（找不到或找到多个就停止，用 `--keep-id 编号` 指定）、管理员账号、所有其他真实账号和全部会议（含 ICMET 2026 日程）。清单里“看起来像测试账号”的只列出不删；确认要删的用 `--also-delete 编号,编号` 加上。删除前的数据库备份在 `/var/lib/confeine/backups/before-test-data-removal-时间.db`，要撤销就停服务、把它复制回 `/var/lib/confeine/confeine.db`、再启动。

## 恢复备份

```bash
sudo systemctl stop confeine
cd /tmp && sudo bash -c 'set -a; . /etc/confeine.env; openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in /var/backups/confeine/文件名.tar.enc -pass env:BACKUP_PASSPHRASE | tar -xz'
sudo cp /tmp/confeine.db /var/lib/confeine/confeine.db && sudo cp -r /tmp/uploads /var/lib/confeine/
sudo chown -R confeine:confeine /var/lib/confeine && sudo systemctl start confeine
```

## 开通邮件

网站用 SMTP 发信，任何发信服务都可以（阿里云邮件推送 DirectMail、Amazon SES、SendGrid、Resend 等）。

1. 在发信服务里添加发信域名（建议用子域名，如 `mail.confeine.com`），按它的提示在域名解析里加 SPF、DKIM（最好再加 DMARC）记录，等验证通过。
2. 建一个发信地址（如 `notify@mail.confeine.com`），设置 SMTP 密码。
3. 在服务器上编辑 `sudo nano /etc/confeine.env`，加上（服务器地址和端口以发信服务控制台显示的为准）：

   ```
   SMTP_HOST=smtpdm-ap-southeast-1.aliyun.com
   SMTP_PORT=465
   SMTP_USER=notify@mail.confeine.com
   SMTP_PASS=你在发信服务里设置的 SMTP 密码
   MAIL_FROM=Confeine <notify@mail.confeine.com>
   ```

4. `sudo systemctl restart confeine`。在个人设置里给自己的工作邮箱点“发送验证邮件”，收到就说明配置好了；`journalctl -u confeine | grep -i mail` 可以看发信错误。

邮件提醒的规则：有人邀请参会、加好友、请你确认关系（含学术谱系认领）或在照片里标记你，先等 15 分钟（`EMAIL_DELAY_MINUTES`），期间在网站上处理了就不发；同一个人至少隔 6 小时（`EMAIL_GAP_HOURS`）才收下一封，中间的提醒合并成一封。每封邮件都有按类型退订和全部退订的链接，个人设置里也能开关。

## 开通客服邮箱 support@confeine.com

网站的“关于我们”“帮助与支持”、用户协议和隐私政策都写着 `support@confeine.com`。这个邮箱不需要单独开通邮箱服务，用域名的免费邮件转发，转到您平时用的邮箱即可。上线宣传前请先设置好，否则用户发来的邮件会被退回。

- **域名用 Cloudflare 解析时**：Cloudflare 控制台 → 域名 confeine.com → Email → Email Routing → 开启，按提示自动添加 MX 和 TXT 记录；在 Destination addresses 里添加并验证您自己的邮箱；在 Routing rules 里新建 `support@confeine.com` → 转发到该邮箱。
- **用阿里云或其他注册商解析时**：在注册商的“邮件转发 / Email Forwarding”里添加 `support` → 您的邮箱（多数注册商免费）。没有这个功能的话，可以把域名的 DNS 交给 Cloudflare（免费）再按上面操作。
- 设置好后，从另一个邮箱给 `support@confeine.com` 发一封测试邮件，确认能收到。
- 回复用户时，如果希望对方看到的发件人也是 support@confeine.com：Gmail → 设置 → 账号和导入 → “用这个地址发送邮件”，SMTP 填上面“开通邮件”里发信服务的账号（可选）。
- 想换成别的地址，在 `/etc/confeine.env` 加 `CONTACT_EMAIL=新地址` 后重启；设为 `off` 则页面只显示意见反馈表单。
- 用户在网站上提交的“意见反馈”另外会出现在数据中心“用户反馈”标签，配置好发信后也会发到 `ADMIN_EMAILS`（或 `FEEDBACK_EMAIL`）。

## 可选功能

- **自动识别（主办方上传会议材料 → 预填登记表、纸质日程照片 → 日程、发票收据 → 金额日期）**：在 `/etc/confeine.env` 加 `ANTHROPIC_API_KEY=你的密钥`（在 console.anthropic.com 创建；可选 `AI_MODEL`，默认 `claude-opus-5-5`），然后重启。不设置时网站照常运行：主办方直接填写表格，上传日程的入口不显示，文件需要手动填写金额。上传的文件只发给识别服务读取，不用于其他用途
- **学者付费咨询的在线收付款（Stripe Connect）**：在 `/etc/confeine.env` 加 `STRIPE_SECRET_KEY=sk_live_…`，并在 Stripe 后台开通 Connect（Express 账户），添加 Webhook 指向 `https://你的域名/api/pay/stripe/webhook`（事件：`checkout.session.completed`、`checkout.session.async_payment_succeeded`、`account.updated`），把签名密钥填为 `STRIPE_WEBHOOK_SECRET=whsec_…`，再设置 `PUBLIC_URL`，重启。不设置时：客户点付款后由数据中心“付费咨询”标签手动确认银行转账到账、手动标记已向专家转账。服务费分段在 `data/consult.json`，改完重启生效。

- **发邮件（忘记密码、工作邮箱验证 + 邀请/好友/关系确认/照片标记/截稿的邮件提醒）**：见下面“开通邮件”。不开通时网站照常运行，只是不发邮件
- **模拟浏览器读取官网**：`cd /opt/confeine && sudo -u confeine npm install playwright && sudo -u confeine npx playwright install chromium`，然后在设置里加 `TRACKER_BROWSER=1` 并重启（会多占约 300 MB 内存）
