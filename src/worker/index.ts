/**
 * QMS Worker API 适配层
 * 还原原版 QMS 前端所需 API，数据存 D1，重任务走 GitHub Actions。
 */
interface Env {
  ASSETS: Fetcher
  DB: D1Database
  GITHUB_TOKEN: string
  GITHUB_REPO: string
  ACCESS_PASSWORD: string
}

type ApiResp = { code: number; message: string; data?: unknown; error_code?: number }
const now = () => Math.floor(Date.now() / 1000)
const ok = (data: unknown = null): ApiResp => ({ code: 200, message: 'ok', data })
const fail = (message: string, code = 500): ApiResp => ({ code, message, error_code: code })

function jsonResp(body: unknown, status = 200, headers: Record<string, string> = {}) {
  const h = new Headers({ 'content-type': 'application/json; charset=utf-8' })
  for (const [k, v] of Object.entries(headers)) {
    // set-cookie 可能有多个，用逗号+空格拼接不可靠，这里按特殊分隔处理
    if (k.toLowerCase() === 'set-cookie') {
      for (const cookie of v.split(';;')) h.append('set-cookie', cookie)
    } else {
      h.set(k, v)
    }
  }
  return new Response(JSON.stringify(body), { status, headers: h })
}
const wrap = (data: unknown) => jsonResp(ok(data))
const unwrapStr = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v))

// ---------- 鉴权 ----------
const SESSION_COOKIE = 'auth_token'
const CSRF_COOKIE = 'csrf_token'

function parseCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of (req.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
  }
  return out
}
function isAuth(req: Request, env: Env): boolean {
  return parseCookies(req)[SESSION_COOKIE] === env.ACCESS_PASSWORD
}
function csrfValid(req: Request, env: Env): boolean {
  const cookies = parseCookies(req)
  const header = req.headers.get('x-csrf-token') || ''
  return !!header && header === cookies[CSRF_COOKIE]
}
const cookieFlags = 'Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=2592000'
const csrfFlags = 'Path=/; SameSite=Lax; Secure; Max-Age=2592000'

// ---------- 工具 ----------
function rowsToAccounts(rows: unknown[]) {
  return rows.map((r) => {
    const x = r as Record<string, unknown>
    return {
      ...x,
      authorized: !!x.authorized,
      created_at: Number(x.created_at),
    }
  })
}
function rowsToSyncPaths(rows: unknown[]) {
  return rows.map((r) => {
    const x = r as Record<string, unknown>
    const arrKeys = ['video_ext_arr', 'meta_ext_arr', 'exclude_name_arr', 'exclude_name_regex_arr']
    const out: Record<string, unknown> = { ...x }
    for (const k of arrKeys) {
      try { out[k] = JSON.parse(String(x[k] || '[]')) } catch { out[k] = [] }
    }
    return out
  })
}
function rowsToScrapePaths(rows: unknown[]) {
  return rows.map((r) => {
    const x = r as Record<string, unknown>
    const out = { ...x }
    for (const k of ['delete_keyword', 'video_ext_list']) {
      try { (out as Record<string, unknown>)[k] = JSON.parse(String(x[k] || '[]')) } catch { (out as Record<string, unknown>)[k] = [] }
    }
    return out
  })
}

