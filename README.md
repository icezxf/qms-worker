# QMS Worker

基于 [icezxf/QMS](https://github.com/icezxf/QMS) 精简重构：**Cloudflare Worker 负责前端交互与轻量 API，GitHub Actions 负责网盘同步、STRM 生成和媒体刮削等重任务。**

## 已部署

- Worker：`qms-worker`
- 自定义域名：**https://qms.icefire000.eu.org**
- 前端访问密码：在 Worker secrets `ACCESS_PASSWORD` 中设置（请勿写入仓库）
- Worker secrets：`GITHUB_TOKEN`、`GITHUB_REPO`、`ACCESS_PASSWORD`（均已配置生效）

## 架构

- Cloudflare Worker（内联静态资源，单文件部署）
  - 托管 Vue 精简前端（登录页 + 任务提交页）
  - 密码登录与 HttpOnly Cookie 会话
  - `/api/status` 检查状态、`/api/login` 登录、`/api/jobs` 提交任务
  - 登录接口置于鉴权检查之前（否则未登录无法登录）
  - 提交任务时调用 GitHub `repository_dispatch`
- GitHub Actions（`.github/workflows/job.yml`）
  - 监听 `qms-job` 事件，执行 `sync` / `strm` / `scrape` 三类任务
  - 目前为骨架（TODO 占位），可接回原 QMS 的同步 / 刮削逻辑

## 保留 / 精简

- 保留：115 / 百度网盘 / OpenList 同步、STRM 生成、媒体刮削（Actions 侧扩展点）。
- 精简：Emby、通知渠道、备份、桌面托盘、SSE、内置数据库、自更新等重状态模块。

## 本地开发

```bash
npm install
npm run dev
```

构建（前端 + 内联 Worker）：`npm run build`，产物 `dist/worker.js`（前端已内联）。

## 重新部署

用 Cloudflare API Token 上传单文件到 Workers Script API（`PUT /accounts/{account_id}/workers/scripts/qms-worker`），metadata 中带三个 bindings；或用 `npm run deploy`（需先 `npx wrangler login`）。

## GitHub Actions 配置

- 仓库 Settings → Secrets and variables → Actions（可选变量 `SOURCE_REPO`，默认 `icezxf/QMS`）
- 端到端已验证：自定义域名 `/api/login` 登录 → `/api/jobs` 提交 → GitHub `repository_dispatch` → Actions 运行成功。
