# 多平台运营工作台 · 前端

这是 **多平台运营工作台（小黄鱼运营）的前端静态资源** 镜像。
纯 HTML / CSS / 原生 ES modules，没有构建步骤，也没有 npm 依赖。

- 仓库：`Evolve-Gem/Multi-platform`（曾用名 `Evolve-Gem/-`，GitHub 已迁移）
- 快照时间：2026-12-28
- 来源：小黄鱼运营工作区 `workbench/static/`
- 本仓库**只有前端**：后端 API、数据、任务状态、凭据、素材原图、视频、音频都不在这里。

## 2026-12-28 · 抖音运营 V1（隔离测试）

- 左侧新增「抖音运营」独立分组：内容制作 `#/douyin/studio`、审核与发布 `#/douyin/review`、账号管理 `#/douyin/accounts`、数据看板 `#/douyin/dashboard`。
- 新增 `frontend/assets/js/views/douyin.js`、`frontend/assets/douyin.css`；最小修改 `frontend/index.html` 与 `frontend/assets/js/app.js`，保留小红书四账号工作室、B站、公共资源与「电商视频运营」`res-ecommerce` 入口。
- 页面始终显示通道状态：隔离测试通道的回执明确标「模拟」，真实通道默认关闭、账号待授权；本仓不登录、不绑定、不发布。后端 `douyin.py` / `douyin_render.py` / `douyin_official.py` 与任务库不在本仓。
- 本次只有本地隔离端口 10117 验证，**未部署线上，也未重启 10000 并行服务**。

## 2026-12-28 · 小红书四账号专属内容工作室

- 左侧「小红书运营 → 内容工作流」入口改为 `#/xhs/studio`：顶部五个账号切换，官方号=科技短片工坊、学生号=校园手账工坊、宝妈号=家庭选购指南、情报局=讨论感图文工坊；参数号（阿拍）自动回到原 `#/xhs/platform` 八节点参数对比工作流。
- 新增文件：`frontend/assets/js/views/xhs-studio.js`（专属工作室视图）、`frontend/assets/xhs-creator.css`（样式）。
- 修改共用文件：`index.html`（导航入口）、`assets/js/app.js`（新增 xhs-studio 路由；保留 B站 / 公共资源 / 电商 `res-ecommerce` 入口）、`assets/js/views/xhs-platform.js`（非参数号账号跳转专属工作室、兼容旧链接）、`assets/js/views/xhs-trends.js`（热点/AI 候选可带入四个专属工作室草稿）、`assets/js/views/xhs-dashboard.js`（发布记录链接按 work_url 跳转）。
- 本次仅为本地/隔离验证的前端改动，**未部署生产**；后端 xhs_creator.py / xhs_creator_render.py 不在本仓库。

## 目录

```text
frontend/
├── index.html                    # 工作台单页入口
├── assets/
│   ├── app.css                   # 全部样式
│   └── js/
│       ├── app.js                # 路由 + 页面调度（含 B站 / 小红书 / 公共资源 / 电商视频运营 入口）
│       ├── core.js               # 基础工具 / 图标 / API 调用
│       ├── frames.js             # 分镜/画面查看辅助
│       └── views/                # 各页面视图（overview / xhs / bili / assets / tasks 等）
├── gallery-modules/
│   └── param-compare/            # 可嵌入的参数对比模块
└── xiaopi-thumbs/                # 小π / 阿尔法 / 贝塔角色资产的 WebP 缩略图 + manifest.json
```

## 怎么运行 / 部署

这些文件原来由运营后端挂在站点的 `/static/` 路径下：

```html
<link rel="stylesheet" href="/static/assets/app.css">
<script type="module" src="/static/assets/js/app.js"></script>
```

- **把 `frontend/` 的内容原样放到服务器/本地后端的 `workbench/static/` 下**，并保持 URL 仍是 `/static/...`。
- 页面依赖同源的 `/api/wb/*`、`/api/xhs/*` 等后端接口；本仓库不包含后端，所以单开这个仓库的 `index.html` 不会有真实数据。
- 不要为了“让 GitHub Pages 能打开”改 `/static/...` 的绝对路径——以线上部署为准。
- 本地报错空页面时，先确认后端服务在跑、本地代理里 `/static/` 指向本目录。

## 当前包含的页面入口

