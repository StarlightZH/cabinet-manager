import React from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { countOf, expiryState, itemsOf, children, daysUntil, effectiveExpiry } from '../data.js'
import FixtureIcon from './FixtureIcon.jsx'

/* ---------------- icons ---------------- */
const P = {
  home: <><path d="M3.5 10.5 12 3.5l8.5 7" /><path d="M5.5 9.5V20h13V9.5" /></>,
  box: <><rect x="3.5" y="6.5" width="17" height="14" rx="2" /><path d="M3.5 11h17M9 6.5V3.5M15 6.5V3.5" /></>,
  search: <><circle cx="10.8" cy="10.8" r="6.3" /><path d="m15.5 15.5 4 4" /></>,
  user: <><circle cx="12" cy="8" r="3.6" /><path d="M4.8 20.2c.9-3.6 3.8-5.6 7.2-5.6s6.3 2 7.2 5.6" /></>,
  back: <path d="M14.5 5 8 12l6.5 7" />,
  chevron: <path d="m9.5 5 6.5 7-6.5 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  camera: <><path d="M3.5 8.5h3l1.5-2.2h8L17.5 8.5h3v11h-17z" /><circle cx="12" cy="14" r="3.4" /></>,
  edit: <><path d="M4 20h4l10-10-4-4L4 16z" /><path d="m14.5 5.5 4 4" /></>,
  merge: <><rect x="3.5" y="4" width="17" height="7" rx="1.6" /><path d="M12 11v4M8.5 19h7" /></>,
  split: <><rect x="3.5" y="4" width="7.5" height="7" rx="1.6" /><rect x="13" y="4" width="7.5" height="7" rx="1.6" /><path d="M12 14v6M8.5 20h7" /></>,
  undo: <><path d="M4 9h10.5a5 5 0 0 1 0 10H9" /><path d="m7.5 5.5-3.5 3.5 3.5 3.5" /></>,
  refresh: <><path d="M20.2 12a8.2 8.2 0 1 1-2.4-5.8" /><path d="M20.5 4.2v5.2h-5.2" /></>,
  wand: <><path d="m4 20 11-11" /><path d="M15.5 5.5 18.5 8.5" /><path d="M14 3.5 15 5M19 9l1.5 1M19.5 4.5 18 6M15.5 9.5 14 11" /></>,
  print: <><path d="M7 9V3.5h10V9" /><rect x="3.5" y="9" width="17" height="7.5" rx="2" /><path d="M7 16.5V21h10v-4.5" /></>,
  clock: <><circle cx="12" cy="12" r="8.2" /><path d="M12 7.5V12l3 2" /></>,
  alert: <><path d="M12 4.5 21 19.5H3z" /><path d="M12 10v4M12 16.6v.1" /></>,
  layers: <><path d="m12 3.5 8.5 4.5L12 12.5 3.5 8z" /><path d="m3.5 12.5 8.5 4.5 8.5-4.5" /></>,
  db: <><ellipse cx="12" cy="6" rx="7.5" ry="2.8" /><path d="M4.5 6v12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6" /><path d="M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8" /></>,
  export: <><path d="M12 3.5v11" /><path d="m8 10.5 4 4 4-4" /><path d="M4.5 17.5v3h15v-3" /></>,
  qr: <><rect x="3.5" y="3.5" width="6" height="6" rx="1" /><rect x="14.5" y="3.5" width="6" height="6" rx="1" /><rect x="3.5" y="14.5" width="6" height="6" rx="1" /><path d="M14.5 14.5h2.5v2.5h-2.5zM20.5 14.5v2.5M17 20.5h3.5" /></>,
  check: <path d="m5 12.6 4.6 4.6L19 7" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  plug: <><path d="M9 3.5v4.5M15 3.5v4.5" /><path d="M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0z" /><path d="M12 17v3.5" /></>,
  trash: <><path d="M4.5 7h15" /><path d="M9 7V4.5h6V7" /><path d="M6.5 7l1 13h9l1-13" /></>,
}

export function Icon({ name, size = 20, fill = 'none', className = '', style = {} }) {
  return (
    <svg
      className={'ic ' + className} width={size} height={size} viewBox="0 0 24 24"
      fill={fill} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"
      strokeLinejoin="round" style={style} aria-hidden="true"
    >
      {P[name]}
    </svg>
  )
}

/* ---------------- top bar ---------------- */
/**
 * back 传字符串 = 明确的返回目标（按层级走，推荐）；
 * 传 true = 浏览器历史后退（只在确实没有层级关系的页面用）。
 */
