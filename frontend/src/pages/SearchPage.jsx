import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Icon, TopBar, Thumb, ExpiryBadge } from '../components/ui.jsx'
import { searchItems, CATEGORIES, byId, pathText } from '../data.js'

const SUGGEST = ['布洛芬', '创可贴', '药箱', '充电线', '冬被', '挂面']

/**
 * 搜索页。
 *
 * 带着 ?q= 进来（首页搜索框已经打了一半）就地接着打：自动聚焦、光标落末尾。
 * 从底部导航空手进来则不动焦点——以前一进页面就弹键盘，把「常搜的」全挡住了。
 */
export default function SearchPage() {
  const nav = useNavigate()
  const [sp] = useSearchParams()
  const [q, setQ] = useState(() => sp.get('q') || '')
  const [cat, setCat] = useState('全部')
  const inputRef = useRef(null)
  const carried = !!sp.get('q')

  useEffect(() => {
    if (!carried) return
    const el = inputRef.current
    if (!el) return
    el.focus()
    // 光标放到词尾，接着往下打
    const n = el.value.length
    try { el.setSelectionRange(n, n) } catch { /* 某些输入法不支持，忽略 */ }
  }, [carried])

  const all = useMemo(() => searchItems(q), [q])
  const results = all.filter((r) => cat === '全部' || r.item.category === cat)

  return (
    <>
      <div className="page-head search-wrap" style={{ position: 'sticky', top: 0, background: 'rgba(246,243,237,.94)', backdropFilter: 'blur(14px)', zIndex: 20, paddingBottom: 12 }}>
        <div className="searchbar active" style={{ marginTop: 8 }}>
          <Icon name="search" size={17} />
          <input
            ref={inputRef}
            placeholder="搜物品、抽屉、药箱…"
            value={q}
            autoComplete="off"
            enterKeyHint="search"
            onChange={(e) => setQ(e.target.value)}
          />
          {q && (
            <button
              className="searchbar-x"
              aria-label="清空"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setQ('')}
            >×</button>
          )}
        </div>
        {q && (
          <div className="chips" style={{ marginTop: 10 }}>
            {['全部', ...CATEGORIES].map((c) => (
              <button key={c} className={'chip' + (cat === c ? ' on' : '')} onClick={() => setCat(c)}>{c}</button>
            ))}
          </div>
        )}
      </div>

      <div className="page search-wrap" style={{ paddingTop: 4 }}>
        {!q && (
          <>
            <div className="h-sec" style={{ marginTop: 10 }}><span>常搜的</span></div>
            <div className="chips" style={{ flexWrap: 'wrap' }}>
              {SUGGEST.map((s) => (
                <button key={s} className="chip" onClick={() => setQ(s)}>{s}</button>
              ))}
            </div>
            <div className="card flat" style={{ background: 'var(--surface-2)', marginTop: 20 }}>
              <div className="tiny muted" style={{ lineHeight: 1.7 }}>
                搜索会同时匹配物品名称、备注和位置路径。结果里直接给出完整位置，
                不用再一层层点进去找。
              </div>
            </div>
          </>
        )}

        {q && results.length === 0 && (
          <div className="empty-state">
            没找到「{q}」
            <div className="tiny" style={{ marginTop: 6 }}>换个词试试，或者先把它录进来</div>
            <div style={{ marginTop: 16 }}>
              <button className="btn primary sm" onClick={() => nav('/item/new')}>录入这件东西</button>
            </div>
          </div>
        )}

        {q && results.length > 0 && (
          <>
            <div className="tiny muted" style={{ padding: '8px 0 10px' }}>找到 {results.length} 项</div>
            <div className="res-list">
              {results.map(({ item, path }) => (
                <button key={item.id} className="res-item" onClick={() => nav('/item/' + item.id)}>
                  <Thumb item={item} size={38} />
                  <div className="body" style={{ flex: 1, minWidth: 0 }}>
                    <div className="t" style={{ fontSize: 14.5, fontWeight: 500 }}>{item.name}</div>
                    <div className="d" style={{ fontSize: 12, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <span style={{ color: 'var(--brand)' }}>{path}</span>
                      <span style={{ color: 'var(--faint)' }}> · {item.qty} {item.unit}</span>
                    </div>
                  </div>
                  <ExpiryBadge item={item} compact />
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  )
}