- `#/overview` 运营总览
- `#/xhs/platform` 小红书平台运营 / `#/xhs/video` 图文视频制作
- `#/bili/ip` 虚拟 IP 管理（小π × 阿尔法 × 贝塔 V3.0）
- `#/bili/topics` 内容规划 / `#/bili/video` 视频制作 / `#/bili/records` 运营记录
- `#/resources/assets` 素材与声音资产 / `#/resources/tasks` 任务记录
- `#/ecommerce` 电商视频运营（iframe 指向同源 `/ecommerce/?embed=1`）

## 电商视频工具源码

- 目录：`ecommerce/` —— 曹鼎轩负责的电商视频运营 / 即梦短剧前端与相关脚本（Vite 应用源码备份，防止被整仓覆盖丢失）。
- **不含** `.env`、密钥、`node_modules`、`dist`、工作区缓存；部署仍以线上 `/ecommerce/` 为准。
- 改工作台壳请继续只动 `frontend/`；改电商工具请动 `ecommerce/`，两边不要互相整目录覆盖。

## 协作 / 同步前必读

- **这是多人共用前端**：`app.js` 同时包含 B站、小红书、公共资源，以及 **曹鼎轩负责的「电商视频运营」入口**（`res-ecommerce` / `case 'ecommerce'` / `电商视频运营`）。改 `app.js` 前必须确认这些路由还在。
- **不要把整个 `frontend/` 或 `assets/js/` 覆盖上传**。在来源工作区里改哪个文件就只同步哪个文件；先和服务器/本仓库对比，服务器（或本仓库）更新时先拉回来合并，不能拿旧本地覆盖。
- 上传时排除 macOS 系统脏文件：`._*`、`.DS_Store`、`__pycache__`、`*.pyc`。
- 发布/覆盖前先备份与记录校验和；不要覆盖线上审核状态（不是本仓库的内容）。
- 改完前端后，验收除了小π/B站页面，**至少点一下「电商视频运营」入口**。

详细来源项目约定：`AGENTS.md`（本仓库）和来源工作区 `AGENTS.md`。

## 本仓库内容基线

- `frontend/` = 来源 `workbench/static/` 当前快照（同一份文件，85 个文件）。
- 包含小π × 阿尔法 × 贝塔 V3.0 的 IP 页内容（41 个角色资产缩略图（含 2026-12-22 新 Q版阿尔法）、5 份人格摘要、三人组卡片）。
- 不包含：`workbench/app` 后端、`workbench/runtime` 任务/审核状态、`assets` 原图、视频/音频、任何 API Key / Cookie / Token / `.env` 或本机密钥。
- `MANIFEST.sha256` 是 `frontend/` 每个文件的 SHA256，方便核对。


## 分支

- 我们的工作分支：**`CZQ-分支`**。`main` 是基线，`c-d-x` 是曹鼎轩的分支。
- 每次改前端前：先 `git fetch origin --prune`，把 `origin/main` 合并进 `CZQ-分支`，再提交、推送到 `origin/CZQ-分支`。不要直接改 main，不要 force push。

## 2026-12-22 · Q版阿尔法

- 新增：工作台 `assets/character/阿尔法/Q版/` 5 姿态透明+白边贴纸、冷酷大图、新头像、原设定图（**资产原图不入本前端代码仓库**；本仓库只带对应的 `frontend/xiaopi-thumbs/` 缩略图）。
- 旧阿尔法微笑头像与带旧字设定卡仅归档（`runs/20261222-alpha-q-version/旧版_设定卡与头像/`），不进入工作台；其它旧资产保留。

## 2026-12-24 · 小红书平台运营

- 左侧「参数对比制作」升级为「小红书平台运营」：`#/xhs/platform`（旧 `#/xhs/compare` 兼容跳新页）。
- 新增 `frontend/assets/js/views/xhs-platform.js` 与 `frontend/assets/xhs-platform.css`：可视化工作流、手机笔记预览、按节点调整。
- 新增接口 `/api/wb/xhs-studio/*` 由工作台后端提供（不在本仓库）。
- 本次同步同时带入线上已有的「电商视频运营」入口与 `/auth/client.js` 引用，保留 `res-ecommerce`、`case 'ecommerce'` 与 `电商视频运营` 路由/入口。

## 2026-12-24 · 账号扫码登录与发布确认

