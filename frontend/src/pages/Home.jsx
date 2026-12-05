import React, { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon, Thumb, Sec, MiniCabinet, ExpiryBadge } from '../components/ui.jsx'
import { toast, toastError } from '../toast.js'
import {
  expiryBuckets, totals, items, allCabinets, pathText, countOf, refresh,
} from '../data.js'

/**
 * 首页搜索框。
 *
 * 以前是个按钮：点一下先跳到搜索页，而搜索页又不再自动聚焦，等于要点两次
 * 才出键盘。现在它就是个真的输入框——就地开始打字，停 420ms 或者按回车
 * 才带着关键词跳到结果页。这样键盘不用弹一次、收一次、再弹一次。
 *
 * 拼音输入法拼到一半不能跳：中文候选还没上屏时跳过去，跳过去的就是一串
 * 拼音字母。所以组合输入期间只记状态、不排跳转，等 compositionEnd 再说。
 */
function HomeSearch({ className, style }) {
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const inputRef = useRef(null)
  const timer = useRef(0)
  const composing = useRef(false)

  useEffect(() => () => clearTimeout(timer.current), [])

  const jump = (raw) => {
    clearTimeout(timer.current)
    const v = raw.trim()
    nav('/search' + (v ? '?q=' + encodeURIComponent(v) : ''))
  }

  // 停一下就跳：不用等回车，也不会每敲一个字就把页面翻走
  const schedule = (raw) => {
    clearTimeout(timer.current)
    if (!raw.trim()) return
    timer.current = setTimeout(() => jump(raw), 420)
  }

  return (
    <div
      className={'searchbar ' + className}
      style={style}
      onClick={() => inputRef.current?.focus()}
    >
      <Icon name="search" size={17} />
      <input
        ref={inputRef}
        value={q}
        placeholder="搜物品、抽屉、药箱…"
        autoComplete="off"
        enterKeyHint="search"
        onFocus={() => { clearTimeout(timer.current) }}
        onChange={(e) => {
          setQ(e.target.value)
          if (!composing.current) schedule(e.target.value)
        }}
        onCompositionStart={() => { composing.current = true }}
        onCompositionEnd={(e) => {
          composing.current = false
          schedule(e.target.value)
        }}
        onKeyDown={(e) => { if (e.key === 'Enter') jump(q) }}
      />
      {q && (
        <button
          className="searchbar-x"
          aria-label="清空"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => { setQ(''); inputRef.current?.focus() }}
        >×</button>
      )}
    </div>
  )
}