// ---------- API 路由 ----------
async function handleApi(req: Request, url: URL, env: Env): Promise<Response> {
  const path = url.pathname
  const method = req.method
  const cookies = parseCookies(req)

  // 登录页初始化
  if (path === '/api/setup/status') return wrap({ has_user: true, initialized: true })
  if (path === '/api/login' && method === 'POST') {
    const body = await req.json().catch(() => ({})) as Record<string, unknown>
    if (body.password !== env.ACCESS_PASSWORD) return jsonResp(fail('密码错误', 401), 401)
    const csrf = crypto.randomUUID()
    return jsonResp(ok({ username: 'admin' }), 200, {
      'set-cookie': `${SESSION_COOKIE}=${encodeURIComponent(env.ACCESS_PASSWORD)}; ${cookieFlags};;${CSRF_COOKIE}=${csrf}; ${csrfFlags}`,
    })
  }
  if (path === '/api/logout' && method === 'POST') {
    return jsonResp(ok(), 200, {
      'set-cookie': `${SESSION_COOKIE}=; Max-Age=0; Path=/;;${CSRF_COOKIE}=; Max-Age=0; Path=/`,
    })
  }
  if (path === '/api/session') {
    const authed = isAuth(req, env)
    return wrap({
      authenticated: authed,
      user: authed ? { id: '1', username: 'admin', role: 'admin' } : undefined,
      csrf_token: cookies[CSRF_COOKIE] || '',
    })
  }

  // 以下需鉴权
  if (!isAuth(req, env)) return jsonResp(fail('未授权', 401), 401)
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !csrfValid(req, env)) {
    return jsonResp(fail('CSRF 校验失败', 403), 403)
  }

  // 版本 / 公告（首页）
  if (path === '/api/version') {
    return jsonResp({ version: 'v0.1.0-worker', date: '2026-11-30', isWindows: false, isRelease: true })
  }
  if (path === '/api/announce') return wrap([])
  if (path === '/api/115/queue/stats') {
    return wrap({ qps_count: 0, qpm_count: 0, qph_count: 0, total_requests: 0, throttled_count: 0 })
  }
  if (path === '/api/115/stats/hourly') return wrap([])
  if (path === '/api/path/is-fn-os') return wrap(false)

  // ===== 账号 =====
  if (path === '/api/account/list' && method === 'GET') {
    const source = url.searchParams.get('source_type')
    let sql = 'SELECT * FROM accounts'
    const args: unknown[] = []
    if (source) { sql += ' WHERE source_type = ?'; args.push(source) }
    sql += ' ORDER BY created_at DESC'
    const r = await env.DB.prepare(sql).bind(...args).all()
    return wrap(rowsToAccounts(r.results || []))
  }
  if (path === '/api/account/add' && method === 'POST') {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    await env.DB.prepare('INSERT INTO accounts (source_type,name,user_id,username,base_url,app_id,auth_type,authorized,created_at) VALUES (?,?,?,?,?,?,?,0,?)')
      .bind(String(b.source_type || '115'), String(b.name || ''), String(b.user_id || ''), String(b.username || ''), String(b.base_url || ''), String(b.app_id || ''), String(b.auth_type || ''), now()).run()
    return wrap(null)
  }
  if (path === '/api/account/delete' && method === 'POST') {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    await env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(Number(b.id)).run()
    return wrap(null)
  }
  if (path === '/api/account/update' && method === 'POST') {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    await env.DB.prepare('UPDATE accounts SET name=?, username=?, base_url=? WHERE id=?')
      .bind(String(b.name || ''), String(b.username || ''), String(b.base_url || ''), Number(b.id)).run()
    return wrap(null)
  }
  if (path === '/api/account/openlist' && method === 'POST') {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    await env.DB.prepare('INSERT INTO accounts (source_type,name,base_url,auth_type,username,authorized,created_at) VALUES (?,?,?,?,?,0,?)')
      .bind('openlist', String(b.name || ''), String(b.base_url || ''), String(b.auth_type || ''), String(b.username || ''), now()).run()
    return wrap(null)
  }
  // 账号状态（115/百度）
  if (/^\/api\/(115|baidupan)\/status$/.test(path)) {
    return wrap({ user_id: '', username: '', used_space: 0, total_space: 0, member_level: '', expire_time: '' })
  }
  if (/^\/api\/115\/(oauth-url|appids)$/.test(path)) return wrap([])
  if (/^\/api\/(115|baidupan)\/oauth-url$/.test(path)) return wrap({ url: '', authorization_id: '' })
  if (/^\/api\/account\/authorization\//.test(path)) return wrap({ authorization_id: '', expires_in: 0 })

  // ===== 同步路径 =====
  if (path === '/api/sync/path-list' && method === 'GET') {
    const r = await env.DB.prepare('SELECT s.*, a.name AS account_name FROM sync_paths s LEFT JOIN accounts a ON a.id=s.account_id ORDER BY s.created_at DESC').all()
    return wrap({ list: rowsToSyncPaths(r.results || []), total: (r.results || []).length })
  }
  if (/^\/api\/sync\/path\/\d+$/.test(path) && method === 'GET') {
    const id = Number(path.split('/').pop())
    const r = await env.DB.prepare('SELECT * FROM sync_paths WHERE id=?').bind(id).first()
    return wrap(r ? rowsToSyncPaths([r])[0] : null)
  }
  if (path === '/api/sync/paths' && method === 'POST') {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    const p = (b.sync_path || {}) as Record<string, unknown>
    const s = (p.setting || {}) as Record<string, unknown>
    const t = now()
    const arr = (v: unknown) => JSON.stringify(Array.isArray(v) ? v : [])
    await env.DB.prepare(`INSERT INTO sync_paths
      (source_type,account_id,base_cid,local_path,remote_path,enable_cron,custom_config,local_proxy,strm_base_url,cron,min_video_size,video_ext_arr,meta_ext_arr,exclude_name_arr,exclude_name_regex_arr,upload_meta,download_meta,delete_dir,add_path,check_meta_mtime,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(String(p.source_type || '115'), Number(p.account_id || 0), String(p.base_cid || ''), String(p.local_path || ''), String(p.remote_path || ''),
        Number(p.enable_cron || 0), Number(p.custom_config || 0), Number(s.local_proxy || 0), String(s.strm_base_url || ''), String(s.cron || ''),
        Number(s.min_video_size || 0), arr(s.video_ext_arr), arr(s.meta_ext_arr), arr(s.exclude_name_arr), arr(s.exclude_name_regex_arr),
        Number(s.upload_meta ?? -1), Number(s.download_meta ?? -1), Number(s.delete_dir || 0), Number(s.add_path || 0), Number(s.check_meta_mtime || 0), t, t).run()
    return wrap({ warnings: [] })
  }
  if (/^\/api\/sync\/paths\/\d+$/.test(path) && method === 'PUT') {
    const id = Number(path.split('/').pop())
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    const p = (b.sync_path || {}) as Record<string, unknown>
    const s = (p.setting || {}) as Record<string, unknown>
    const arr = (v: unknown) => JSON.stringify(Array.isArray(v) ? v : [])
    await env.DB.prepare(`UPDATE sync_paths SET source_type=?,account_id=?,base_cid=?,local_path=?,remote_path=?,enable_cron=?,custom_config=?,cron=?,min_video_size=?,video_ext_arr=?,meta_ext_arr=?,exclude_name_arr=?,exclude_name_regex_arr=?,upload_meta=?,download_meta=?,updated_at=? WHERE id=?`)
      .bind(String(p.source_type || '115'), Number(p.account_id || 0), String(p.base_cid || ''), String(p.local_path || ''), String(p.remote_path || ''),
        Number(p.enable_cron || 0), Number(p.custom_config || 0), String(s.cron || ''), Number(s.min_video_size || 0),
        arr(s.video_ext_arr), arr(s.meta_ext_arr), arr(s.exclude_name_arr), arr(s.exclude_name_regex_arr),
        Number(s.upload_meta ?? -1), Number(s.download_meta ?? -1), now(), id).run()
    return wrap({ warnings: [] })
  }
  if (path === '/api/sync/path-delete' && method === 'POST') {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    await env.DB.prepare('DELETE FROM sync_paths WHERE id=?').bind(Number(b.id)).run()
    return wrap(null)
  }
  // 同步操作 → 触发 Actions
  if (/^\/api\/sync\/path\/(start|full-start|stop|toggle-cron)$/.test(path) && method === 'POST') {
    const id = Number(path.split('/')[3])
    const action = path.split('/').pop()
    await dispatchAction(env, { job: 'sync', action, id })
    if (action === 'toggle-cron') {
      await env.DB.prepare('UPDATE sync_paths SET enable_cron = CASE WHEN enable_cron=1 THEN 0 ELSE 1 END WHERE id=?').bind(id).run()
    }
    return wrap({ started: action !== 'stop' })
  }
  if (/^\/api\/sync\/path\/\d+\/scrape-paths$/.test(path)) {
    if (method === 'GET') return wrap([])
    return wrap(null)
  }
  if (path === '/api/directory-upload/rules' && method === 'GET') return wrap([])
  if (path.startsWith('/api/directory-upload/') && method === 'POST') return wrap(null)

  // ===== 同步记录 =====
  if (path === '/api/sync/records' && method === 'GET') {
    const page = Number(url.searchParams.get('page') || 1)
    const pageSize = Number(url.searchParams.get('page_size') || 20)
    const r = await env.DB.prepare('SELECT * FROM sync_records ORDER BY created_at DESC LIMIT ? OFFSET ?').bind(pageSize, (page - 1) * pageSize).all()
    const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM sync_records').first()
    return wrap({ records: r.results || [], list: r.results || [], total: Number(c?.n || 0) })
  }
  if (path === '/api/sync/task') {
    const r = await env.DB.prepare('SELECT * FROM sync_records WHERE sync_path_id=? ORDER BY created_at DESC LIMIT 1').bind(Number(url.searchParams.get('sync_id') || 0)).first()
    return wrap(r || null)
  }
  if (path === '/api/sync/delete-records' && method === 'POST') {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    if (Array.isArray(b.ids)) {
      for (const id of b.ids) await env.DB.prepare('DELETE FROM sync_records WHERE id=?').bind(Number(id)).run()
    } else await env.DB.prepare('DELETE FROM sync_records').run()
    return wrap(null)
  }
  if (path === '/api/sync/manual' && method === 'POST') {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    await dispatchAction(env, { job: 'sync', ...b })
    return wrap(null)
  }

  // ===== 刮削路径 =====
  if (path === '/api/scrape/pathes' && method === 'GET') {
    const r = await env.DB.prepare('SELECT * FROM scrape_paths ORDER BY created_at DESC').all()
    return wrap(rowsToScrapePaths(r.results || []))
  }
  if (/^\/api\/scrape\/pathes\/\d+$/.test(path) && method === 'GET') {
    const id = Number(path.split('/').pop())
    const r = await env.DB.prepare('SELECT * FROM scrape_paths WHERE id=?').bind(id).first()
    return wrap(r ? rowsToScrapePaths([r])[0] : null)
  }
  if (path === '/api/scrape/pathes' && method === 'POST') {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    const arr = (v: unknown) => JSON.stringify(Array.isArray(v) ? v : [])
    const t = now()
    await env.DB.prepare(`INSERT INTO scrape_paths (source_type,account_id,media_type,source_path,source_path_id,dest_path,dest_path_id,scrape_type,rename_type,enable_category,folder_name_template,file_name_template,delete_keyword,min_video_file_size,video_ext_list,enable_ai,ai_prompt,exclude_no_image_actor,force_delete_source_path,enable_cron,cron_expression,max_threads,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(String(b.source_type || '115'), Number(b.account_id || 0), String(b.media_type || 'movie'), String(b.source_path || ''), String(b.source_path_id || ''),
        String(b.dest_path || ''), String(b.dest_path_id || ''), String(b.scrape_type || ''), String(b.rename_type || ''), Number(b.enable_category || 0),
        String(b.folder_name_template || ''), String(b.file_name_template || ''), arr(b.delete_keyword), Number(b.min_video_file_size || 0), arr(b.video_ext_list),
        String(b.enable_ai || ''), String(b.ai_prompt || ''), Number(b.exclude_no_image_actor || 0), Number(b.force_delete_source_path || 0),
        Number(b.enable_cron || 0), String(b.cron_expression || ''), Number(b.max_threads || 1), t, t).run()
    return wrap(null)
  }
  if (/^\/api\/scrape\/pathes\/\d+$/.test(path) && method === 'DELETE') {
    const id = Number(path.split('/').pop())
    await env.DB.prepare('DELETE FROM scrape_paths WHERE id=?').bind(id).run()
    return wrap(null)
  }
  if (/^\/api\/scrape\/pathes\/\d+\/(start|stop|toggle-cron)$/.test(path) && method === 'POST') {
    const id = Number(path.split('/')[3])
    const action = path.split('/').pop()
    await dispatchAction(env, { job: 'scrape', action, id })
    return wrap({ started: action !== 'stop' })
  }
  if (/^\/api\/scrape\/(sync-pathes|pathes\/supplement-mediainfo)/.test(path)) {
    if (method === 'GET') return wrap([])
    return wrap(null)
  }

  // ===== 刮削记录 =====
  if (path === '/api/scrape/records' && method === 'GET') {
    const page = Number(url.searchParams.get('page') || 1)
    const pageSize = Number(url.searchParams.get('pageSize') || 20)
    const r = await env.DB.prepare('SELECT * FROM scrape_records ORDER BY created_at DESC LIMIT ? OFFSET ?').bind(pageSize, (page - 1) * pageSize).all()
    const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM scrape_records').first()
    return wrap({ list: r.results || [], records: r.results || [], total: Number(c?.n || 0) })
  }
  if (path === '/api/scrape/re-scrape' && method === 'POST') {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    await dispatchAction(env, { job: 'scrape', ...b })
    return wrap(null)
  }
  if (path === '/api/scrape/records' && method === 'DELETE') return wrap(null)
  if (/^\/api\/scrape\/(clear-failed|truncate-all|finish|rename-failed)/.test(path) && method === 'POST') return wrap(null)

  // ===== 设置类（默认配置，让页面不报错）=====
  if (path === '/api/scrape/tmdb' && method === 'GET') {
    return wrap({ tmdb_url: 'https://api.themoviedb.org/3', tmdb_image_url: 'https://image.tmdb.org/t/p', tmdb_enable_proxy: 0, tmdb_api_key: '', tmdb_access_token: '', fanart_api_key: '', tmdb_language: 'zh-CN', tmdb_image_language: 'zh-CN' })
  }
  if (path === '/api/scrape/ai-settings' && method === 'GET') {
    return wrap({ ai_base_url: '', ai_api_key: '', ai_model_name: '', ai_timeout: 30 })
  }
  if (/^\/api\/scrape\/(language|countries|movie-genre|tvshow-genre|movie-categories|tvshow-categories)$/.test(path)) {
    if (method === 'GET') return wrap([])
    return wrap(null)
  }
  if (path === '/api/setting/strm-config') {
    if (method === 'GET') return wrap({ local_proxy: 0, strm_base_url: '', cron: '', min_video_size: 0, video_ext_arr: [], meta_ext_arr: [], exclude_name_arr: [], exclude_name_regex_arr: [], upload_meta: 0, download_meta: 0, delete_dir: 0, add_path: 0, check_meta_mtime: 0 })
    return wrap(null)
  }
  if (path === '/api/setting/threads') {
    if (method === 'GET') return wrap({ file_detail_threads: 2 })
    return wrap(null)
  }
  if (path === '/api/setting/log') {
    if (method === 'GET') return wrap({ level: 'info' })
    return wrap(null)
  }
  if (path === '/api/setting/http-proxy') {
    if (method === 'GET') return wrap({ http_proxy: '' })
    return wrap(null)
  }
  if (path === '/api/setting/emby-config') {
    if (method === 'GET') return wrap({ emby_url: '', api_key: '' })
    return wrap(null)
  }
  if (path === '/api/setting/cron') return wrap({ next_time: '' })
  if (path === '/api/cron/validate' && method === 'POST') return wrap({ valid: true })
  if (/^\/api\/setting\/(.*test.*|emby\/parse)$/.test(path) && method === 'POST') return wrap({ success: true })

  // AV / 欧美（非包络响应！组件直接读 res.data）
  if (/^\/api\/(avscrape|aven)\//.test(path)) {
    const mod = path.split('/')[2]
    const sub = path.split('/')[3]
    if (method === 'GET') {
      if (sub === 'library' || sub === 'paths' || sub === 'tasks') return jsonResp({ list: [], total: 0 })
      if (sub === 'config') return jsonResp({})
      return jsonResp({ list: [], total: 0 })
    }
    return jsonResp({ success: true })
  }

  // Emby 代理配置（演员联动页）
  if (path === '/api/emby-proxy-config') {
    if (method === 'GET') return wrap({ enabled: false, emby_url: '', api_key: '' })
    return wrap(null)
  }
  if (/^\/api\/emby-proxy\//.test(path)) return jsonResp({ list: [], Items: [], total: 0 })

  // 用户 / 会话 / API Keys
  if (path === '/api/user/info') return wrap({ id: '1', username: 'admin', email: '', role: 'admin' })
  if (path === '/api/user/two-factor/status') return wrap({ enabled: false })
  if (path === '/api/user/sessions') return wrap([])
  if (path === '/api/api-keys') {
    if (method === 'GET') return wrap([])
    return wrap({ id: 1, key: '' })
  }

  // 队列
  if (/^\/api\/(upload|download)\/queue$/.test(path)) return wrap({ list: [], total: 0 })
  if (/^\/api\/(upload|download)\/queue\/status$/.test(path)) return wrap({ pending: 0, processing: 0 })

  // 文件管理
  if (path === '/api/path/sort-options') return wrap([])
  if (path === '/api/path/files' || path === '/api/path/list') return wrap([])
  if (path === '/api/path/create' || path === '/api/sync/manual') return wrap(null)

  // 通知（code=0 契约）
  if (path === '/api/setting/notification/channels') return jsonResp({ code: 0, message: 'ok', data: [] })
  if (path === '/api/setting/notification/rules') return jsonResp({ code: 0, message: 'ok', data: [] })

  // 备份
  if (path === '/api/backup/config') return wrap({ enabled: false })
  if (path === '/api/backup/list') return wrap([])
  if (path === '/api/backup/status') return wrap({ running: false })

  // 更新
  if (path === '/api/update/last') return wrap({ version: 'v0.1.0-worker', date: '2026-11-30' })
  if (path === '/api/update/progress') return wrap({ running: false, progress: 0 })

  // 日志 / SSE：返回空流，避免报错
  if (path.includes('/stream') || path === '/api/logs/stream' || path === '/api/events/stream') {
    return new Response('', { headers: { 'content-type': 'text/event-stream' } })
  }
  if (path === '/api/logs/old') return wrap([])

  // 兜底：未实现的 GET 返回空，写操作返回成功，避免页面报错
  if (method === 'GET') return wrap(null)
  return wrap(null)
}

async function dispatchAction(env: Env, payload: unknown) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return
  await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/dispatches`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'qms-worker',
    },
    body: JSON.stringify({ event_type: 'qms-job', client_payload: payload }),
  }).catch(() => {})
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, url, env)
      } catch (e) {
        return jsonResp(fail((e as Error).message), 500)
      }
    }
    return env.ASSETS.fetch(request)
  },
}
