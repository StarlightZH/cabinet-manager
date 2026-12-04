/**
 * 前端数据层。
 *
 * 分工：
 *   store  —— 一份内存镜像（locations / items 全量），外加一个版本号
 *   选择器 —— 纯函数，直接读镜像，页面里到处同步调用
 *   写操作 —— 打后端接口，成功后更新镜像并 bump 版本号
 *
 * 为什么全量放内存：家庭规模几百条位置、几千件物品，一次拉完也就
 * 一两百 KB。换来的是搜索、统计、路径拼接全部零延迟，代码也简单得多。
 */
import { useSyncExternalStore } from 'react'
import { api } from './api.js'

/* ------------------------------------------------------------------ *
 * 镜像
 * ------------------------------------------------------------------ */

export const locations = []
export const items = []

let version = 0
const listeners = new Set()

function emit() {
  version++
  for (const fn of listeners) fn()
}

function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** 在 App 顶层调用一次，任何数据变化都会触发整棵树重渲染 */
export function useDb() {
  return useSyncExternalStore(subscribe, () => version, () => version)
}

function replaceAll(nextLocations, nextItems) {
  if (nextLocations) {
    locations.length = 0
    locations.push(...nextLocations)
  }
  if (nextItems) {
    items.length = 0
    items.push(...nextItems)
  }
  emit()
}

/** 从后端拉全量，覆盖镜像 */
export async function refresh() {
  const data = await api.state()
  replaceAll(data.locations, data.items)
  return data
}

export function getVersion() {
  return version
}

/* ------------------------------------------------------------------ *
 * 常量
 * ------------------------------------------------------------------ */

export const TINTS = ['#e9dfcd', '#dfe8dc', '#e2dff0', '#f0dedb', '#dde5ef', '#efe6d3']
export const CATEGORIES = ['药品', '日用品', '食品', '工具', '文具', '电子', '衣物', '其他']
export const UNITS = ['件', '盒', '瓶', '包', '袋', '支', '片', '卷', '本', '套', '条', '个', '副', '块', '根', '台', '节']

/* ------------------------------------------------------------------ *
 * 日期与临期
 * ------------------------------------------------------------------ */

const DAY = 86400000

/** 今天零点。每次现算，页面开着跨天也不会算错 */
function todayStart() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

export function daysUntil(dateStr) {
  if (!dateStr) return null
  return Math.round((new Date(dateStr + 'T00:00:00') - todayStart()) / DAY)
}

/** 实际到期日：min(到期日, 开封日 + 开封后可用天数) */
export function effectiveExpiry(item) {
  if (!item.isMedicine) return null
  const dates = []
  if (item.expireOn) dates.push(item.expireOn)
  if (item.openedOn && item.shelfLifeDays) {
    const d = new Date(new Date(item.openedOn + 'T00:00:00').getTime() + item.shelfLifeDays * DAY)
    dates.push(d.toISOString().slice(0, 10))
  }
  if (!dates.length) return null
  return dates.sort()[0]
}

export function expiryState(item) {
  const d = daysUntil(effectiveExpiry(item))
  if (d === null) return null
  if (d < 0) return { level: 'danger', days: d, text: `已过期 ${Math.abs(d)} 天` }
  if (d <= 30) return { level: 'warn', days: d, text: `还剩 ${d} 天` }
  if (d <= 90) return { level: 'warn-soft', days: d, text: `还剩 ${d} 天` }
  return { level: 'ok', days: d, text: `还剩 ${d} 天` }
}

/* ------------------------------------------------------------------ *
 * 选择器（全部同步，读内存镜像）
 * ------------------------------------------------------------------ */

export const byId = (id) => locations.find((l) => l.id === id) || null

export function children(id) {
  return locations.filter((l) => l.parentId === id).sort((a, b) => a.sort - b.sort)
}

export function pathOf(id) {
  const out = []
  let cur = byId(id)
  let guard = 0
  while (cur && guard++ < 40) {
    out.unshift(cur)
    cur = cur.parentId ? byId(cur.parentId) : null
  }
  return out
}

export function pathText(id) {
  return pathOf(id).map((l) => l.name).join(' › ')
}

/**
 * 位置的规范地址。房间、柜体、格子各有各的页面，
 * 任何地方要链到某个位置都用它，别自己拼字符串。
 */
export function hrefOf(id) {
  const l = byId(id)
  if (!l) return '/'
  if (l.kind === 'room') return '/room/' + l.id
  if (l.kind === 'cabinet') return '/cabinet/' + l.id
  return '/loc/' + l.id
}

/**
 * 上一级页面的地址 —— 左上角「返回」按层级走，而不是按浏览历史。
 * 从 URL 直接进来、扫码进来，都不会因为"没有上一页"退到站外。
 */
export function parentHrefOf(id) {
  const l = byId(id)
  if (!l) return '/'
  if (l.kind === 'room') return '/locations'   // 房间的上级是位置总览
  const p = l.parentId ? byId(l.parentId) : null
  return p ? hrefOf(p.id) : '/'
}

export function itemsOf(locId) {
  return items.filter((i) => i.locId === locId)
}

