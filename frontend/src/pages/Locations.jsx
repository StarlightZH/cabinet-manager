import React from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon, TopBar, MiniCabinet } from '../components/ui.jsx'
import { allRooms, cabinetsIn, countOf } from '../data.js'

export default function Locations() {
  const nav = useNavigate()
  const rooms = allRooms()

  return (
    <>
      <TopBar
        title="位置"
        sub="按房间浏览"
        right={
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn sm ghost" onClick={() => nav('/locations/manage')}>
              <Icon name="edit" size={15} />管理
            </button>
            <button className="btn sm" onClick={() => nav('/print')}>
              <Icon name="qr" size={15} />标签
            </button>
          </div>
        }
      />
      <div className="page">
        {rooms.map((room) => {
          const cabs = cabinetsIn(room.id)
          const n = cabs.reduce((s, c) => s + countOf(c.id), 0)
          return (
            <div key={room.id} className="room-row">
              <div className="room-meta">
                <div className="room-name">{room.name}</div>
                <div className="tiny muted">
                  {cabs.length} 个柜子 · {n} 件
                </div>
              </div>

              <div className="room-cabs">
                {cabs.length === 0 && (
                  <div className="card" style={{ color: 'var(--muted)', fontSize: 13 }}>
                    这个房间还没有柜子
                  </div>
                )}
                <div className="grid-cabs">
                  {cabs.map((c) => (
                    <Link key={c.id} to={'/cabinet/' + c.id}>
                      <div className="card tap" style={{ padding: 11 }}>
                        <MiniCabinet cabinet={c} height={72} />
                        <div style={{ marginTop: 9, fontSize: 14, fontWeight: 500 }}>{c.name}</div>
                        <div className="tiny muted">
                          {c.rows}×{c.cols} · {countOf(c.id)} 件
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          )
        })}

        <div className="card flat" style={{ background: 'var(--surface-2)', marginTop: 6 }}>
          <div className="tiny muted" style={{ lineHeight: 1.7 }}>
            卡片里的方块是柜子的缩略剖面。点进去能看到每格的实际照片与件数，
            也可以进入「编辑布局」把格子调成真实的样子。
          </div>
        </div>
      </div>
    </>
  )
}
