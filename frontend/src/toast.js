/**
 * 轻提示。不依赖 React，任何地方（包括 catch 里）都能直接调。
 */

let host = null

function ensureHost() {
  if (host && document.body.contains(host)) return host
  host = document.createElement('div')
  host.className = 'toast-host'
  document.body.appendChild(host)
  return host
}

export function toast(message, type = 'info', ms = 2200) {
  const el = document.createElement('div')
  el.className = 'toast-item' + (type !== 'info' ? ' ' + type : '')
  el.textContent = message
  ensureHost().appendChild(el)

  requestAnimationFrame(() => el.classList.add('in'))
  setTimeout(() => {
    el.classList.remove('in')
    setTimeout(() => el.remove(), 260)
  }, ms)

  return el
}

/** 统一的错误提示：ApiError 有 message，其他情况兜底文案 */
export function toastError(err) {
  toast(err?.message || '操作失败了，稍后再试', 'error', 3200)
}
