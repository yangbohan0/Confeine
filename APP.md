# Confeine App 上架手册（App Store + Google Play）

本文件按顺序列出把 Confeine 上架到苹果和安卓商店的每一步。代码部分已经做好，剩下的主要是**注册账号、在你自己的电脑上打包、填写商店资料**。

> 前提：服务器已按 [DEPLOY.md](DEPLOY.md) 上线，`https://confeine.com` 可以正常访问。App 里的所有数据都来自这台服务器；审核员打开 App 时，服务器必须在线。

---

## 0. 一览表

| 步骤 | 苹果 | 安卓 | 谁来做 |
|---|---|---|---|
| 开发者账号 | Apple Developer Program，每年 99 美元 | Google Play Console，一次性 25 美元 | 你 |
| 推送通知 | APNs 密钥（.p8） | Firebase 项目（FCM） | 你注册，配置方法见下文 |
| 打包工具 | Mac + Xcode（最新版） | Android Studio（Mac/Windows 都行） | 你 |
| 截图 | `npm run app:shots` 自动生成 | 同左 | 已做好 |
| 商店文案、隐私申报 | 见第 6、7 节 | 见第 6、7 节 | 已写好，复制粘贴 |
| 审核测试账号 | 见第 8 节 | 见第 8 节 | 你在正式服务器上注册一个 |
| 测试要求 | TestFlight（可选，建议做） | 个人账号必须：12 人封闭测试满 14 天 | 你 + 你的学者朋友 |

已经准备好的东西：

- App ID / 包名：`com.confeine.app`（两个平台一样）
- 图标、启动页：`resources/` → 已生成到 `ios/` 和 `android/`
- 只上架 iPhone（iPad 上可以以 iPhone 模式运行），所以**不需要准备 iPad 截图**
- 苹果要求的：账号注销、举报、拉黑、内容过滤、用户协议（用户生成内容类 App 的硬性要求）都已经在 App 里
- 苹果隐私清单 `ios/App/App/PrivacyInfo.xcprivacy`、出口合规（`ITSAppUsesNonExemptEncryption = NO`，只用 HTTPS，不需要额外申报）
- 安卓 13+ 的通知权限、目标 API 36（满足 Google Play 当前要求）
- 网址：隐私政策 `https://confeine.com/privacy`，用户协议 `https://confeine.com/terms`，支持页 `https://confeine.com/support`

---

## 1. 注册开发者账号

### 先决定：个人账号还是公司账号？

| | 个人账号 | 公司（组织）账号 |
|---|---|---|
| 商店里显示的开发者名 | 你的真实姓名 | 公司名，例如 "Confeine Sdn. Bhd." |
| 需要的材料 | 身份证件 | 注册公司 + **D-U-N-S 邓白氏编码**（免费申请，约 1–4 周） |
| Google Play 测试要求 | 上架前必须 12 人封闭测试满 14 天 | 不需要 |
| 以后转成公司 | 苹果可以申请转，安卓需要转移 App | — |

