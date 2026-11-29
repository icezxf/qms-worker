# QMS Worker

QMediaSync 精简版：Cloudflare Worker 负责前端交互与轻量 API，GitHub Actions 负责网盘同步、STRM 生成和媒体刮削等重任务。

## 架构

- Cloudflare Worker：静态托管 Vue 精简前端；密码登录与会话 Cookie；接收任务提交，调用 GitHub repository_dispatch。
- GitHub Actions：接收 qms-job 事件；执行 sync / strm / scrape 任务；保留扩展点，可接回原 QMS 的同步/刮削脚本。

## 保留 / 精简

- 保留：115 / 百度网盘 / OpenList 同步、STRM 生成、媒体刮削。
- 精简：Emby、通知渠道、备份、桌面托盘、SSE、内置数据库、自更新等模块。

## 部署到 Cloudflare Workers

1. 安装依赖：npm install
2. 构建：npm run build
3. 登录：npx wrangler login
4. 配置 secrets：GITHUB_TOKEN（repo 权限）、GITHUB_REPO（icezxf/qms-worker）、ACCESS_PASSWORD（前端登录密码）
5. 部署：npx wrangler deploy

## GitHub Actions 配置

在仓库 Settings → Secrets and variables → Actions 中配置；可选变量 SOURCE_REPO，默认 icezxf/QMS。

## 本地开发

npm install && npm run dev

## 来源

基于 icezxf/QMS 精简重构。
