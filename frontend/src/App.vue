<script setup lang="ts">
import { onMounted, ref } from 'vue'

const password = ref('')
const loggedIn = ref(false)
const message = ref('')
const jobType = ref('sync')
const payload = ref('{\n  "source": "115",\n  "path": "/SDHQ"\n}')

const checkStatus = async () => {
  try {
    const res = await fetch('/api/status')
    if (res.ok) {
      loggedIn.value = true
      return
    }
  } catch (_) {}
  loggedIn.value = false
}

const login = async () => {
  const res = await fetch('/api/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: password.value }),
  })
  const data = await res.json().catch(() => ({}))
  if (res.ok) {
    loggedIn.value = true
    message.value = '登录成功'
  } else {
    message.value = data.error || '登录失败'
  }
}

const submitJob = async () => {
  message.value = '提交中…'
  try {
    let parsed: Record<string, unknown>
    try {
      parsed = JSON.parse(payload.value || '{}')
    } catch {
      throw new Error('JSON 格式错误')
    }
    const res = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ job: jobType.value, ...parsed }),
    })
    const data = await res.json().catch(() => ({}))
    message.value = res.ok
      ? '任务已提交到 GitHub Actions，可到仓库 Actions 页查看进度'
      : data.error || '提交失败'
  } catch (error) {
    message.value = (error as Error).message
  }
}

onMounted(checkStatus)
</script>

<template>
  <div class="container">
    <h1>QMS Worker</h1>
    <p>前端交互运行在 Cloudflare Worker，重任务由 GitHub Actions 执行。</p>

    <div v-if="!loggedIn" class="card">
      <h2>登录</h2>
      <label for="pwd">访问密码</label>
      <input id="pwd" v-model="password" type="password" placeholder="输入 Worker 访问密码" />
      <div class="row" style="margin-top: 12px">
        <button @click="login">登录</button>
      </div>
      <div class="msg">{{ message }}</div>
    </div>

    <template v-else>
      <div class="card">
        <h2>触发任务</h2>
        <label for="job">任务类型</label>
        <select id="job" v-model="jobType">
          <option value="sync">网盘同步</option>
          <option value="strm">STRM 生成</option>
          <option value="scrape">媒体刮削</option>
        </select>
        <label for="payload">任务参数（JSON）</label>
        <textarea id="payload" v-model="payload" rows="8" style="width:100%;box-sizing:border-box;padding:8px"></textarea>
        <div class="row" style="margin-top: 12px">
          <button @click="submitJob">提交到 GitHub Actions</button>
        </div>
        <div class="msg">{{ message }}</div>
      </div>

      <div class="card">
        <h2>说明</h2>
        <ul>
          <li>保留功能：115 / 百度 / OpenList 同步、STRM 生成、媒体刮削。</li>
          <li>已精简：Emby、通知、备份、桌面托盘、内置数据库等重状态模块。</li>
          <li>在 Cloudflare Worker 的 Settings → Variables 中配置 GITHUB_TOKEN、GITHUB_REPO、ACCESS_PASSWORD。</li>
        </ul>
      </div>
    </template>
  </div>
</template>
