interface Env {
  ASSETS: Fetcher
  GITHUB_TOKEN: string
  GITHUB_REPO: string
  ACCESS_PASSWORD: string
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })

async function authorized(request: Request, env: Env): Promise<boolean> {
  const cookie = request.headers.get('cookie') ?? ''
  if (cookie.includes(`qms_auth=${encodeURIComponent(env.ACCESS_PASSWORD)}`)) return true
  const auth = request.headers.get('authorization')
  return !!auth && auth === `Bearer ${env.ACCESS_PASSWORD}`
}

async function dispatch(payload: unknown, env: Env) {
  const response = await fetch(
    `https://api.github.com/repos/${env.GITHUB_REPO}/dispatches`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.GITHUB_TOKEN}`,
        accept: 'application/vnd.github+json',
        'user-agent': 'qms-worker',
      },
      body: JSON.stringify({ event_type: 'qms-job', client_payload: payload }),
    },
  )
  if (!response.ok) {
    const text = await response.text()
    throw new Error(`GitHub API ${response.status}: ${text}`)
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname.startsWith('/api/')) {
      if (!env.GITHUB_TOKEN || !env.GITHUB_REPO || !env.ACCESS_PASSWORD) {
        return json({ error: 'Worker 未配置 GITHUB_TOKEN / GITHUB_REPO / ACCESS_PASSWORD' }, 500)
      }
      // 登录接口必须先于授权检查，否则未登录时无法登录
      if (url.pathname === '/api/login' && request.method === 'POST') {
        const body = await request.json().catch(() => ({})) as { password?: string }
        if (body.password !== env.ACCESS_PASSWORD) return json({ error: '密码错误' }, 401)
        return new Response(null, {
          headers: {
            'set-cookie': `qms_auth=${encodeURIComponent(env.ACCESS_PASSWORD)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`,
          },
        })
      }
      if (!(await authorized(request, env))) {
        return json({ error: '未授权' }, 401)
      }
      if (url.pathname === '/api/status') {
        return json({ ok: true, repo: env.GITHUB_REPO })
      }
      if (url.pathname === '/api/jobs' && request.method === 'POST') {
        const body = await request.json().catch(() => ({})) as Record<string, unknown>
        try {
          await dispatch(body, env)
          return json({ ok: true })
        } catch (error) {
          return json({ error: (error as Error).message }, 502)
        }
      }
      return json({ error: 'not found' }, 404)
    }

    return env.ASSETS.fetch(request)
  },
}
