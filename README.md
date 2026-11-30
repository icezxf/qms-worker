# QMS Worker

基于 [icezxf/QMS](https://github.com/icezxf/QMS) 重构：**原版 QMS 前端 + Cloudflare Worker/D1 后端 + GitHub Actions 重任务。**

## 已部署

- 自定义域名：**https://qms.icefire000.eu.org**
- 前端访问密码：在 Worker secrets `ACCESS_PASSWORD` 中设置（请勿写入仓库）
- Worker secrets：`GITHUB_TOKEN`、`GITHUB_REPO`、`ACCESS_PASSWORD`（均已配置生效）
- D1 数据库：`qms-worker-db`（存账号 / 同步路径 / 刮削路径 / 任务记录等真实数据）

## 架构

- **原版 QMS 前端**（`frontend-qms/`，来自原项目，未改 UI）
  - Vue3 + Element Plus + Pinia + vue-router(hash)，菜单和页面与原版一致
  - 构建产物由 Workers Assets 托管
- **Cloudflare Worker**（`src/worker/index.ts`，API 适配层）
  - 还原原版所需 API：`/api/session`（Cookie+CSRF）、账号、同步路径、刮削路径、任务记录、各种设置
  - 数据落 D1，写操作做了真实 CRUD
  - 触发同步 / 刮削时调用 GitHub `repository_dispatch`
  - SSE 流暂时返回空（页面会显示实时更新断开提示，其余功能正常）
- **GitHub Actions**（`.github/workflows/job.yml`）
  - 监听 `qms-job` 事件，执行 `sync` / `strm` / `scrape`（目前为骨架，可接回原 QMS 逻辑）
- D1 schema：`schema.sql`

## 保留 / 精简

- 保留：原版完整界面和菜单、115 / 百度网盘 / OpenList 账号、STRM 同步、媒体刮削的配置与记录。
- 精简/待完善：真正的网盘同步和刮削在 Actions 侧仍是骨架；SSE 实时流未实现；AV/Emby 等页面返回空数据占位。

## 本地开发

前端（原版）：

```bash
cd frontend-qms
npm install --ignore-engines
npm run dev
```

Worker + 部署：

```bash
npm install
NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt npx wrangler deploy
```

## 重新部署

1. 构建前端：`cd frontend-qms && npm run build-only`
2. 部署 Worker（含 assets + D1 绑定）：`npx wrangler deploy`
3. secrets 用 `npx wrangler secret put ACCESS_PASSWORD` / `GITHUB_TOKEN` 配置

## GitHub Actions 配置

- 仓库 Settings → Secrets and variables → Actions（可选变量 `SOURCE_REPO`，默认 `icezxf/QMS`）
- 端到端已验证：登录 → 账号 CRUD 写入 D1 → 触发 Actions 成功。
