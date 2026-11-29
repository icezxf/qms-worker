// 临时脚本：把 dist 静态资源内联进 Worker，便于通过 API 单文件上传部署
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const dist = path.join(root, 'dist')

const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')
const jsFile = fs.readdirSync(path.join(dist, 'assets')).find((f) => f.endsWith('.js'))
const cssFile = fs.readdirSync(path.join(dist, 'assets')).find((f) => f.endsWith('.css'))
const js = fs.readFileSync(path.join(dist, 'assets', jsFile), 'utf8')
const css = fs.readFileSync(path.join(dist, 'assets', cssFile), 'utf8')

const assets = {
  '/': [html, 'text/html; charset=utf-8'],
  [`/assets/${jsFile}`]: [js, 'application/javascript; charset=utf-8'],
  [`/assets/${cssFile}`]: [css, 'text/css; charset=utf-8'],
}

const worker = `
const ASSETS = ${JSON.stringify(assets)};

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8' },
});

async function authorized(request, env) {
  const cookie = request.headers.get('cookie') || '';
  if (cookie.includes('qms_auth=' + encodeURIComponent(env.ACCESS_PASSWORD))) return true;
  const auth = request.headers.get('authorization');
  return !!auth && auth === 'Bearer ' + env.ACCESS_PASSWORD;
}

async function dispatch(payload, env) {
  const response = await fetch('https://api.github.com/repos/' + env.GITHUB_REPO + '/dispatches', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + env.GITHUB_TOKEN,
      accept: 'application/vnd.github+json',
      'user-agent': 'qms-worker',
    },
    body: JSON.stringify({ event_type: 'qms-job', client_payload: payload }),
  });
  if (!response.ok) throw new Error('GitHub API ' + response.status + ': ' + (await response.text()));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      if (!env.GITHUB_TOKEN || !env.GITHUB_REPO || !env.ACCESS_PASSWORD) {
        return json({ error: 'Worker 未配置 GITHUB_TOKEN / GITHUB_REPO / ACCESS_PASSWORD' }, 500);
      }
      // 登录接口必须先于授权检查，否则未登录时无法登录
      if (url.pathname === '/api/login' && request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        if (body.password !== env.ACCESS_PASSWORD) return json({ error: '密码错误' }, 401);
        return new Response(null, {
          headers: {
            'set-cookie': 'qms_auth=' + encodeURIComponent(env.ACCESS_PASSWORD) + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000',
          },
        });
      }
      if (!(await authorized(request, env))) return json({ error: '未授权' }, 401);
      if (url.pathname === '/api/status') return json({ ok: true, repo: env.GITHUB_REPO });
      if (url.pathname === '/api/jobs' && request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        try { await dispatch(body, env); return json({ ok: true }); }
        catch (e) { return json({ error: e.message }, 502); }
      }
      return json({ error: 'not found' }, 404);
    }

    const asset = ASSETS[url.pathname === '/' ? '/' : url.pathname];
    if (asset) return new Response(asset[0], { headers: { 'content-type': asset[1] } });
    return new Response('Not Found', { status: 404 });
  },
};
`

fs.writeFileSync(path.join(root, 'dist', 'worker.js'), worker.trim())
console.log('generated dist/worker.js', Buffer.byteLength(worker), 'bytes')