- 「账号定位」节点新增托管账号列表、加号新增账号、扫码登录；扫码后自动获取昵称/小红书号/简介/所在地/头像/互动数据。
- 扫码流程改为后台生成二维码 + 本地 cookies 文件变化检测，不再轮询 MCP 登录状态；登录成功自动切换并保存账号登录态。
- 「审核发布」简化为预检 + 一个「确认发布」按钮；账号登录/扫码都只放在账号定位。
- 作品标题区新增「清除旧稿重做」：旧稿进归档，同账号同题开始新稿。
- 依赖后端 `/api/wb/xhs-studio/accounts/scan/*`、`/accounts/{id}/activate` 与 `/works/{id}/restart`。

## 2026-12-24 · 上游改动只标待重做 + Seedream 风格候选

- 手工换选题/换机型/改参数后，不再自动连跑下游；上游立即更新，下游标「待重做（stale）」，旧结果保留，业务点顶部或当前节点「继续生成后续」才继续。首次「开始制作」仍全自动。对应 `POST /api/wb/xhs-studio/works/{id}/continue`。
- 「图片生成」节点新增 AI 风格区：业务写一句风格（或点奶油手账/极简杂志/复古胶片/暗夜科技预设）→ 后端调用 Seedream 5.5 生成 2 张 3:4 背景候选 → 业务选一张再重画封面与对比页（`/style/generate`、`/style/select`、`/works/{id}/styles/{file}`）。
- AI 只画背景；手机白底图来自图库，参数/价格/来源由程序叠字，模型不接触数字；固定模板保留在折叠区作兜底（选模板重画会切回模板模式，选候选会切回 AI 风格）。
- 行为变化：换题/换机型/改参数只标待重做，需点继续；模板渲染接口不变。
- 预览图/候选图地址带版本号，重新生成或重新选风格后浏览器会立即显示新图，不再沿用旧缓存。

## 2026-12-24 · 小红书多账号运营体系 P0（本地完成，待上线）

- 左侧「小红书运营」：数据看板 / 热点中心 / 内容工作流 / 账号管理 / 图文视频制作。新增 `xhs-dashboard.js`、`xhs-trends.js`、`xhs-accounts.js`、`xhs-ops-shared.js`、`xhs-ops.css`。
- 账号管理：五个业务账号配置 + 真实登录账号池；扫码可显式绑定 target 业务账号；不自动绑定个人测试账号；支持编辑保存定位、受众、内容方向、关键词、内容风格、专属提示词。
- 数据看板：全局五账号表（首行合计，可按指标排序、今日/昨日/近7天/近30天/累计、手动刷新），单账号已发布作品表（时间筛选/标题搜索/排序/原文/工作台制作记录）；草稿不算已发布。缺失字段显示“暂无数据”，不用 0。
- 热点中心：五个赛道切换、关键词编辑、近24小时/近7天、热门笔记/博主/话题三类榜；明确“关键词×时间窗 Top20 样本，非官方全站榜”；支持热门笔记/话题/博主代表作品加入选题篮，DeepSeek 生成 3–5 候选选题，编辑保存/选用/带入工作流。封面图需 HTTPS + `referrerpolicy=no-referrer`。
- 内容工作流：删「账号定位」节点，改八节点（选题→对比机型→数据采集→参数差异→图片生成→文案→合成→审核发布）；选题节点有今日热点推荐、热门笔记和对标博主、AI 推荐选题、飞书素材库、手动指定、从热点中心带入；`awaiting_topic` 草稿可改推荐机型后点「开始制作」；其它四个账号 workflow=pending，显示待接入，不套手机流程。
- 直接打开作品链接时按作品所属账号同步加载选题库/历史/进度；切换账号不碰共享 MCP cookies；发布锁内核对昵称+red_id。依赖后端 `xhs_ops` 新模块与 `xhs_studio` 改版（不在本仓库）。
- 当前仅本地开发/联调，尚未部署生产；线上仍是上一版。

### 2026-12-25 · 热点中心切换账号报错修复

- 修复：点击五个账号任意标题后报 `Cannot read properties of null (reading 'notes')`。根因是切换账号清空 `S.trend` 后仍把空对象传入榜单渲染，并在渲染函数内再次读 `S.trend.notes`；现改为显示“正在加载这个赛道…”，并给异步回包加账号/时间窗校验，防止快速切换时旧结果回写。
- 仅修改 `frontend/assets/js/views/xhs-trends.js`。
