# Confeine 上线手册

从买服务器到网站上线，大约 1 小时。全程只需要复制粘贴命令。

## 0. 准备

- 域名 `confeine.com` 已在阿里云注册，并已完成**实名认证**（控制台 → 域名 → 域名列表，状态显示“正常”）
- 代码已经合并到 GitHub 仓库的 `main` 分支（如果还在 `claude/...` 分支，运行脚本时在前面加 `BRANCH=分支名`）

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

## 日常操作

| 要做的事 | 命令（在服务器上） |
|---|---|
| 更新到 GitHub 上的最新代码 | `sudo bash /opt/confeine/deploy/update.sh` |
| 查看运行日志 | `journalctl -u confeine -f` |
| 重启网站 | `sudo systemctl restart confeine` |
| 修改设置（管理员邮箱、后台地址等） | `sudo nano /etc/confeine.env`，改完重启 |
| 立即备份一次 | `sudo confeine-backup` |
| 查看备份 | `ls -lh /var/backups/confeine` |

## 自动运行的任务

- **会议追踪**：每小时检查一批会议官网；每 6 小时读取一批学会会议日历，发现新会议
- **数据更新**：每周一更新开放数据中的会议
- **备份**：每天凌晨 3 点做一次加密备份，保留 14 天。建议定期把 `/var/backups/confeine` 下载到你自己的电脑或阿里云 OSS

## 恢复备份

```bash
sudo systemctl stop confeine
cd /tmp && sudo bash -c 'set -a; . /etc/confeine.env; openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in /var/backups/confeine/文件名.tar.enc -pass env:BACKUP_PASSPHRASE | tar -xz'
sudo cp /tmp/confeine.db /var/lib/confeine/confeine.db && sudo cp -r /tmp/uploads /var/lib/confeine/
sudo chown -R confeine:confeine /var/lib/confeine && sudo systemctl start confeine
```

## 可选功能

- **工作邮箱验证邮件**：需要一个发信服务（如阿里云邮件推送 DirectMail、SendGrid、Resend），在 `/etc/confeine.env` 中设置 `MAIL_WEBHOOK_URL`，见 `server/mailer.js`
- **模拟浏览器读取官网**：`cd /opt/confeine && sudo -u confeine npm install playwright && sudo -u confeine npx playwright install chromium`，然后在设置里加 `TRACKER_BROWSER=1` 并重启（会多占约 300 MB 内存）