**建议**：如果打算在马来西亚注册公司（SSM 注册 Sdn. Bhd.），先注册公司，然后在 [dnb.com/duns](https://www.dnb.com/duns-number/get-a-duns.html) 申请 D-U-N-S，再用公司开两个开发者账号。这样商店显示公司名，学者看了更信任，安卓也不用等 14 天封闭测试。等公司的这段时间，可以先用网站做推广。

如果想尽快上线，用个人账号也完全可以。

### 苹果

1. 用一个专门的 Apple ID（建议 `dev@confeine.com` 之类）在 [developer.apple.com/programs](https://developer.apple.com/programs/enroll/) 注册，开启双重认证。
2. 付 99 美元/年。公司账号需要填 D-U-N-S、公司网站（confeine.com）和公司电话，苹果可能会打电话核实。
3. 审核通过后，在 [App Store Connect](https://appstoreconnect.apple.com) → 协议、税务和银行 中签署免费 App 协议（以后要收费再签付费协议）。

### 谷歌

1. 在 [play.google.com/console](https://play.google.com/console/signup) 注册，付 25 美元。
2. 完成身份验证（个人：证件；组织：D-U-N-S + 公司文件）。
3. 账号里要填一个公开的联系邮箱，建议 `support@confeine.com`。

> 邮箱：商店资料里会用到 `support@confeine.com` 和 `privacy@confeine.com`。在阿里云域名里开通企业邮箱，或者设置转发到你的个人邮箱即可。

---

## 2. 配置推送通知

服务器已经内置了推送功能（私信和小组消息会推送到手机），只差两把"钥匙"。没有配置时 App 照常可用，只是不推送。

### 安卓：Firebase

1. 打开 [console.firebase.google.com](https://console.firebase.google.com)，新建项目 "Confeine"（Google Analytics 可以关掉）。
2. 添加 Android 应用，包名填 `com.confeine.app`，下载 `google-services.json`，放到 **`android/app/google-services.json`**。
3. 项目设置 → 服务账号 → "生成新的私钥"，得到一个 JSON 文件。**这是机密文件，不要放进代码仓库。**
4. 上传到服务器（例如 `/etc/confeine/fcm.json`，权限 600，属主 confeine），在 `/etc/confeine/env` 里加：
   ```
   FCM_SERVICE_ACCOUNT=/etc/confeine/fcm.json
   ```

### 苹果：APNs

1. [developer.apple.com](https://developer.apple.com/account/resources/authkeys/list) → Certificates, IDs & Profiles → Keys → 新建 Key，勾选 **Apple Push Notifications service (APNs)**，下载 `.p8` 文件（**只能下载一次**，要备份好）。记下 Key ID 和你的 Team ID（右上角账号信息里）。
2. Identifiers → 新建 App ID：`com.confeine.app`，勾选 Push Notifications。
3. 把 `.p8` 上传到服务器（例如 `/etc/confeine/apns.p8`，权限 600），在 `/etc/confeine/env` 里加：
   ```
   APNS_KEY_PATH=/etc/confeine/apns.p8
   APNS_KEY_ID=你的KeyID
   APNS_TEAM_ID=你的TeamID
   APNS_BUNDLE_ID=com.confeine.app
   APNS_PRODUCTION=1
   ```
   `APNS_PRODUCTION=1` 用于 TestFlight 和 App Store 版本；只有在 Xcode 里直接连线调试时才去掉它。
4. `sudo systemctl restart confeine`。

---

## 3. 在你的电脑上打包

需要 Node.js 22.13 以上。第一次：

```bash
git clone <仓库地址> confeine && cd confeine
npm install
```

### 每次打包前

```bash
npm run app:version 1.0.0     # 设置版本号；每次上传的构建号自动 +1
```

`app:version` 会同时改 `package.json`、安卓的 `versionCode/versionName` 和 iOS 的版本号与构建号。**商店不接受重复的构建号**，所以每次上传前都要运行一次（不带参数运行可以查看当前版本）。

### iOS（需要 Mac）

```bash
npm run app:ios               # 生成 App 页面 → 同步到 iOS 项目 → 打开 Xcode
```

在 Xcode 里：

1. 左侧选 **App** 项目 → TARGETS 选 **App** → **Signing & Capabilities**：
   - Team 选你的开发者账号，勾选 "Automatically manage signing"
   - 点 **+ Capability**，加 **Push Notifications**（会自动生成 `App.entitlements`）
   - 再加 **Background Modes**，勾选 **Remote notifications**
2. 上方设备选 **Any iOS Device (arm64)**，菜单 **Product → Archive**。
3. 打包完成后在 Organizer 里点 **Distribute App → App Store Connect → Upload**。
4. 几分钟后，构建会出现在 App Store Connect 的 TestFlight 页面。

> 第一次加 Push Notifications 后，`ios/App/App/App.entitlements` 和项目文件会变，记得提交到仓库。

### 安卓

```bash
npm run app:android           # 生成 App 页面 → 同步到安卓项目 → 打开 Android Studio
```

在 Android Studio 里：

1. 确认 `android/app/google-services.json` 已放好（第 2 节）。
2. 菜单 **Build → Generate Signed App Bundle / APK → Android App Bundle**。
3. 第一次会让你新建上传密钥（keystore）。**密钥文件和密码一定要备份**（例如存到密码管理器 + 一个离线 U 盘），丢了就要走 Google 的重置流程。不要放进代码仓库。
4. 选 release，生成 `app-release.aab`。
5. 在 Play Console 上传时，选择让 Google 管理应用签名（Play App Signing，默认就是）。

### 换服务器地址测试

默认 App 连接 `https://confeine.com`。如果想连测试服务器：

```bash
CONFEINE_API=https://staging.confeine.com npm run app:sync
```

---

## 4. 测试

### 苹果 TestFlight（建议）

1. App Store Connect → 我的 App → 新建 App：平台 iOS，名称 Confeine，语言 English (U.S.)，Bundle ID `com.confeine.app`，SKU 填 `confeine-ios`。
2. 构建上传后，在 TestFlight → 内部测试 里加自己（最多 100 人，不需要审核）。
3. 外部测试（发给学者朋友，最多 1 万人）需要先过一次简单的 Beta 审核，一般 1 天内。
4. 手机上装 TestFlight App，用邀请链接安装。

重点测：注册登录、关掉 App 再打开还是登录状态、别人给你发私信时收到推送、点推送直接打开对话、举报/拉黑、注销账号。

### 谷歌封闭测试

**个人开发者账号**（2023 年 11 月以后注册的）上架前必须：

- 建一个**封闭测试**轨道，至少 **12 位测试者**加入，并且**连续 14 天**保持加入状态
- 满足后才能申请正式发布

做法：

1. Play Console → 测试 → 封闭测试 → 创建轨道，上传 `.aab`。
2. 测试者：建一个 Google 群组（例如 confeine-testers@googlegroups.com），把 12 位以上学者朋友的 Gmail 加进去，再把群组加到测试者列表里。建议拉 15–20 人，防止有人中途退出。
3. 把"加入测试"链接发给他们，请他们用安卓手机安装并**14 天内不要退出**，期间偶尔打开用一下。
4. 14 天后，在 Play Console 的"仪表板"里申请正式版访问权限，要回答几个关于测试情况的问题（测试人数、收到的反馈、做了哪些改进）。如实回答即可。

你在马来亚大学和博特拉大学的学者资源正好用在这里，可以顺便收集第一批反馈。

---

## 5. 截图和图形素材

```bash
npm run app:shots
```

自动启动一个带示例数据的临时服务器，用真实的 App 页面截出 24 张图，保存在 `store/screenshots/`：

| 文件夹 | 尺寸 | 用途 |
|---|---|---|
| `iphone-6.9/en/`、`iphone-6.9/zh/` | 1320 × 2868 | App Store：iPhone 6.9 英寸（唯一必需的尺寸，苹果会自动缩放给小屏机型） |
| `android/en/`、`android/zh/` | 1080 × 1920 | Google Play：手机截图 |

每套 6 张：会议墙、会议详情、学者、排行榜、私信、学者主页。截图里的人都是虚构的示例学者（名字带 "Demo"）。

还需要你准备的（可以以后请设计师美化）：

| 素材 | 尺寸 | 来源 |
|---|---|---|
| Google Play 高分辨率图标 | 512 × 512 PNG | `icons/` 或 `resources/icon-only.png` 缩放 |
| Google Play 宣传图（Feature graphic） | 1024 × 500 PNG/JPG | 需要设计：品牌名 + 一句标语 + 会议照片拼贴 |
| App Store 图标 | 1024 × 1024 | 已经在 Xcode 项目里，无需上传 |

> 小技巧：商店截图可以加上大字标题（例如 "Every conference in one place"）效果更好。可以以后用 Canva 等工具在这些截图外面加一层。

---

## 6. 商店文案（直接复制）

App 界面支持英文和中文。马来文只是商店展示文案（方便马来西亚学者搜到），App 内仍是英文。

### App Store

| 字段 | 限制 | English (U.S.)（主语言） |
|---|---|---|
| 名称 | 30 字符 | `Confeine` |
| 副标题 | 30 字符 | `Academic conferences & peers` |
| 关键词 | 100 字符，逗号分隔不加空格 | `conference,academic,scholar,research,call for papers,cfp,deadline,phd,professor,symposium,network` |
| 推广文本 | 170 字符，可随时改 | `Find conferences in every field and country, see which scholars are going, and travel there together.` |
| 类别 | | 主类别 **Education**，副类别 **Social Networking** |
| 支持网址 | | `https://confeine.com/support` |
| 营销网址 | | `https://confeine.com` |
| 隐私政策网址 | | `https://confeine.com/privacy` |
| 版权 | | `2026 [公司名或你的姓名]` |

**描述（English）**

```
Confeine is where scholars find their next conference — and the people going with them.

FIND CONFERENCES
• Academic conferences across every discipline, from computer science and medicine to economics, law and the humanities
• Filter by country, field and month, or see what is happening right now
• Dates, places and submission deadlines checked against official websites
• Hot conferences ranked by how many scholars follow them, and events near you first

MEET YOUR PEERS
• Real-name scholar profiles with institution, position and verified work email
• Research metrics imported from the OpenAlex open database: citations, h-index, i10-index
• A research-similarity score shows who works on what you work on
• Scholar leaderboards by field and country

GO TOGETHER
• Mark the conferences you are attending and see who else is going
• Start or join a travel group: share flights, rooms and meet-ups
• Direct messages, group chats and a discussion room for every conference
• Push notifications for new messages

SAFE BY DESIGN
• Report or block anyone, any time — reports are reviewed within 24 hours
• Predatory conferences are filtered out
• Delete your account and data from inside the app

Confeine is free. Conference information comes from organizers' official websites; always confirm details there before you register or travel.
```

**中文（简体）本地化**

- 名称：`Confeine`
- 副标题：`全球学术会议 · 结识同行`
- 关键词：`学术会议,会议,学者,科研,论文,投稿,截稿,征稿,博士,教授,研讨会,国际会议`
- 推广文本：`全学科、全世界的学术会议一站查看，看看哪些学者也去，再约上同方向的人一起出发。`

```
Confeine 让学者找到下一场学术会议，也找到一起去的人。

查会议
• 覆盖全学科：计算机、医学、经济、法学、人文社科……
• 按国家、领域、月份筛选，或者看此时此刻正在开的会
• 会议日期、地点、截稿时间对照官网核实
• 热门会议按学者关注度排行，优先显示你附近的会议

认识同行
• 实名学者主页：单位、职位、已验证的工作邮箱
• 从 OpenAlex 开放数据库导入学术指标：总被引、h 指数、i10 指数
• 研究方向相似度，一眼看出谁和你做相近的研究
• 按领域、国家的学者排行榜

结伴参会
• 标记你要参加的会议，看看还有谁去
• 发起或加入结伴小组：拼行程、合住、会场碰头
• 私信、群聊，每场会议都有讨论区
• 新消息推送提醒

安全可靠
• 随时举报或拉黑，举报 24 小时内处理
• 过滤掠夺性会议
• 可在 App 内注销账号并删除数据

Confeine 免费使用。会议信息来自主办方官网，报名或出行前请以官网为准。
```

**马来文（Malay）本地化**

- 名称：`Confeine`
- 副标题：`Persidangan akademik & rakan`
- 关键词：`persidangan,akademik,penyelidik,penyelidikan,kertas kerja,tarikh akhir,phd,profesor,simposium`
- 推广文本：`Cari persidangan dalam setiap bidang dan negara, lihat siapa yang hadir, dan pergi bersama-sama.`

```
Confeine membantu ahli akademik mencari persidangan seterusnya — dan rakan yang akan ke sana bersama.

CARI PERSIDANGAN
• Persidangan akademik dalam semua bidang, daripada sains komputer dan perubatan hingga ekonomi, undang-undang dan kemanusiaan
• Tapis mengikut negara, bidang dan bulan, atau lihat apa yang sedang berlangsung sekarang
• Tarikh, tempat dan tarikh akhir penyerahan disemak dengan laman web rasmi
• Persidangan popular disusun mengikut bilangan pengikut, dan acara berhampiran anda dipaparkan dahulu

KENALI RAKAN SEBIDANG
• Profil ahli akademik dengan nama sebenar, institusi, jawatan dan e-mel kerja yang disahkan
• Metrik penyelidikan daripada pangkalan data terbuka OpenAlex: petikan, indeks-h, indeks-i10
• Skor persamaan penyelidikan menunjukkan siapa yang mengkaji bidang yang sama dengan anda
• Papan pendahulu mengikut bidang dan negara

PERGI BERSAMA
• Tandakan persidangan yang anda hadiri dan lihat siapa lagi yang pergi
• Mulakan atau sertai kumpulan perjalanan: kongsi penerbangan, bilik dan pertemuan
• Mesej terus, sembang kumpulan dan ruang perbincangan untuk setiap persidangan
• Pemberitahuan untuk mesej baharu

SELAMAT
• Laporkan atau sekat sesiapa sahaja pada bila-bila masa — laporan disemak dalam 24 jam
• Persidangan pemangsa (predatory) ditapis
• Padam akaun dan data anda terus dari dalam aplikasi

Confeine adalah percuma. Maklumat persidangan datang daripada laman web rasmi penganjur; sentiasa sahkan butiran di sana sebelum mendaftar atau melancong.
```

### Google Play

| 字段 | 限制 | 内容 |
|---|---|---|
| 应用名称 | 30 字符 | `Confeine: Academic Conferences` |
| 简短说明（英） | 80 字符 | `Find academic conferences worldwide and travel there with fellow scholars.` |
| 简短说明（中） | 80 字符 | `全球学术会议一站查看，结识同行，结伴参会。` |
| 简短说明（马来） | 80 字符 | `Cari persidangan akademik seluruh dunia dan pergi bersama rakan penyelidik.` |
| 完整说明 | 4000 字符 | 用上面 App Store 的描述（三种语言） |
| 类别 | | **教育（Education）** |
| 标签 | | Education、Social、Productivity 里挑相关的 |
| 联系邮箱 | | `support@confeine.com` |
| 网站 | | `https://confeine.com` |
| 隐私政策 | | `https://confeine.com/privacy` |

---

## 7. 隐私申报

两边都要如实填写，内容和 [隐私政策](https://confeine.com/privacy) 一致。Confeine **不做跟踪、不接广告、不卖数据**。

### App Store：App 隐私（"营养标签"）

App Store Connect → App 隐私 → 开始：

- "你或第三方合作伙伴是否从此 App 收集数据？" → **是**
- 收集的数据类型（每一项都选：**用于 App 功能**、**与用户身份关联**、**不用于跟踪**）：

| 苹果的类别 | 具体数据 | 对应 Confeine 里的内容 |
|---|---|---|
| 联系信息 → 姓名 | ✓ | 真实姓名 |
| 联系信息 → 电子邮件地址 | ✓ | 登录邮箱、工作邮箱 |
| 用户内容 → 照片或视频 | ✓ | 头像、会议照片 |
| 用户内容 → 其他用户内容 | ✓ | 私信、群聊、简介、研究方向、投稿 |
| 标识符 → 用户 ID | ✓ | 账号 ID |

- **不要**勾选：位置（我们只用你自己填的国家和时区推断地区，不读手机定位）、浏览记录、搜索记录、诊断、广告数据、设备 ID。
- "跟踪"→ **否**。不需要 App Tracking Transparency 弹窗。

### Google Play：数据安全

Play Console → 应用内容 → 数据安全：

- 是否收集或分享用户数据：**是（收集），不分享**
- 所有数据在传输过程中加密：**是**（全程 HTTPS）
- 用户可以请求删除数据：**是**，删除网址填 `https://confeine.com/support`（页面写明了注销方法，也可以发邮件）

| 数据类型 | 收集 | 是否必需 | 用途 |
|---|---|---|---|
| 个人信息 → 姓名 | ✓ | 必需 | 应用功能、账号管理 |
| 个人信息 → 电子邮件地址 | ✓ | 必需 | 应用功能、账号管理 |
| 个人信息 → 其他信息（单位、职位、国家） | ✓ | 可选 | 应用功能 |
| 照片和视频 → 照片 | ✓ | 可选 | 应用功能 |
| 消息 → 其他应用内消息 | ✓ | 可选 | 应用功能 |
| 应用活动 → 其他用户生成的内容 | ✓ | 可选 | 应用功能 |
| 应用活动 → 应用内操作（关注、报名会议） | ✓ | 可选 | 应用功能 |
| 设备或其他 ID（推送令牌） | ✓ | 可选 | 应用功能（消息推送） |

### 其他问卷

| 问卷 | 怎么填 |
|---|---|
| 苹果年龄分级 | 用户生成内容、用户之间可以聊天 → 选"是"；其他（暴力、赌博等）都是"无"。用户协议要求年满 16 岁，按问卷结果选择，必要时把最低年龄设为 16+ |
| Google 内容分级（IARC） | 类别选"社交/通讯"之外的"参考、新闻或教育"也可以，如实回答"用户可以互相交流""可以分享用户生成内容"；不涉及暴力、赌博 |
| Google 目标受众 | **18 岁以上**（选 18+ 可以避开儿童相关政策，学者用户也符合） |
| Google 广告 | 不含广告 |
| Google 新闻应用 | 否 |
| Google 政府应用 / 金融功能 / 健康 | 都选否 |
| 苹果出口合规 | 项目里已设置，上传后不会再问 |

---

## 8. 给审核员的测试账号和说明

审核员需要登录才能看到私信、结伴、举报等功能。**不要用测试数据账号**（`scripts/demo_data.js` 生成的 @confeine-demo.invalid 账号是虚构的）。

### 准备审核账号

在正式网站 `https://confeine.com` 上：

1. 注册一个账号：邮箱 `review@confeine.com`，姓名 "App Review"，设置一个强密码。
2. 填好资料：单位 "Confeine"，职位 "Reviewer"，研究方向随便填几个。
3. 关注 2–3 个会议，点"我要参加"。
4. 用你自己的账号给审核账号发一条私信，并邀请它加入一个结伴小组，这样审核员登录后马上能看到消息和小组。

### 苹果：App 审核信息

App Store Connect → 版本页面 → App 审核信息：

- 需要登录：**是**
- 用户名：`review@confeine.com`
- 密码：（你设置的密码）
- 联系人：你的姓名、电话、邮箱
- 备注（复制）：

```
Confeine is a directory of academic conferences and a community for researchers.

Sign in with the account above to try every feature. Without signing in you can browse conferences.

Where to find things:
• Conferences tab: search and filter conferences by country, field and month. Tap a conference for details, "I'm going", travel groups and the discussion room.
• Scholars / Ranking tabs: researcher profiles and leaderboards. Metrics come from the OpenAlex open database.
• Messages tab: direct messages and group chats (this account already has one conversation and one travel group).

User-generated content safeguards (Guideline 1.2):
• Terms of Use must be accepted at sign-up (https://confeine.com/terms).
• Text is filtered for objectionable words before it is posted.
• Every message, profile, photo and travel group has "Report"; profiles have "Block", which hides that person's content immediately.
• Reports are reviewed by the developer within 24 hours; offending content is removed and accounts can be banned.

Account deletion (Guideline 5.1.1(v)): Me → Edit profile → "Delete account" at the bottom.

Push notifications are used only for new messages.
```

### Google：应用访问权限

Play Console → 应用内容 → 应用访问权限 → "全部或部分功能受到限制" → 添加说明：

- 名称：`Reviewer account`
- 用户名 `review@confeine.com`，密码（同上）
- 说明：`Sign in from the "Me" tab. Messages and travel groups are available after signing in.`

> 审核期间不要改这个账号的密码，也不要拉黑或封禁它。

---

## 9. 提交审核

### 苹果

1. App Store Connect → 版本 1.0 → 上传截图（`store/screenshots/iphone-6.9/en/` 放英文，中文本地化放 `zh/`）。
2. 选择构建版本（TestFlight 里那个）。
3. 填完第 6–8 节内容 → **提交以供审核**。通常 1–2 天出结果。
4. 被拒也不用紧张，按回复修改或在 Resolution Center 里解释即可。常见被拒原因和对策：

| 原因 | 我们的情况 |
|---|---|
| 4.2 功能太少/只是网页套壳 | 有原生底部导航、消息推送（点推送直接打开对话）、登录状态保存在系统存储、安卓返回键、外部网站用应用内浏览器打开；备注里强调社区和消息功能 |
| 1.2 用户生成内容缺少管理 | 举报、拉黑、过滤、协议都已具备，备注里已逐条写明 |
| 5.1.1(v) 没有账号注销 | 已有，备注里写了路径 |
| 2.1 审核员无法登录或服务器不通 | 提交前用审核账号在手机上登录试一遍；审核期间保持服务器在线 |

### 谷歌

1. 完成"应用内容"里所有问卷（隐私政策、广告、应用访问权限、内容分级、目标受众、数据安全）。
2. 商店设置 → 主要商品详情：文案、图标、宣传图、截图（`store/screenshots/android/`）。
3. 个人账号：先完成第 4 节 14 天封闭测试，再申请正式版。公司账号：可以直接在"正式版"轨道创建版本。
4. 正式版 → 创建新版本 → 上传 `.aab` → 国家/地区选"所有国家/地区"（或先选马来西亚、新加坡等）→ 送审。首次审核可能需要几天。

---

## 10. 以后更新 App

大部分更新**不需要重新上架**：App 的数据（会议、学者、消息）都来自服务器，服务器更新后 App 里立即生效。

只有改了 `assets/` 里的页面代码、图标或原生配置，才需要发新版本：

```bash
npm run app:version 1.0.1     # 版本号 + 构建号
npm run app:ios               # Xcode → Archive → Upload
npm run app:android           # Android Studio → Generate Signed Bundle → 上传 .aab
```

然后在两个商店里新建版本、写"新功能"说明、提交审核。

---

## 附：相关文件

```
capacitor.config.json            App ID、启动页、推送配置
scripts/build_app.js             生成 App 页面（app-web/，不含后台管理代码）
scripts/version.js               统一设置两个平台的版本号（npm run app:version）
scripts/store_shots.js           生成商店截图（npm run app:shots）
assets/mobile.js                 推送、返回键、外部链接等原生功能
server/push.js                   服务器端推送（FCM + APNs）
ios/App/App/PrivacyInfo.xcprivacy 苹果隐私清单
resources/                       图标和启动页原图（改了以后运行 npx @capacitor/assets generate --ios --android）
```
