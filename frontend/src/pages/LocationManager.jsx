import React, { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon, TopBar, MiniCabinet } from '../components/ui.jsx'
import {
  allRooms, cabinetsIn, children, countOf, addLocation, deleteLocation, updateLocation, totals,
} from '../data.js'
import { toast, toastError } from '../toast.js'

/** 点一下变输入框，回车/失焦提交，Esc 放弃 */
function InlineName({ value, editing, onStart, onCommit, onCancel, className = '', placeholder = '命名' }) {
  const [v, setV] = useState(value)
  const canceled = useRef(false)

  useEffect(() => { setV(value) }, [value, editing])

  if (!editing) {
    return (
      <button className={'inline-name ' + className} onClick={onStart} title="点击改名">
        <span>{value || placeholder}</span>
        <Icon name="edit" size={12} />
      </button>
    )
  }

  return (
    <input
      className="inline-input"
      autoFocus
      value={v}
      onChange={(e) => setV(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => {
        if (canceled.current) { canceled.current = false; setV(value); onCancel(); return }
        onCommit(v.trim() || value)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') { canceled.current = true; e.currentTarget.blur() }
      }}
    />
  )
}

export default function LocationManager() {
  const nav = useNavigate()
  const [editingId, setEditingId] = useState(null)
  const [scrollToId, setScrollToId] = useState(null)
  const [confirmId, setConfirmId] = useState(null)
  const [busy, setBusy] = useState(false)
  const confirmTimer = useRef(null)

  const ask = (id, msg) => {
    setConfirmId(id)
    clearTimeout(confirmTimer.current)
    confirmTimer.current = setTimeout(() => setConfirmId(null), 8000)
    toast(msg)
  }

  const rooms = allRooms()
  const t = totals()

  const startEdit = (id) => setEditingId(id)
  const endEdit = () => setEditingId(null)

  // 新增的房间/柜子在列表末尾，滚过去让用户看见自己刚加了什么
  useEffect(() => {
    if (!scrollToId) return
    const el = document.querySelector(`[data-loc="${scrollToId}"]`)
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    setScrollToId(null)
  }, [scrollToId])

  const commitName = async (loc, name) => {
    if (name === loc.name) return endEdit()
    try {
      await updateLocation(loc.id, { name })
    } catch (e) {
      toastError(e)
    }
    endEdit()
  }

  const addRoom = async () => {
    if (busy) return
    setBusy(true)
    try {
      const loc = await addLocation({ parentId: null, kind: 'room', name: `房间 ${rooms.length + 1}` })
      setEditingId(loc.id)
      setScrollToId(loc.id)
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(false)
    }
  }

  const addCabinet = async (roomId) => {
    if (busy) return
    setBusy(true)
    try {
      const loc = await addLocation({
        parentId: roomId, kind: 'cabinet', name: '新柜子', rows: 2, cols: 2,
      })
      setEditingId(loc.id)
      setScrollToId(loc.id)
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(false)
    }
  }

  const removeNode = async (node, extra) => {
    if (confirmId !== node.id) return ask(node.id, `删除「${node.name}」${extra}？再点一次确认`)
    setBusy(true)
    try {
      const r = await deleteLocation(node.id)
      setConfirmId(null)
      if (editingId === node.id) endEdit()
      toast(`已删除「${node.name}」${r.items ? `，连带 ${r.items} 件物品` : ''}`)
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <TopBar
        title="管理位置"
        sub={`${rooms.length} 个房间 · ${t.locations} 处位置 · ${t.items} 件物品`}
        back="/locations"
        right={
          <button className="btn sm primary" onClick={addRoom} disabled={busy}>
            <Icon name="plus" size={15} />房间
          </button>
        }
      />

      <div className="page" style={{ maxWidth: 980 }}>
        <div className="mgr-tip">
          房间和柜子都可以在这里增删改名。格子的增删、合并、放电器，进「编辑布局」做。
        </div>

        {rooms.map((room) => {
          const cabs = cabinetsIn(room.id)
          const roomItems = cabs.reduce((s, c) => s + countOf(c.id), 0)
          const roomCells = cabs.reduce((s, c) => s + children(c.id).length, 0)
          const delRoom = confirmId === room.id
          return (
            <section key={room.id} className="mgr-room" data-loc={room.id}>
              <header className="mgr-room-head">
                <span className="mgr-ico"><Icon name="home" size={16} /></span>
                <InlineName
                  className="mgr-room-name"
                  value={room.name}
                  editing={editingId === room.id}
                  onStart={() => startEdit(room.id)}
                  onCommit={(v) => commitName(room, v)}
                  onCancel={endEdit}
                />
                <span className="tiny muted mgr-meta">
                  {cabs.length} 个柜子 · {roomCells} 格 · {roomItems} 件
                </span>
                <button
                  className={'mgr-del' + (delRoom ? ' confirm' : '')}
                  onClick={() => removeNode(room, cabs.length ? `（含 ${cabs.length} 个柜子、${roomItems} 件物品）` : '')}
                  title="删除房间"
                >
                  {delRoom ? '确认删除' : <Icon name="trash" size={15} />}
                </button>
              </header>

              <div className="mgr-cabs">
                {cabs.map((c) => {
                  const cells = children(c.id)
                  const delCab = confirmId === c.id
                  return (
                    <div key={c.id} className="mgr-cab" data-loc={c.id}>
                      <div className="mgr-cab-thumb">
                        <MiniCabinet cabinet={c} height={46} />
                      </div>
                      <div className="mgr-cab-main">
                        <InlineName
                          className="mgr-cab-name"
                          value={c.name}
                          editing={editingId === c.id}
                          onStart={() => startEdit(c.id)}
                          onCommit={(v) => commitName(c, v)}
                          onCancel={endEdit}
                        />
                        <div className="tiny muted">
                          {c.rows} 行 × {c.cols} 列 · {cells.length} 格 · {countOf(c.id)} 件
                        </div>
                      </div>
                      <Link className="btn sm ghost" to={`/cabinet/${c.id}/edit`}>
                        <Icon name="edit" size={14} /><span className="lbl">编辑布局</span>
                      </Link>
                      <button
                        className={'mgr-del' + (delCab ? ' confirm' : '')}
                        onClick={() => removeNode(c, cells.length ? `（含 ${cells.length} 格、${countOf(c.id)} 件物品）` : '')}
                        title="删除柜子"
                      >
                        {delCab ? '确认删除' : <Icon name="trash" size={15} />}
                      </button>
                    </div>
                  )
                })}

                <button className="mgr-add" onClick={() => addCabinet(room.id)} disabled={busy}>
                  <Icon name="plus" size={15} />在{room.name}新增柜子
                </button>
              </div>
            </section>
          )
        })}

        {rooms.length === 0 && (
          <div className="empty-state">
            还没有房间
            <div style={{ marginTop: 14 }}>
              <button className="btn primary sm" onClick={addRoom}>新建第一个房间</button>
            </div>
          </div>
        )}

        <button className="mgr-add block" onClick={addRoom} disabled={busy}>
          <Icon name="plus" size={15} />新增房间
        </button>

        <div className="mgr-note">
          新增的柜子默认 2 行 × 2 列，进去「编辑布局」把行列调成实物尺寸，再把格子合并成抽屉、电视位。
          删除房间或柜子会连带删掉里面的格子和物品，所以要点两次确认。
        </div>
      </div>
    </>
  )
}