/** 该位置及其所有子孙位置的物品 */
export function itemsDeep(locId) {
  const ids = new Set([locId])
  let frontier = [locId]
  while (frontier.length) {
    const next = []
    for (const f of frontier) {
      for (const c of children(f)) {
        ids.add(c.id)
        next.push(c.id)
      }
    }
    frontier = next
  }
  return items.filter((i) => ids.has(i.locId))
}

export function countOf(locId) {
  return itemsDeep(locId).reduce((s, i) => s + i.qty, 0)
}

export function cabinetsIn(roomId) {
  return children(roomId).filter((l) => l.kind === 'cabinet')
}

export const allCabinets = () => locations.filter((l) => l.kind === 'cabinet')
export const allRooms = () => locations.filter((l) => l.kind === 'room').sort((a, b) => a.sort - b.sort)

export function unplacedCells(cabinetId) {
  return children(cabinetId).filter((l) => l.cellRow == null)
}

export function expiryBuckets() {
  const meds = items
    .filter((i) => i.isMedicine)
    .map((i) => ({ item: i, st: expiryState(i) }))
    .filter((x) => x.st)
  return {
    expired: meds.filter((x) => x.st.days < 0).sort((a, b) => a.st.days - b.st.days),
    d30: meds.filter((x) => x.st.days >= 0 && x.st.days <= 30).sort((a, b) => a.st.days - b.st.days),
    d90: meds.filter((x) => x.st.days > 30 && x.st.days <= 90).sort((a, b) => a.st.days - b.st.days),
  }
}

export function searchItems(q) {
  const k = (q || '').trim().toLowerCase()
  if (!k) return []
  return items
    .map((i) => ({ item: i, path: pathText(i.locId) }))
    .filter(({ item, path }) =>
      item.name.toLowerCase().includes(k) ||
      (item.note || '').toLowerCase().includes(k) ||
      path.toLowerCase().includes(k)
    )
}

export const totals = () => ({
  locations: locations.filter((l) => l.kind !== 'room').length,
  items: items.reduce((s, i) => s + i.qty, 0),
  medicines: items.filter((i) => i.isMedicine).length,
})

export function siblingsOf(parentId) {
  return parentId
    ? children(parentId)
    : locations.filter((l) => !l.parentId).sort((a, b) => a.sort - b.sort)
}

/** 自己 + 全部子孙的 id */
export function descendantIds(id) {
  const out = [id]
  let frontier = [id]
  while (frontier.length) {
    const next = []
    for (const f of frontier) {
      for (const c of children(f)) {
        out.push(c.id)
        next.push(c.id)
      }
    }
    frontier = next
  }
  return out
}

/** 该位置能否直接放置物品：收纳格、收纳盒，且不是电器位 */
export function canHoldItems(loc) {
  if (!loc || loc.fixture) return false
  if (loc.kind === 'shelf' || loc.kind === 'container') return true
  if (loc.kind === 'cabinet' && children(loc.id).length === 0) return true
  return false
}

/** 该位置该显示什么图标名 */
export function iconKind(loc) {
  if (!loc) return 'box'
  if (loc.kind === 'room') return 'home'
  if (loc.kind === 'cabinet') return 'box'
  return 'layers'
}

/* ------------------------------------------------------------------ *
 * 写操作 —— 打后端，成功后同步镜像
 * ------------------------------------------------------------------ */

export async function addLocation(patch) {
  const loc = await api.createLocation(patch)
  locations.push(loc)
  emit()
  return loc
}

export async function updateLocation(id, patch) {
  const loc = await api.patchLocation(id, patch)
  const idx = locations.findIndex((l) => l.id === id)
  if (idx >= 0) locations[idx] = loc
  else locations.push(loc)
  emit()
  return loc
}

/** 删除位置（后端连带删子孙与物品），返回删除规模供界面提示 */
export async function deleteLocation(id) {
  const result = await api.deleteLocation(id)
  // 子孙 id 前端能算，但以服务端结果为准更省事：直接重拉
  await refresh()
  return result
}

/** 批量保存柜体布局，后端返回全量快照 */
export async function saveLayout(cabId, payload) {
  const data = await api.saveLayout(cabId, payload)
  replaceAll(data.locations, data.items)
  return data
}

export async function autoFill(cabId) {
  const data = await api.autofill(cabId)
  replaceAll(data.locations, data.items)
  return data.filled
}

export async function addItem(fields) {
  const item = await api.createItem(fields)
  items.unshift(item)
  emit()
  return item
}

export async function updateItem(id, fields) {
  const item = await api.updateItem(id, fields)
  const idx = items.findIndex((i) => i.id === id)
  if (idx >= 0) items[idx] = item
  emit()
  return item
}

export async function removeItem(id) {
  await api.deleteItem(id)
  const idx = items.findIndex((i) => i.id === id)
  if (idx >= 0) items.splice(idx, 1)
  emit()
}

/* ------------------------------------------------------------------ *
 * 杂项
 * ------------------------------------------------------------------ */

/** 二维码图片地址（真二维码，后端生成） */
export function qrUrl(token, size = 320) {
  return token ? `/api/qr/${token}.png?size=${size}` : null
}

/** 图片相对路径 → 可访问的 URL */
export const mediaUrl = (relPath) => (relPath ? `/media/${relPath}` : null)
