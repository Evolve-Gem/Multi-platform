# 工作台前端 · 协作约定

这个仓库是多平台运营工作台的前端静态镜像（`frontend/` → 线上的 `workbench/static/`）。

- **共用文件，不要整目录覆盖。** 只改/同步本轮确实改过的文件。
- **`frontend/assets/js/app.js` 含多个模块的入口**：B站、小红书、公共资源、以及 **曹鼎轩负责的「电商视频运营」**（`res-ecommerce` / `case 'ecommerce'` / `电商视频运营`）。
  动它之前先读**来源工作区/服务器上的最新版本**，确认电商入口相关路由还在；本地旧版本不能盖掉较新的版本。上传之后再次确认。
- **不要复制 macOS 系统文件**：`._*`、`.DS_Store`、`__pycache__`、`*.pyc`。
- **不要提交凭据**：API Key、Cookie、token、`.env`、本机密钥、账号密码等一律不进仓库。
- 本仓库只放前端；后端、任务数据、审核状态、视频/音频/原图不在此处。
- 改完验收：除小π/B站外，**必须确认「电商视频运营」入口还能进入**。
- 要同步前先看 `README.md` 的“协作 / 同步前必读”，并对照 `MANIFEST.sha256`。
## 分支与同步顺序（2026-12-21 起，强制）

- 我们的工作分支是 **`CZQ-分支`**（本地已跟踪 `origin/CZQ-分支`）；`main` 是上游基线，**不要直接往 main 推**；`c-d-x` 是曹鼎轩的分支，不要动。
- **每次改前端前，先把 main 的最新改动拉进我们的分支**：
  ```bash
  git fetch origin --prune
  git switch CZQ-分支
  git merge origin/main      # 若分叉则有 merge commit；有冲突先解
  # 再改文件...
  git add <只加改过的文件>
  git commit -m "..."
  git push origin CZQ-分支
  ```
- 提交/推送只走 **`CZQ-分支`**。不要 force push，不要覆盖 `main` / `c-d-x` 上别人的提交。
- 如果 `origin/main` 已有新更新，必须先合入 `CZQ-分支` 再提交；有冲突时保留 **共用 `app.js` 的电商视频运营路由** 等双方内容，不能直接丢弃。
- **`ecommerce/`**：电商视频运营 Vite 源码备份；勿提交 `.env`/密钥；与 `frontend/` 分开改、分开同步。

