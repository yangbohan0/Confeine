# 会议此刻 ConfNow

一个为学者做的全球学术会议查询网站：此时此刻世界上有哪些学术会议正在召开、即将召开，哪些还来得及投稿。

- **按国家 / 地区**筛选（按大洲分组，带会议数）
- **按研究领域**筛选（13 个学科大类，计算机科学再细分 10 个方向）
- **按月份**浏览：顶部的月份柱状图既是统计也是导航，点一下只看当月开幕的会议
- **投稿截止**：自动换算成你的本地时间，14 天内截止的高亮；可只看“仍可投稿”并按截止时间排序
- **评级**：CCF、CORE、清华 TH-CPL
- 中英文切换、深色模式、手机适配；筛选条件写进网址，可直接分享
- 一键把会议和截止日期加入日历（.ics）

纯静态网站，无需后端、无外部字体和 CDN，国内访问也快。

## 目录

```
index.html                 页面
assets/style.css           样式
assets/app.js              搜索与筛选逻辑（原生 JS，无依赖）
data/conferences.json      生成的数据（不要手改）
data/manual.yml            手工收录的会议（任何学科）
scripts/build_data.py      数据构建脚本
.github/workflows/update.yml  每周一自动更新数据并部署到 GitHub Pages
.github/ISSUE_TEMPLATE/add-conference.yml  “提交会议”表单
```

## 本地运行

```bash
pip install pyyaml
python3 scripts/build_data.py     # 拉取最新数据，生成 data/conferences.json
python3 -m http.server 8000       # 打开 http://localhost:8000
```

## 部署

在 GitHub 仓库 Settings → Pages 中把 Source 设为 **GitHub Actions**。之后每次推送到 `main`、以及每周一，工作流会重新生成数据并发布网站。

## 数据来源

| 来源 | 覆盖 | 协议 |
| --- | --- | --- |
| [CCF Deadlines](https://github.com/ccfddl/ccf-deadlines) | 计算机科学，约 390 个会议系列，含日期、地点、截止时间和评级 | MIT |
| `data/manual.yml` | 任何学科，由维护者或社区提交并核实 | — |

目前数据以计算机科学为主。其他学科是这个项目最需要补的部分，见下文“路线图”。

### 添加一场会议

1. 网站上的“提交一场会议”按钮会打开 GitHub Issue 表单，任何人都可以提交；
2. 维护者核实后，按 `data/manual.yml` 顶部的格式加入；
3. 运行 `python3 scripts/build_data.py`，或等待每周自动更新。

## 路线图

- **扩展学科覆盖**：医学、物理、化学、经管、人文社科等。优先寻找可合法使用的开放数据（学会官方日历、开放 API），避免抓取有版权限制的网站
- **会议方自助发布**：让主办方直接提交并认领自己的会议
- **地图视图**：按城市在世界地图上展示
- **订阅提醒**：关注的领域有新会议或截止临近时邮件 / 微信提醒
- **会议评价**：参会学者的反馈（规模、质量、签证难度等）