export function TopBar({ title, sub, back, right, children }) {
  const nav = useNavigate()
  const goBack = () => {
    if (typeof back === 'string') nav(back)
    else nav(-1)
  }
  return (
    <div className="topbar">
      {back && (
        <button className="icon-btn" onClick={goBack} aria-label="返回">
          <Icon name="back" />
        </button>
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1 style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {right}
      {children}
    </div>
  )
}

/* ---------------- thumb ---------------- */
export function Thumb({ item, size = 40, radius = 9 }) {
  const box = {
    width: size, height: size, flex: `0 0 ${size}px`,
    borderRadius: radius, background: item.tint,
  }
  if (item.thumb) {
    return (
      <img
        className="thumb-sq thumb-img"
        src={'/media/' + item.thumb}
        alt=""
        loading="lazy"
        style={box}
      />
    )
  }
  return (
    <div className="thumb-sq" style={{ ...box, fontSize: Math.round(size * 0.38) }}>
      {item.name.slice(0, 1)}
    </div>
  )
}

/* ---------------- expiry badge ---------------- */
export function ExpiryBadge({ item, compact = false }) {
  if (!item.isMedicine) return null
  const st = expiryState(item)
  if (!st) return null
  const cls = st.days < 0 ? 'danger' : st.days <= 30 ? 'warn' : st.days <= 90 ? 'warn' : 'ok'
  if (compact) {
    if (st.days > 90) return null
    return (
      <span className={'badge ' + cls}>
        <Icon name="clock" size={11} />
        {st.days < 0 ? '已过期' : `${st.days}天`}
      </span>
    )
  }
  return <span className={'badge ' + cls}><Icon name="clock" size={11} />{st.text}</span>
}

/* ---------------- cabinet grid ---------------- */
export function CabinetGrid({ cabinet, onCellClick, selectedIds = [], editable = false, onToggle }) {
  const kids = children(cabinet.id)
  const placed = kids.filter((k) => k.cellRow != null)
  const rows = cabinet.rows || 3
  const cols = cabinet.cols || 3

  const occupied = new Set()
  for (const k of placed) {
    for (let r = 0; r < (k.rowSpan || 1); r++) {
      for (let c = 0; c < (k.colSpan || 1); c++) {
        occupied.add(`${k.cellRow + r}-${k.cellCol + c}`)
      }
    }
  }
  const holes = []
  for (let r = 1; r <= rows; r++) {
    for (let c = 1; c <= cols; c++) {
      if (!occupied.has(`${r}-${c}`)) holes.push({ r, c })
    }
  }

  return (
    <div className="cabinet-frame">
      <div className="cabinet-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {placed.map((cell) => {
          const its = itemsOf(cell.id)
          const qty = countOf(cell.id)
          const worst = its
            .filter((i) => i.isMedicine)
            .map((i) => daysUntil(effectiveExpiry(i)))
            .filter((d) => d !== null)
            .sort((a, b) => a - b)[0]
          const sel = selectedIds.includes(cell.id)
          const urgent = worst !== undefined && worst !== null && worst <= 90
          const fx = cell.fixture
          return (
            <button
              key={cell.id}
              className={'cell' + (sel ? ' selected' : '') + (fx ? ' fixture' : '') + (urgent ? (worst < 0 ? ' urgent-danger' : ' urgent-warn') : '')}
              style={{
                gridColumn: `${cell.cellCol} / span ${cell.colSpan || 1}`,
                gridRow: `${cell.cellRow} / span ${cell.rowSpan || 1}`,
              }}
              onClick={() => (editable && onToggle ? onToggle(cell.id) : onCellClick && onCellClick(cell))}
            >
              {fx ? (
                <>
                  <div className="fx-body"><FixtureIcon name={fx} /></div>
                  <div className="nm">{cell.name}</div>
                </>
              ) : (
                <>
                  <div className="thumbs">
                    {its.slice(0, 4).map((it) => (
                      <div key={it.id} className="thumb" style={{ background: it.tint }}>
                        {it.thumb
                          ? <img src={'/media/' + it.thumb} alt="" loading="lazy" />
                          : it.name.slice(0, 1)}
                      </div>
                    ))}
                  </div>
                  <div>
                    <div className="nm">{cell.name}</div>
                    <div className="ct">
                      {qty} 件
                      {urgent && (
                        <span style={{ color: worst < 0 ? 'var(--red)' : 'var(--amber)', marginLeft: 5, fontWeight: 500 }}>
                          · {worst < 0 ? '已过期' : `${worst}天`}
                        </span>
                      )}
                    </div>
                  </div>
                </>
              )}
            </button>
          )
        })}
        {holes.map((h) => (
          <div
            key={`h${h.r}-${h.c}`}
            className="cell empty"
            style={{ gridColumn: `${h.c}`, gridRow: `${h.r}` }}
          >
            空格
          </div>
        ))}
      </div>
    </div>
  )
}

/* ---------------- mini cabinet preview ---------------- */
export function MiniCabinet({ cabinet, height = 84 }) {
  const rows = cabinet.rows || 3
  const cols = cabinet.cols || 3
  const gap = 3
  const rowH = (height - (rows - 1) * gap) / rows
  const kids = children(cabinet.id).filter((k) => k.cellRow != null)
  return (
    <div
      className="mini"
      style={{
        gridTemplateColumns: `repeat(${cols}, 1fr)`,
        gridAutoRows: `${rowH}px`,
        gap,
      }}
    >
      {kids.map((k) => (
        <i
          key={k.id}
          className={(itemsOf(k.id).length ? 'filled' : '') + (k.fixture ? ' fx' : '')}
          style={{
            gridColumn: `${k.cellCol} / span ${k.colSpan || 1}`,
            gridRow: `${k.cellRow} / span ${k.rowSpan || 1}`,
          }}
        />
      ))}
    </div>
  )
}

/* ---------------- bottom nav ---------------- */
const NAV = [
  { to: '/', label: '首页', icon: 'home' },
  { to: '/locations', label: '位置', icon: 'layers' },
  { to: '/search', label: '搜索', icon: 'search' },
  { to: '/settings', label: '我的', icon: 'user' },
]

export function BottomNav() {
  const { pathname } = useLocation()
  return (
    <nav className="nav">
      {NAV.map((n) => {
        const on = n.to === '/' ? pathname === '/' : pathname.startsWith(n.to)
        return (
          <Link key={n.to} to={n.to} className={on ? 'on' : ''}>
            <Icon name={n.icon} size={21} />
            <span>{n.label}</span>
          </Link>
        )
      })}
    </nav>
  )
}

/* ---------------- section title ---------------- */
export function Sec({ title, more, onMore }) {
  return (
    <div className="h-sec">
      <span>{title}</span>
      {more && <span className="more" onClick={onMore}>{more} ›</span>}
    </div>
  )
}
