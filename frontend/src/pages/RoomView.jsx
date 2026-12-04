import React from 'react'
import { Link, useParams, useNavigate } from 'react-router-dom'
import { Icon, TopBar, MiniCabinet } from '../components/ui.jsx'
import { byId, cabinetsIn, countOf, pathText } from '../data.js'

export default function RoomView() {
  const { id } = useParams()
  const nav = useNavigate()
  const room = byId(id)
  if (!room) return <div className="empty-state">房间不存在</div>

  const cabs = cabinetsIn(room.id)
  const total = cabs.reduce((s, c) => s + countOf(c.id), 0)

  return (
    <>
      <TopBar
        title={room.name}
        sub={`${cabs.length} 个柜子 · ${total} 件物品`}
        back="/locations"
      />
      <div className="page">
        <div className="grid-cabs">
          {cabs.map((c) => (
            <Link key={c.id} to={'/cabinet/' + c.id}>
              <div className="card tap" style={{ padding: 12 }}>
                <MiniCabinet cabinet={c} height={112} />
                <div style={{ marginTop: 10, fontSize: 14.5, fontWeight: 500 }}>{c.name}</div>
                <div className="tiny muted">
                  {c.rows} 行 {c.cols} 列 · {countOf(c.id)} 件
                </div>
              </div>
            </Link>
          ))}
        </div>

        {cabs.length === 0 && (
          <div className="empty-state">
            这个房间还没有柜子
            <div style={{ marginTop: 14 }}>
              <button className="btn primary sm" onClick={() => nav('/locations')}>去添加</button>
            </div>
          </div>
        )}

        <div className="card flat" style={{ background: 'var(--surface-2)', marginTop: 16 }}>
          <div className="tiny muted" style={{ lineHeight: 1.7 }}>
            卡片里的方块就是柜子的真实格子分布，深浅表示该格是否已存放物品。
            点进柜子可以看到缩略图级的细节。
          </div>
        </div>
      </div>
    </>
  )
}