export default function Home() {
  const nav = useNavigate()
  const [tab, setTab] = useState('d30')
  const [busy, setBusy] = useState(false)
  const b = expiryBuckets()
  const t = totals()
  const cabinets = allCabinets()
  const recent = [...items].slice(-4).reverse()

  /**
   * 手动对一次数据库。
   * 数据是整份拉在内存里的，家里另一个人刚放进去的东西不会自己出现在这。
   * 转圈至少留半秒，否则内网太快、一闪而过，看着像没点上。
   */
  const doRefresh = async () => {
    if (busy) return
    setBusy(true)
    const t0 = Date.now()
    try {
      await refresh()
      toast('已是最新')
    } catch (e) {
      toastError(e)
    } finally {
      setTimeout(() => setBusy(false), Math.max(0, 480 - (Date.now() - t0)))
    }
  }

  const list = tab === 'expired' ? b.expired : tab === 'd30' ? b.d30 : b.d90
  const urgent = b.expired.length + b.d30.length

  return (
    <>
      <div className="hero home-hero">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="greet">东西在哪，<span>问我</span></div>
          <div className="tiny muted" style={{ marginTop: 4 }}>
            家里 {t.locations} 处位置 · {t.items} 件物品
          </div>
        </div>
        <div className="hero-side">
          <HomeSearch className="home-search" />
          <button
            className={'icon-btn bordered refresh-btn' + (busy ? ' spinning' : '')}
            onClick={doRefresh}
            aria-label="刷新数据"
            title="刷新"
          >
            <Icon name="refresh" size={17} />
          </button>
        </div>
      </div>

      <div className="page" style={{ paddingTop: 14 }}>
        <HomeSearch className="home-search-sm" style={{ width: '100%' }} />

        <div className="stats">
          <div className="stat"><div className="n">{t.locations}</div><div className="l">收纳位置</div></div>
          <div className="stat"><div className="n">{t.items}</div><div className="l">物品总数</div></div>
          <div className="stat">
            <div className="n" style={{ color: urgent ? 'var(--red)' : 'inherit' }}>{t.medicines}</div>
            <div className="l">药品在册</div>
          </div>
          <div className="stat hide-sm">
            <div className="n" style={{ color: urgent ? 'var(--amber)' : 'inherit' }}>{urgent}</div>
            <div className="l">30 天内到期</div>
          </div>
        </div>

        <div className="home-cols">
          <div className="fill-col">
            <Sec title="用药提醒" more="全部" onMore={() => nav('/search')} />
            <div className="card" style={{ padding: '12px 14px' }}>
              <div className="expiry-tabs">
                <button
                  className={'expiry-tab ' + (tab === 'expired' ? 'on-danger' : '')}
                  onClick={() => setTab('expired')}
                >
                  <b>{b.expired.length}</b>已过期
                </button>
                <button
                  className={'expiry-tab ' + (tab === 'd30' ? 'on-warn' : '')}
                  onClick={() => setTab('d30')}
                >
                  <b>{b.d30.length}</b>30 天内
                </button>
                <button
                  className={'expiry-tab ' + (tab === 'd90' ? 'on-ok' : '')}
                  onClick={() => setTab('d90')}
                >
                  <b>{b.d90.length}</b>90 天内
                </button>
              </div>

              <div className="expiry-list">
                {list.length === 0 && (
                  <div className="tiny muted" style={{ padding: '14px 0' }}>这一档没有药品，挺好。</div>
                )}
                {list.slice(0, 6).map(({ item }) => (
                  <button key={item.id} className="expiry-row" onClick={() => nav('/item/' + item.id)}>
                    <Thumb item={item} size={34} radius={8} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="nm">{item.name}</div>
                      <div className="loc">{pathText(item.locId)}</div>
                    </div>
                    <ExpiryBadge item={item} compact />
                  </button>
                ))}
              </div>
              {list.length > 6 && (
                <div className="tiny muted" style={{ paddingTop: 8, textAlign: 'center' }}>
                  还有 {list.length - 6} 项
                </div>
              )}

              <div className="card-foot">
                <span>共 {t.medicines} 种药品在册</span>
                <button onClick={() => nav('/search')}>查看全部 ›</button>
              </div>
            </div>
          </div>

          <div>
            <Sec title="快捷操作" />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button className="btn primary block" onClick={() => nav('/item/new')}>
                <Icon name="plus" size={18} />放入物品
              </button>
              <button className="btn block" onClick={() => nav('/print')}>
                <Icon name="qr" size={18} />打印标签
              </button>
            </div>

            <Sec title="最近放入" more="位置" onMore={() => nav('/locations')} />
            <div className="scroll-x">
              {recent.map((it) => (
                <Link key={it.id} to={'/item/' + it.id} style={{ flex: '0 0 104px' }}>
                  <div className="card" style={{ padding: 8 }}>
                    <div style={{
                      height: 62, borderRadius: 8, background: it.tint,
                      display: 'grid', placeItems: 'center', fontSize: 22,
                      color: 'rgba(33,30,26,.42)', fontWeight: 500,
                    }}>
                      {it.name.slice(0, 1)}
                    </div>
                    <div className="tiny" style={{ marginTop: 6, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {it.name}
                    </div>
                    <div className="tiny muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {pathText(it.locId).split(' › ').slice(-1)[0]}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>

        <Sec title="我的柜子" more="全部" onMore={() => nav('/locations')} />
        <div className="scroll-x">
          {cabinets.map((c) => (
            <Link key={c.id} to={'/cabinet/' + c.id} style={{ flex: '0 0 132px' }}>
              <div className="card" style={{ padding: 10 }}>
                <MiniCabinet cabinet={c} height={68} />
                <div className="tiny" style={{ marginTop: 8, fontWeight: 500 }}>{c.name}</div>
                <div className="tiny muted">{countOf(c.id)} 件</div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </>
  )
}
