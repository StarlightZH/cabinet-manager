import React from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { Icon, TopBar, Thumb, ExpiryBadge } from '../components/ui.jsx'
import FixtureIcon from '../components/FixtureIcon.jsx'
import { fixtureName } from '../mock/fixtures.js'
import { byId, itemsOf, pathOf, countOf, children, parentHrefOf } from '../data.js'

export default function LocationDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const loc = byId(id)
  if (!loc) return <div className="empty-state">位置不存在</div>

  const its = itemsOf(loc.id)
  const total = countOf(loc.id)
  const path = pathOf(loc.id)
  const parentCabinet = path.find((p) => p.kind === 'cabinet')
  const subs = children(loc.id)
  const isFixture = !!loc.fixture

  return (
    <>
      <TopBar title={loc.name} sub={path.slice(0, -1).map((p) => p.name).join(' › ') || '位置'} back={parentHrefOf(loc.id)} />
      <div className="page">
        <div className="chips" style={{ marginBottom: 12 }}>
          {isFixture ? (
            <span className="chip" style={{ color: 'var(--brand)' }}>电器位</span>
          ) : (
            <>
              <span className="chip">{total} 件物品</span>
              <span className="chip">{its.length} 种</span>
            </>
          )}
          {subs.length > 0 && <span className="chip">{subs.length} 个子位置</span>}
          {parentCabinet && (
            <Link className="chip" to={'/cabinet/' + parentCabinet.id} style={{ color: 'var(--brand)' }}>
              回到 {parentCabinet.name} ›
            </Link>
          )}
        </div>

        <div className="loc-layout">
          <div>
            {isFixture && its.length === 0 && subs.length === 0 && (
              <div className="fx-hero">
                <div className="fx-hero-ic"><FixtureIcon name={loc.fixture} /></div>
                <div className="fx-hero-name">{fixtureName(loc.fixture)}</div>
                <div className="tiny muted" style={{ marginTop: 6, lineHeight: 1.75 }}>
                  这一格是柜子里固定的电器，不收纳物品。
                  <br />
                  物品「放在哪」的候选里也不会出现它。
                </div>
                {parentCabinet && (
                  <button className="btn sm" style={{ marginTop: 16 }} onClick={() => nav('/cabinet/' + parentCabinet.id)}>
                    回到 {parentCabinet.name}
                  </button>
                )}
              </div>
            )}

            {!isFixture && its.length === 0 && subs.length === 0 && (
              <div className="empty-state">
                这个位置还是空的
                <div style={{ marginTop: 14 }}>
                  <button className="btn primary sm" onClick={() => nav('/item/new?loc=' + loc.id)}>
                    <Icon name="plus" size={16} />放入第一件
                  </button>
                </div>
              </div>
            )}

            {subs.length > 0 && (
              <>
                <div className="h-sec"><span>子位置</span></div>
                <div className="rows" style={{ marginBottom: 18 }}>
                  {subs.map((s) => (
                    <button key={s.id} className="row" onClick={() => nav('/loc/' + s.id)}>
                      <div style={{ width: 34, height: 34, borderRadius: 9, background: 'var(--surface-3)', display: 'grid', placeItems: 'center', flex: '0 0 34px' }}>
                        <Icon name="box" size={16} style={{ color: 'var(--muted)' }} />
                      </div>
                      <div className="body">
                        <div className="t">{s.name}</div>
                        <div className="d">{countOf(s.id)} 件</div>
                      </div>
                      <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
                    </button>
                  ))}
                </div>
              </>
            )}

            {its.length > 0 && (
              <>
                <div className="h-sec"><span>里面的东西</span></div>
                <div className="rows">
                  {its.map((it) => (
                    <Link key={it.id} className="row" to={'/item/' + it.id}>
                      <Thumb item={it} />
                      <div className="body">
                        <div className="t">{it.name}</div>
                        <div className="d">
                          {it.qty} {it.unit}
                          {it.isMedicine && it.spec ? ` · ${it.spec}` : ''}
                          {it.note ? ` · ${it.note}` : ''}
                        </div>
                      </div>
                      <div className="right">
                        <ExpiryBadge item={it} compact />
                      </div>
                    </Link>
                  ))}
                </div>
              </>
            )}
          </div>

          <aside className="loc-side">
            <div className="panel">
              <h3>这个位置</h3>
              <div className="side-metric"><span>完整路径</span></div>
              <div className="tiny" style={{ color: 'var(--text-2)', lineHeight: 1.7, marginBottom: 10 }}>
                {path.map((p) => p.name).join(' › ')}
              </div>
              <div className="side-metric"><span>物品件数</span><b>{total} 件</b></div>
              <div className="side-metric"><span>物品种类</span><b>{its.length} 种</b></div>
              {subs.length > 0 && (
                <div className="side-metric"><span>子位置</span><b>{subs.length} 个</b></div>
              )}
              {!isFixture && (
                <button
                  className="btn primary block loc-put"
                  style={{ marginTop: 12 }}
                  onClick={() => nav('/item/new?loc=' + loc.id)}
                >
                  <Icon name="plus" size={17} />放入物品
                </button>
              )}
            </div>
          </aside>
        </div>
      </div>

      {!isFixture && (
        <div className="fab">
          <button className="btn primary" onClick={() => nav('/item/new?loc=' + loc.id)}>
            <Icon name="plus" size={18} />放入物品
          </button>
        </div>
      )}
    </>
  )
}
