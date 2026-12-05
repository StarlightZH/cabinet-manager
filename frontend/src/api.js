/**
 * 后端接口封装。
 *
 * 所有请求同源（前端由 FastAPI 一起托管），cookie 自动带上，
 * 所以这里不需要处理 token 存取。
 */

export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

/**
 * 连接状态。
 *
 * 家用 NAS 会重启、会断电，装到主屏以后没有地址栏也没有刷新按钮，
 * 用户只看到「点了没反应」。所以把网络层的结果记下来，让界面能明说
 * 「连不上服务」，而不是让每个操作各自弹一句 toast。
 *
 * 只有 fetch 本身抛错（断网 / 服务没起来）才算断开；4xx/5xx 说明服务在，
 * 只是这次请求被拒，不当成断连。
 */
const connListeners = new Set()
let connected = true

export function subscribeConnection(fn) {
  connListeners.add(fn)
  return () => connListeners.delete(fn)
}

export function isConnected() {
  return connected
}

function setConnected(next) {
  if (next === connected) return
  connected = next
  for (const fn of connListeners) fn(next)
}

async function req(path, { method = 'GET', body, json, cache } = {}) {
  const opts = { method, credentials: 'same-origin', headers: {} }
  if (cache) opts.cache = cache
  if (json !== undefined) {
    opts.headers['Content-Type'] = 'application/json'
    opts.body = JSON.stringify(json)
  } else if (body) {
    opts.body = body
  }

  let res
  try {
    res = await fetch(path, opts)
  } catch {
    setConnected(false)
    throw new ApiError(0, '连不上服务，检查一下是不是断网了')
  }
  setConnected(true)

  if (!res.ok) {
    let detail = `请求失败（${res.status}）`
    try {
      const data = await res.json()
      if (data?.detail) detail = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)
    } catch {
      /* 非 JSON 响应，用默认文案 */
    }
    throw new ApiError(res.status, detail)
  }

  if (res.status === 204) return null
  const ct = res.headers.get('content-type') || ''
  return ct.includes('application/json') ? res.json() : res
}

/** 把普通对象转成 FormData，null / undefined / false 之外的都拼上 */
function toForm(fields) {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) {
    if (v === null || v === undefined) continue
    fd.append(k, typeof v === 'boolean' ? String(v) : v)
  }
  return fd
}

export const api = {
  // ---- 认证 ----
  bootstrap: () => req('/api/bootstrap'),
  setup: (data) => req('/api/setup', { method: 'POST', json: data }),
  login: (username, password) => req('/api/login', { method: 'POST', json: { username, password } }),
  logout: () => req('/api/logout', { method: 'POST' }),
  me: () => req('/api/me'),
  version: () => req('/api/version', { cache: 'no-store' }),

  // ---- 全量数据 ----
  state: () => req('/api/state'),
  status: () => req('/api/status'),

  // ---- 位置 ----
  createLocation: (patch) => req('/api/locations', { method: 'POST', json: patch }),
  patchLocation: (id, patch) => req(`/api/locations/${id}`, { method: 'PATCH', json: patch }),
  deleteLocation: (id) => req(`/api/locations/${id}`, { method: 'DELETE' }),
  saveLayout: (cabId, payload) => req(`/api/cabinets/${cabId}/layout`, { method: 'PUT', json: payload }),
  autofill: (cabId) => req(`/api/cabinets/${cabId}/autofill`, { method: 'POST' }),

  // ---- 物品 ----
  createItem: (fields) => req('/api/items', { method: 'POST', body: toForm(fields) }),
  updateItem: (id, fields) => req(`/api/items/${id}`, { method: 'PATCH', body: toForm(fields) }),
  deleteItem: (id) => req(`/api/items/${id}`, { method: 'DELETE' }),
  moveItem: (id, locId) => req(`/api/items/${id}/move`, { method: 'POST', body: toForm({ locationId: locId }) }),

  // ---- 扫码落地 ----
  resolve: (token) => req(`/api/resolve/${token}`),

  // ---- 拍照识别 ----
  // 图片走 multipart；engine 是 rapidocr / tesseract，选哪个由前端决定
  recognize: (file) => {
    const fd = new FormData()
    fd.append('file', file)
    return req('/api/recognize', { method: 'POST', body: fd })
  },

  // ---- 备份 / 导出 ----
  backups: () => req('/api/backups'),
  doBackup: () => req('/api/backups', { method: 'POST' }),
  purge: (confirm) => req('/api/admin/purge', { method: 'POST', json: { confirm } }),

  // ---- 账号 ----
  users: () => req('/api/users'),
  createUser: (data) => req('/api/users', { method: 'POST', json: data }),
  patchUser: (id, data) => req(`/api/users/${id}`, { method: 'PATCH', json: data }),
  deleteUser: (id) => req(`/api/users/${id}`, { method: 'DELETE' }),
}
