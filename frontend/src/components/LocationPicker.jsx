import React, { useEffect, useMemo, useState } from 'react'
import { Icon } from './ui.jsx'
import { byId, children, itemsOf, pathOf, pathText } from '../data.js'

/**
 * 多级级联位置选择器
 *
 * 核心规则：某一层只有唯一子项时，自动下钻到下一层（省掉一次点击）。
 * 例如「厨房」里只挂了一个「厨房吊柜」，点「厨房」后吊柜自动展开，
 * 列直接落到它的格子上，用户只需要再点一次格子。
 *
 * 自动下钻只在子项「还有下级」时发生 —— 如果唯一子项已经是末级格子，
 * 就停在那一层并预选中它（点一次「确定」即可），不会替用户做最终决定。
 */

const RECENT_KEY = 'cabinet.recentLocs'
const MAX_RECENT = 3

const kidsOf = (n) => children(n.id)
const isBranch = (n) => kidsOf(n).length > 0
/** 物品只能落在格子/收纳盒上；没有划分格子的柜子允许直接选中；电器位不收纳物品 */
const canPick = (n) =>
  !n.fixture && (n.kind === 'shelf' || n.kind === 'container' || (n.kind === 'cabinet' && !isBranch(n)))
const iconOf = (n) => (!n ? 'box' : n.kind === 'room' ? 'home' : n.kind === 'cabinet' ? 'box' : 'layers')

/** 把「祖先链」补齐为自动下钻后的展开路径 */
function normalizePath(base) {
  const path = [...base]
  const skipped = []
  while (path.length) {
    const last = path[path.length - 1]
    const ks = kidsOf(last)
    if (ks.length === 1 && kidsOf(ks[0]).length > 0) {
      path.push(ks[0])
      skipped.push(ks[0])
      continue
    }
    break
  }
  return { path, skipped }
}

/** 唯一子项是末级格子时，预先选中它 */
function autoPick(path) {
  if (!path.length) return null
  const ks = kidsOf(path[path.length - 1])
  if (ks.length === 1 && !isBranch(ks[0]) && canPick(ks[0])) return ks[0].id
  return null
}

function readRecent() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter((id) => byId(id)).slice(0, MAX_RECENT) : []
  } catch {
    return []
  }
}

function writeRecent(id) {
  try {
    const list = [id, ...readRecent().filter((x) => x !== id)].slice(0, MAX_RECENT)
    localStorage.setItem(RECENT_KEY, JSON.stringify(list))
    return list
  } catch {
    return []
  }
}

export default function LocationPicker({ value, onChange }) {
  const [open, setOpen] = useState(false)
  const [path, setPath] = useState([])
  const [skipped, setSkipped] = useState([])
  const [pick, setPick] = useState(null)
  const [recent, setRecent] = useState(readRecent)

  const cur = value ? byId(value) : null

  const cols = useMemo(() => [children(null), ...path.map((n) => kidsOf(n))], [path])

  // 打开时按当前值展开到对应层级
  const openSheet = () => {
    const anc = value ? pathOf(value).slice(0, -1) : []
    const r = normalizePath(anc)
    setPath(r.path)
    setSkipped(r.skipped)
    setPick(value ? value : autoPick(r.path))
    setOpen(true)
  }

  const close = () => setOpen(false)

  const commit = (id) => {
    if (!id) return
    onChange(id)
    setRecent(writeRecent(id))
    setOpen(false)
  }

  const jump = (i) => {
    const next = i < 0 ? [] : path.slice(0, i + 1)
    setPath(next)
    setSkipped([])
    setPick(autoPick(next))
  }

  const choose = (node, colIndex) => {
    if (!isBranch(node)) {
      if (canPick(node)) commit(node.id)
      return
    }
    const r = normalizePath([...path.slice(0, colIndex), node])
    setPath(r.path)
    setSkipped(r.skipped)
    if (canPick(node)) setPick(node.id)
    else setPick(autoPick(r.path))
  }

  // Esc 关闭 + 锁定背景滚动
  useEffect(() => {
    if (!open) return
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <>
      <button type="button" className={'loc-trigger' + (open ? ' open' : '')} onClick={openSheet} aria-haspopup="dialog">
        <span className="lt-ic"><Icon name={iconOf(cur)} size={16} /></span>
        <span className="lt-body">
          {cur ? (
            <>
              <span className="lt-anc">{pathOf(cur.id).slice(0, -1).map((n) => n.name).join(' › ')}</span>
              <span className="lt-cur">{cur.name}</span>
            </>
          ) : (
            <span className="lt-cur muted">选择位置</span>
          )}
        </span>
        <Icon name="chevron" size={15} className="lt-chev" />
      </button>

      {open && (
        <div
          className="lp-overlay"
          onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}
        >
          <div className="lp-sheet" role="dialog" aria-modal="true" aria-label="选择位置">
            <div className="lp-head">
              <h3>放在哪</h3>
              <button className="lp-close" onClick={close} aria-label="关闭"><Icon name="close" size={15} /></button>
            </div>

            {recent.length > 0 && (
              <div className="lp-recent">
                <span className="lp-recent-lbl">最近</span>
                {recent.map((id) => byId(id)).filter(Boolean).map((n) => (
                  <button
                    key={n.id}
                    className={'lp-recent-item' + (value === n.id ? ' on' : '')}
                    onClick={() => commit(n.id)}
                  >
                    {n.name}
                  </button>
                ))}
              </div>
            )}

            <div className="lp-crumbs">
              <button className={path.length ? '' : 'on'} onClick={() => jump(-1)}>全部</button>
              {path.map((n, i) => (
                <React.Fragment key={n.id}>
                  <span className="sep">›</span>
                  <button className={i === path.length - 1 ? 'on' : ''} onClick={() => jump(i)}>{n.name}</button>
                </React.Fragment>
              ))}
            </div>

            {skipped.length > 0 && (
              <div className="lp-note">
                「{skipped.map((n) => n.name).join('、')}」是这一级唯一的位置，已自动展开
              </div>
            )}

            <div className="lp-cols">
              {cols.map((list, ci) => (
                <div className="lp-col" key={ci}>
                  {list.length === 0 && <div className="lp-empty">这里还没有下级位置</div>}
                  {list.map((n) => {
                    const branch = isBranch(n)
                    const active = pick === n.id
                    const inPath = path.some((p) => p.id === n.id)
                    const count = itemsOf(n.id).length
                    return (
                      <button
                        key={n.id}
                        className={'lp-item' + (active ? ' on' : '') + (inPath && !active ? ' in-path' : '') + (n.fixture ? ' is-fx' : '')}
                        onClick={() => choose(n, ci)}
                        title={n.fixture ? '电器位，不存放物品' : undefined}
                      >
                        <span className="nm">{n.name}</span>
                        <span className="mt">
                          {n.fixture
                            ? '电器位'
                            : branch
                              ? `${kidsOf(n).length}${n.kind === 'room' ? ' 个柜' : ' 格'}`
                              : count ? `${count} 件` : '空'}
                        </span>
                        <span className="ac">
                          {active && !branch ? <Icon name="check" size={13} /> : branch ? <Icon name="chevron" size={11} /> : null}
                        </span>
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>

            <div className="lp-foot">
              <div className="cur">
                <div className="tiny muted">放入</div>
                <div className="p">{pick ? pathText(pick) : '再选一层，落到具体格子'}</div>
              </div>
              <button className="btn primary sm" disabled={!pick} onClick={() => commit(pick)}>确定</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
