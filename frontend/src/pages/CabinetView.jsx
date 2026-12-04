import React from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { Icon, TopBar, CabinetGrid, Thumb } from '../components/ui.jsx'
import {
  byId, children, countOf, itemsDeep, unplacedCells, expiryState, pathOf,
  parentHrefOf,
} from '../data.js'

export default function CabinetView() {
  const { id } = useParams()
  const nav = useNavigate()
  const cab = byId(id)
  if (!cab) return <div className="empty-state">柜子不存在</div>

  const kids = children(cab.id)
  const placed = kids.filter((k) => k.cellRow != null)
  const unplaced = unplacedCells(cab.id)
  const total = countOf(cab.id)
  const all = itemsDeep(cab.id)
  const urgent = all.filter((i) => {
    const st = expiryState(i)
    return st && st.days <= 30
  })

  return (
    <>
      <TopBar
        title={cab.name}
        sub={pathOf(cab.id).slice(0, -1).map((p) => p.name).join(' › ') || '柜体'}
        back={parentHrefOf(cab.id)}
        right={
          <button className="btn sm" onClick={() => nav(`/cabinet/${cab.id}/edit`)}>
            <Icon name="edit" size={15} />编辑布局
          </button>
        }
      />
      <div className="page">
        <div className="cab-layout">
          <div>
            <div className="chips" style={{ marginBottom: 12 }}>
              <span className="chip">{cab.rows} 行 × {cab.cols} 列</span>
              <span className="chip">{placed.length} 格已用</span>
              <span className="chip">{total} 件物品</span>
              {urgent.length > 0 && (
                <span className="chip" style={{ background: 'var(--red-soft)', borderColor: '#eec9c3', color: 'var(--red)' }}>
                  {urgent.length} 项临期
                </span>
              )}
            </div>

            <CabinetGrid cabinet={cab} onCellClick={(cell) => nav('/loc/' + cell.id)} />

            <div className="tiny muted" style={{ marginTop: 8, textAlign: 'center' }}>
              点格子看里面有什么 · 右上角按钮改布局
            </div>

            {unplaced.length > 0 && (
              <>
                <div className="h-sec">
                  <span>未布局的位置</span>
                  <span className="tiny muted" style={{ fontWeight: 400 }}>{unplaced.length} 个</span>
                </div>
                <div className="rows">
                  {unplaced.map((u) => (
                    <button key={u.id} className="row" onClick={() => nav('/loc/' + u.id)}>
                      <div className="thumb-sq" style={{ background: 'var(--surface-3)', width: 32, height: 32, flex: '0 0 32px', borderRadius: 8, display: 'grid', placeItems: 'center' }}>
                        <Icon name="box" size={15} style={{ color: 'var(--muted)' }} />
                      </div>
                      <div className="body">
                        <div className="t" style={{ fontSize: 14 }}>{u.name}</div>
                        <div className="d">{countOf(u.id)} 件 · 还没放到格子里</div>
                      </div>
                      <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <aside className="cab-side">
            <div className="panel">
              <h3>柜子概览</h3>
              <div className="side-metric"><span>已用格子</span><b>{placed.length} / {cab.rows * cab.cols}</b></div>
              <div className="side-metric"><span>物品件数</span><b>{total} 件</b></div>
              <div className="side-metric"><span>物品种类</span><b>{all.length} 种</b></div>
              <div className="side-metric">
                <span>30 天内到期</span>
                <b style={{ color: urgent.length ? 'var(--red)' : 'inherit' }}>{urgent.length} 项</b>
              </div>
            </div>

            <div className="panel">
              <h3>
                本柜物品
                <span className="tiny muted" style={{ fontWeight: 400, marginLeft: 6 }}>{all.length} 种</span>
              </h3>
              {all.length === 0 && <div className="hint">这个柜子还是空的。</div>}
              <div className="rows side-list">
                {all.map((it) => (
                  <Link key={it.id} className="row" to={'/item/' + it.id}>
                    <Thumb item={it} size={30} radius={7} />
                    <div className="body">
                      <div className="t" style={{ fontSize: 13.5 }}>{it.name}</div>
                      <div className="d">
                        {it.qty} {it.unit} · {kids.find((c) => c.id === it.locId)?.name || ''}
                      </div>
                    </div>
                    <Icon name="chevron" size={15} style={{ color: 'var(--faint)' }} />
                  </Link>
                ))}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </>
  )
}
