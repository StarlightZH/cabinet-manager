import React, { useEffect, useRef, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Icon, TopBar } from '../components/ui.jsx'
import FixtureIcon from '../components/FixtureIcon.jsx'
import { FIXTURES, FIXTURE_GROUPS, fixtureName } from '../mock/fixtures.js'
import { byId, children, itemsOf, countOf, pathText, saveLayout, hrefOf } from '../data.js'
import { toast, toastError } from '../toast.js'

const rectOf = (k) => ({
  r1: k.cellRow, c1: k.cellCol,
  r2: k.cellRow + (k.rowSpan || 1) - 1,
  c2: k.cellCol + (k.colSpan || 1) - 1,
})
const hit = (a, b) => a.r1 <= b.r2 && b.r1 <= a.r2 && a.c1 <= b.c2 && b.c1 <= a.c2
const DEFAULT_NAME = /^第\d+行 · 第\d+列/
const MAX_HISTORY = 60

/** 柜子里还没被任何格子占住的坐标。 */
function computeHoles(placed, rows, cols) {
  const occ = new Set()
  for (const k of placed) {
    for (let r = 0; r < (k.rowSpan || 1); r++) {
      for (let c = 0; c < (k.colSpan || 1); c++) occ.add(`${k.cellRow + r}-${k.cellCol + c}`)
    }
  }
  const out = []
  for (let r = 1; r <= rows; r++) {
    for (let c = 1; c <= cols; c++) if (!occ.has(`${r}-${c}`)) out.push({ r, c })
  }
  return out
}

/**
 * 柜体布局编辑器（桌面端）。
 *
 * 关键设计：进来先把该柜子的子位置拷一份草稿，之后所有点选、合并、
 * 新建、放电器都只改草稿，点「保存」才一次 PUT 提交。这样中途乱点
 * 不会污染真实数据，也只需要一个原子请求。
 */
export default function CabinetEditor() {
  const { id } = useParams()
  const nav = useNavigate()
  const cab = byId(id)

  // 草稿：浅拷贝就够了，格子只有一个平层
  const [draft, setDraft] = useState(() => children(id).map((k) => ({ ...k })))
  const [dims, setDims] = useState(() => ({
    rows: cab?.rows || 3,
    cols: cab?.cols || 3,
  }))
  const [deleted, setDeleted] = useState([])
  const [dirty, setDirty] = useState(false)
  const [history, setHistory] = useState([])

  const [, force] = useState(0)
  const [sel, setSel] = useState([])
  const [pendingPlace, setPendingPlace] = useState(null)
  const [picker, setPicker] = useState(null)
  const [confirmKey, setConfirmKey] = useState(null)
  const [blockMsg, setBlockMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const tmpSeq = useRef(0)
  const confirmTimer = useRef(null)

  /* ---------------- 撤销 ---------------- */

  // 快照必须是深拷贝：下面所有操作都是就地改格子对象的属性，
  // 存引用等于什么都没记。
  const snapshot = () => ({
    draft: draft.map((k) => ({ ...k })),
    dims: { ...dims },
    deleted: [...deleted],
    sel: sel.map((s) => ({ ...s })),
  })

  const pushHistory = () => {
    const snap = snapshot()
    setHistory((h) => (h.length >= MAX_HISTORY ? [...h.slice(1), snap] : [...h, snap]))
  }

  const undo = () => {
    if (!history.length) return
    const prev = history[history.length - 1]
    setHistory((h) => h.slice(0, -1))
    setDraft(prev.draft)
    setDims(prev.dims)
    setDeleted(prev.deleted)
    setSel(prev.sel)
    setPendingPlace(null)
    setPicker(null)
    setBlockMsg('')
    setConfirmKey(null)
    // 回到最初状态就等于没改过
    setDirty(history.length > 1)
    toast('已撤销')
  }

  const canUndo = history.length > 0

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!cab) return <div className="empty-state">柜子不存在</div>

  const rerender = () => force((v) => v + 1)
  const touch = () => { setDirty(true); rerender() }

  const flash = (msg) => {
    toast(msg)
    if (msg.length > 24) {
      setBlockMsg(msg)
      clearTimeout(confirmTimer.current)
      confirmTimer.current = setTimeout(() => setBlockMsg(''), 6000)
    }
  }

  const askConfirm = (key, msg) => {
    setConfirmKey(key)
    clearTimeout(confirmTimer.current)
    confirmTimer.current = setTimeout(() => setConfirmKey(null), 8000)
    flash(msg)
  }

  const { rows, cols } = dims
  const placed = draft.filter((k) => k.cellRow != null)
  const unplaced = draft.filter((k) => k.cellRow == null)

  // 不用 useMemo：草稿里的格子是就地改属性的，数组引用不变，
  // useMemo 依赖 draft 看不到这些变化 —— 合并完空位列表会停在旧状态。
  // 最多 20×20 = 400 个坐标，每次渲染重算的开销可以忽略。
  const holes = computeHoles(placed, rows, cols)

  const selCells = sel.filter((s) => s.k === 'c').map((s) => draft.find((k) => k.id === s.id)).filter(Boolean)
  const selHoles = sel.filter((s) => s.k === 'h')

  // 被合并进来的格子，物品要等保存时后端才真正搬过来。
  // 但草稿预览必须立刻算进去 —— 否则合并完看着像"东西丢了"。
  // 已经被放回柜体的格子不算（物品还在它自己那儿）。
  const placedIds = new Set(placed.map((k) => k.id))
  const itemsIn = (cell) => {
    const own = itemsOf(cell.id)
    if (!cell.absorb || !cell.absorb.length) return own
    const carried = cell.absorb
      .filter((sid) => !placedIds.has(sid))
      .flatMap((sid) => itemsOf(sid))
    return own.concat(carried)
  }
  const countIn = (cell) => itemsIn(cell).length

  /* ---------------- 选择 ---------------- */

  const toggleCell = (cell) => {
    setPendingPlace(null)
    setPicker(null)
    setBlockMsg('')
    const key = 'c:' + cell.id
    setSel((s) => (s.some((x) => x.key === key) ? s.filter((x) => x.key !== key) : [...s, { key, k: 'c', id: cell.id }]))
  }

  const toggleHole = (h) => {
    if (pendingPlace) return placePending(h)
    const key = `h:${h.r}-${h.c}`
    setPicker(null)
    setBlockMsg('')
    setSel((s) => (s.some((x) => x.key === key) ? s.filter((x) => x.key !== key) : [...s, { key, k: 'h', r: h.r, c: h.c }]))
  }

  const clearSel = () => { setSel([]); setPicker(null); setPendingPlace(null); setBlockMsg('') }

  /* ---------------- 行列 ---------------- */

  const setDim = (key, delta) => {
    const v = Math.max(1, Math.min(9, dims[key] + delta))
    if (v === dims[key]) return
    const next = { ...dims, [key]: v }

    pushHistory()
    // 缩小时，超出范围的格子退回未布局 —— 物品不丢，只是从格子里出来
    let kicked = 0
    for (const k of placed) {
      if (k.cellRow + (k.rowSpan || 1) - 1 > next.rows || k.cellCol + (k.colSpan || 1) - 1 > next.cols) {
        k.cellRow = null
        k.cellCol = null
        k.rowSpan = 1
        k.colSpan = 1
        kicked++
      }
    }
    setDims(next)
    clearSel()
    touch()
    if (kicked) toast(`${kicked} 个格子超出范围，已退回未布局`)
  }

  /* ---------------- 合并（空格也能参与） ---------------- */

  const doMerge = () => {
    if (sel.length < 2) return toast('至少选两项')
    const rects = [
      ...selCells.map(rectOf),
      ...selHoles.map((h) => ({ r1: h.r, c1: h.c, r2: h.r, c2: h.c })),
    ]
    const box = {
      r1: Math.min(...rects.map((x) => x.r1)), c1: Math.min(...rects.map((x) => x.c1)),
      r2: Math.max(...rects.map((x) => x.r2)), c2: Math.max(...rects.map((x) => x.c2)),
    }
    if (box.r2 > rows || box.c2 > cols) {
      setBlockMsg(`合并范围超出柜子的 ${rows} 行 ${cols} 列，先把行列调大或换个选法。`)
      return
    }

    const picked = new Set(selCells.map((c) => c.id))
    const clash = placed.filter((k) => !picked.has(k.id) && hit(rectOf(k), box))
    if (clash.length) {
      const names = clash.slice(0, 2).map((k) => `「${k.name}」`).join('、')
      setBlockMsg(`合并范围里还有 ${names}${clash.length > 2 ? ' 等' : ''}没选中，把它们一起选上再合并。`)
      return
    }

    const spanRows = box.r2 - box.r1 + 1
    const spanCols = box.c2 - box.c1 + 1

    if (selCells.length === 0) {
      // 全选的是空格 → 就地新建一个跨格的大格子
      pushHistory()
      const loc = {
        id: `tmp_${++tmpSeq.current}`,
        parentId: cab.id,
        name: `第${box.r1}行 · 第${box.c1}列`,
        kind: 'shelf',
        cellRow: box.r1, cellCol: box.c1,
        rowSpan: spanRows, colSpan: spanCols,
        fixture: null,
      }
      setDraft((d) => [...d, loc])
      setSel([{ key: 'c:' + loc.id, k: 'c', id: loc.id }])
      setDirty(true)
      toast(`已新建 ${spanRows}×${spanCols} 的格子`)
      return
    }

    // 电器位合并的规则：两台电器并成一格必然丢一台，直接拦下来。
    const fxCells = selCells.filter((c) => c.fixture)
    if (fxCells.length > 1) {
      setBlockMsg(`选中的格子里有 ${fxCells.length} 个电器位，合并会让电器丢掉。一次只合并一台电器。`)
      return
    }

    // 宿主决定「名字和物品留给谁」，不能靠点击顺序：
    // 优先选已经站在左上角的那一格（不动它就不会"跳位"），
    // 其次选电器格（保住电视），最后才退回第一个。
    const host =
      selCells.find((c) => c.cellRow === box.r1 && c.cellCol === box.c1) ||
      fxCells[0] ||
      selCells[0]

    pushHistory()

    const others = selCells.filter((c) => c.id !== host.id)
    const withItems = others.reduce((n, c) => n + countOf(c.id), 0)

    // 已经被落库的格子记下来，保存时把它们的物品转到 host 名下；
    // 本次会话里新建的 tmp_ 格子直接丢掉，不给用户留一堆空壳。
    const absorb = others.filter((c) => !c.id.startsWith('tmp_')).map((c) => c.id)
    if (absorb.length) host.absorb = [...new Set([...(host.absorb || []), ...absorb])]

    const dropIds = new Set(others.filter((c) => c.id.startsWith('tmp_')).map((c) => c.id))
    if (dropIds.size) setDraft((d) => d.filter((k) => !dropIds.has(k.id)))

    for (const c of others) {
      if (dropIds.has(c.id)) continue
      c.cellRow = null
      c.cellCol = null
      c.rowSpan = 1
      c.colSpan = 1
    }

    // 电器跟着格子走：只有 host 留在柜体上，它必须是拿到 fixture 的那个
    if (fxCells.length === 1 && fxCells[0].id !== host.id) {
      host.fixture = fxCells[0].fixture
      fxCells[0].fixture = null
    }

    host.cellRow = box.r1
    host.cellCol = box.c1
    host.rowSpan = spanRows
    host.colSpan = spanCols
    if (DEFAULT_NAME.test(host.name)) host.name = `第${box.r1}行 · 第${box.c1}列`

    setSel([{ key: 'c:' + host.id, k: 'c', id: host.id }])
    touch()
    const moved = withItems ? `，${withItems} 件物品已并入「${host.name}」` : ''
    toast(`已合并为 ${spanRows}×${spanCols}${moved}`)
  }

  const doSplit = () => {
    if (selCells.length !== 1) return toast('请选中一个格子')
    const c = selCells[0]
    const rs = c.rowSpan || 1
    const cs = c.colSpan || 1
    if (rs === 1 && cs === 1) return toast('这个格子只有一格，不需要拆分')

    pushHistory()
    c.rowSpan = 1
    c.colSpan = 1
    touch()
    const freed = rs * cs - 1
    toast(`已拆回 1×1，空出 ${freed} 个位置${c.fixture ? '（电器位也缩小了，可以重新合并）' : ''}`)
  }

  /**
   * 一键把柜子排满。分两步，两步可以同时发生：
   *   1) 有未布局的位置 → 按创建顺序依次落进空位（行优先，从上到下、从左到右）
   *   2) 填完还有剩余空位 → 用新格子补满
   * 只改草稿不落库，保存前随时能撤销。
   */
  const autoFill = () => {
    const hs = [...holes]
    if (!hs.length) {
      flash('这个柜子已经排满了。想多分几格，用上面的行 / 列加减把柜子调大。')
      return
    }

    pushHistory()

    // 1) 未布局的位置先归位
    const queue = [...unplaced].sort((a, b) => a.sort - b.sort)
    let seated = 0
    for (const k of queue) {
      const h = hs.shift()
      if (!h) break
      k.cellRow = h.r
      k.cellCol = h.c
      k.rowSpan = 1
      k.colSpan = 1
      seated++
    }

    // 2) 剩下的空格补成新格子 —— 空柜子点一下就是整柜铺满
    let born = 0
    if (hs.length) {
      const base = draft.reduce((m, k) => Math.max(m, k.sort || 0), 0)
      const cells = hs.map((h, i) => ({
        id: `tmp_${++tmpSeq.current}`,
        parentId: cab.id,
        name: `第${h.r}行 · 第${h.c}列`,
        kind: 'shelf',
        sort: base + i + 1,
        cellRow: h.r,
        cellCol: h.c,
        rowSpan: 1,
        colSpan: 1,
        fixture: null,
      }))
      setDraft((d) => [...d, ...cells])
      born = cells.length
    }

    // 选中状态会指向已经不存在的空格，清掉免得面板显示错乱
    setSel([])
    setPendingPlace(null)
    touch()

    const bits = []
    if (seated) bits.push(`归位 ${seated} 个位置`)
    if (born) bits.push(`补满 ${born} 个格子`)
    toast(`已${bits.join('，')}`)
  }

  /* ---------------- 新建 / 放置 ---------------- */

  const createAt = (h) => {
    pushHistory()
    const loc = {
      id: `tmp_${++tmpSeq.current}`,
      parentId: cab.id,
      name: `第${h.r}行 · 第${h.c}列`,
      kind: 'shelf',
      cellRow: h.r, cellCol: h.c,
      rowSpan: 1, colSpan: 1,
      fixture: null,
    }
    setDraft((d) => [...d, loc])
    setSel([{ key: 'c:' + loc.id, k: 'c', id: loc.id }])
    setDirty(true)
    toast('已新建格子')
  }

  const placePending = (h) => {
    const node = draft.find((k) => k.id === pendingPlace)
    if (!node) return
    pushHistory()
    node.cellRow = h.r
    node.cellCol = h.c
    node.rowSpan = 1
    node.colSpan = 1
    setPendingPlace(null)
    touch()
    toast(`「${node.name}」已放入`)
  }

  const applyFixture = (key) => {
    if (!picker) return
    const nm = key === 'other' ? '电器' : fixtureName(key)
    if (picker.type === 'cell') {
      const target = draft.find((k) => k.id === picker.id)
      if (!target) { setPicker(null); return }
      // 被拦下来的操作不进撤销栈，否则会撤销出一个"什么都没发生"的空步
      if (itemsOf(target.id).length) {
        setPicker(null)
        return toast('这一格还有物品，先把物品移走')
      }
    }
    pushHistory()
    if (picker.type === 'hole') {
      const loc = {
        id: `tmp_${++tmpSeq.current}`,
        parentId: cab.id,
        name: nm,
        kind: 'shelf',
        cellRow: picker.r, cellCol: picker.c,
        rowSpan: 1, colSpan: 1,
        fixture: key,
      }
      setDraft((d) => [...d, loc])
      setSel([{ key: 'c:' + loc.id, k: 'c', id: loc.id }])
      setDirty(true)
    } else {
      const cell = draft.find((k) => k.id === picker.id)
      if (!cell) { setPicker(null); return }
      cell.fixture = key
      if (DEFAULT_NAME.test(cell.name) || FIXTURES.some((f) => f.name === cell.name)) cell.name = nm
      setSel([{ key: 'c:' + cell.id, k: 'c', id: cell.id }])
      touch()
    }
    setPicker(null)
    toast(`已放好${nm}`)
  }

  const clearFixture = () => {
    const c = selCells[0]
    if (!c) return
    pushHistory()
    c.fixture = null
    touch()
    toast('已改回收纳格')
  }

  const removeCell = (cell) => {
    const key = 'del:' + cell.id
    if (confirmKey !== key) return askConfirm(key, '再点一次确认删除这一格')
    const n = itemsOf(cell.id).length
    pushHistory()
    setDraft((d) => d.filter((k) => k.id !== cell.id))
    if (!cell.id.startsWith('tmp_')) setDeleted((list) => [...list, cell.id])
    setConfirmKey(null)
    clearSel()
    setDirty(true)
    toast(n ? `已删除格子（连带 ${n} 件物品）` : '已删除格子')
  }

  /* ---------------- 保存 ---------------- */

  const save = async () => {
    if (busy) return
    setBusy(true)
    try {
      await saveLayout(cab.id, {
        rows, cols,
        cells: draft.map((c) => ({
          id: c.id,
          name: c.name,
          cellRow: c.cellRow,
          cellCol: c.cellCol,
          rowSpan: c.rowSpan || 1,
          colSpan: c.colSpan || 1,
          fixture: c.fixture || null,
          // 合并进来的格子，后端在这一事务里把它们的物品转到我名下
          absorb: c.absorb || [],
        })),
        deleted,
      })
      toast('布局已保存')
      setDirty(false)
      setHistory([])
      // 用 replace 而不是 push：否则历史里会堆出一层编辑器，
      // 从柜体视图点「返回」又被弹回编辑页。
      setTimeout(() => nav(`/cabinet/${cab.id}`, { replace: true }), 320)
    } catch (e) {
      toastError(e)
      setBusy(false)
    }
  }

  const leave = () => {
    if (dirty && !window.confirm('有改动还没保存，确定离开吗？')) return
    nav(`/cabinet/${cab.id}`, { replace: true })
  }

  const multi = sel.length > 1

  return (
    <>
      <TopBar
        title={'编辑布局 · ' + cab.name}
        sub={pathText(cab.id)}
        back={hrefOf(cab.id)}
        right={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button className="btn sm ghost" onClick={leave}>预览</button>
            <button className="btn sm primary" onClick={save} disabled={busy}>
              {busy ? '保存中…' : dirty ? '保存 ·' : '保存'}
            </button>
          </div>
        }
      />

      <div className="editor-page">
        <div className="toolbar">
          <div className="stepper">
            <button onClick={() => setDim('rows', -1)}>−</button>
            <span>{rows} 行</span>
            <button onClick={() => setDim('rows', 1)}>+</button>
          </div>
          <div className="stepper">
            <button onClick={() => setDim('cols', -1)}>−</button>
            <span>{cols} 列</span>
            <button onClick={() => setDim('cols', 1)}>+</button>
          </div>
          <button className="btn sm" onClick={undo} disabled={!canUndo} title="快捷键 ⌘Z / Ctrl+Z">
            <Icon name="undo" size={15} />撤销
            {history.length > 0 && <span className="undo-n">{history.length}</span>}
          </button>
          <button className="btn sm" onClick={doMerge} disabled={sel.length < 2}>
            <Icon name="merge" size={15} />{selCells.length === 0 && sel.length >= 2 ? '合成格子' : '合并'}
          </button>
          <button
            className="btn sm"
            onClick={doSplit}
            disabled={selCells.length !== 1 || ((selCells[0].rowSpan || 1) === 1 && (selCells[0].colSpan || 1) === 1)}
          >
            <Icon name="split" size={15} />拆分
          </button>
          <button
            className="btn sm"
            onClick={autoFill}
            disabled={holes.length === 0}
            title={
              holes.length === 0
                ? '柜子已经排满，没有空位可填'
                : unplaced.length
                  ? `把 ${Math.min(unplaced.length, holes.length)} 个未布局的位置填进空位，剩下的空位补成新格子`
                  : `把剩下 ${holes.length} 个空位补成格子`
            }
          >
            <Icon name="wand" size={15} />
            {holes.length === 0 ? '已排满' : unplaced.length ? '自动填充' : `补满 ${holes.length}`}
          </button>
          {sel.length > 0 && (
            <button className="btn sm ghost" onClick={clearSel}>
              <Icon name="close" size={14} />清除选择
            </button>
          )}
          <span className="tiny muted" style={{ marginLeft: 'auto' }}>
            已选 {sel.length} 项 · 空位 {holes.length}
            {unplaced.length > 0 && ` · 未布局 ${unplaced.length}`}
          </span>
        </div>

        {blockMsg && (
          <div className="editor-alert">
            <Icon name="alert" size={15} />
            <span>{blockMsg}</span>
          </div>
        )}

        <div className="editor-wrap">
          <div>
            <div className="cabinet-frame">
              <div className="cabinet-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>
                {placed.map((cell) => {
                  const its = itemsIn(cell)
                  const on = sel.some((s) => s.k === 'c' && s.id === cell.id)
                  return (
                    <button
                      key={cell.id}
                      className={'cell' + (on ? ' selected' : '') + (cell.fixture ? ' fixture' : '')}
                      style={{
                        gridColumn: `${cell.cellCol} / span ${cell.colSpan || 1}`,
                        gridRow: `${cell.cellRow} / span ${cell.rowSpan || 1}`,
                        minHeight: 84,
                      }}
                      onClick={() => toggleCell(cell)}
                    >
                      {cell.fixture ? (
                        <>
                          <div className="fx-body"><FixtureIcon name={cell.fixture} /></div>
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
                              {its.length} 件
                              {(cell.rowSpan > 1 || cell.colSpan > 1) ? ` · ${cell.rowSpan}×${cell.colSpan}` : ''}
                            </div>
                          </div>
                        </>
                      )}
                      {on && <span className="corner badge neutral">已选</span>}
                    </button>
                  )
                })}

                {holes.map((h) => {
                  const on = sel.some((s) => s.k === 'h' && s.r === h.r && s.c === h.c)
                  return (
                    <button
                      key={`h${h.r}-${h.c}`}
                      className={'cell empty' + (on ? ' selected' : '') + (pendingPlace ? ' droppable' : '')}
                      style={{ gridColumn: `${h.c}`, gridRow: `${h.r}` }}
                      onClick={() => toggleHole(h)}
                      title={`第 ${h.r} 行 · 第 ${h.c} 列`}
                    >
                      {pendingPlace ? (
                        <span className="hole-lb">放这里</span>
                      ) : (
                        <>
                          <span className="hole-plus">+</span>
                          <span className="hole-co">{h.r}-{h.c}</span>
                        </>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="tiny muted" style={{ marginTop: 10, lineHeight: 1.75 }}>
              点格子选中，<b>空格也能选中</b>：选中空格后可以就地新建格子、放一台电器，
              或者把空格和旁边的格子一起选上再「合并」——这就是电视柜中间那种大格子的做法。
              右边点未布局的位置，再点空格即可把它放进去。
              改错了随时「撤销」，也可以按 ⌘Z / Ctrl+Z。
            </div>
          </div>

          <div>
            {picker ? (
              <div className="panel">
                <h3>
                  放一台电器
                  <button className="link-back" onClick={() => setPicker(null)}>取消</button>
                </h3>
                <div className="hint">
                  电器位固定属于柜体，不收纳物品；渲染成剪影，也不会出现在「放在哪」的候选里。
                </div>
                {FIXTURE_GROUPS.map((g) => (
                  <div key={g}>
                    <div className="fx-group">{g}</div>
                    <div className="fx-grid">
                      {FIXTURES.filter((f) => f.group === g).map((f) => (
                        <button key={f.key} className="fx-tile" onClick={() => applyFixture(f.key)}>
                          <FixtureIcon name={f.key} />
                          <span>{f.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <>
                <div className="panel" style={{ marginBottom: 12 }}>
                  <h3>选中状态</h3>

                  {sel.length === 0 && (
                    <div className="hint">
                      还没有选中任何东西。<br />
                      点空格可以就地建格子或放电器；选中两个以上再合并，就能做出跨行的电视位。
                    </div>
                  )}

                  {selCells.length === 1 && selHoles.length === 0 && (
                    <div>
                      <label className="tiny muted" style={{ display: 'block', marginBottom: 6 }}>这一格叫什么</label>
                      <input
                        className="input"
                        value={selCells[0].name}
                        onChange={(e) => { selCells[0].name = e.target.value; setDirty(true); rerender() }}
                      />
                      <div className="tiny muted" style={{ marginTop: 8, lineHeight: 1.7 }}>
                        占 {selCells[0].rowSpan || 1} 行 × {selCells[0].colSpan || 1} 列
                        {selCells[0].fixture
                          ? ' · 电器位'
                          : ` · ${countIn(selCells[0])} 件物品`}
                      </div>

                      {selCells[0].fixture ? (
                        <>
                          <div className="fx-cur">
                            <FixtureIcon name={selCells[0].fixture} />
                            <span>{fixtureName(selCells[0].fixture)}</span>
                          </div>
                          <div className="btn-row">
                            <button className="btn sm" onClick={() => setPicker({ type: 'cell', id: selCells[0].id })}>
                              换个电器
                            </button>
                            <button className="btn sm ghost" onClick={clearFixture}>改回收纳格</button>
                          </div>
                        </>
                      ) : (
                        <div className="btn-row">
                          <button className="btn sm" onClick={() => setPicker({ type: 'cell', id: selCells[0].id })}>
                            <Icon name="plug" size={14} />这一格是电器
                          </button>
                        </div>
                      )}

                      <div className="btn-row" style={{ marginTop: 14 }}>
                        <button
                          className={'btn sm' + (confirmKey === 'del:' + selCells[0].id ? ' danger' : ' ghost')}
                          onClick={() => removeCell(selCells[0])}
                        >
                          <Icon name="trash" size={14} />
                          {confirmKey === 'del:' + selCells[0].id ? '确认删除' : '删除这一格'}
                        </button>
                      </div>
                    </div>
                  )}

                  {selCells.length === 0 && selHoles.length === 1 && (
                    <div>
                      <div className="hint">
                        空格 <b style={{ color: 'var(--text)' }}>第 {selHoles[0].r} 行 · 第 {selHoles[0].c} 列</b>
                      </div>
                      <div className="btn-row">
                        <button className="btn sm" onClick={() => createAt(selHoles[0])}>
                          <Icon name="plus" size={14} />新建格子
                        </button>
                        <button
                          className="btn sm"
                          onClick={() => setPicker({ type: 'hole', r: selHoles[0].r, c: selHoles[0].c })}
                        >
                          <Icon name="plug" size={14} />放电器
                        </button>
                      </div>
                      <div className="hint" style={{ marginTop: 10 }}>
                        也可以再选上旁边的格子，点「合并」把这块并成一个大格。
                      </div>
                    </div>
                  )}

                  {multi && (
                    <div>
                      <div className="hint">
                        已选 {selCells.length} 个格子和 {selHoles.length} 个空格。
                        合并取它们的外接矩形，物品会并入保留下来的那一格，
                        其余格子退回未布局（结构还在，可以再放回去）。
                      </div>
                      <div className="btn-row">
                        <button className="btn sm primary" onClick={doMerge}>合并成一块</button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="panel">
                  <h3>未布局的位置（{unplaced.length}）</h3>
                  {unplaced.length === 0 && <div className="hint">全部位置都已在格子里。</div>}
                  <div className="unplaced">
                    {unplaced.map((u) => (
                      <button
                        key={u.id}
                        className={'chip' + (pendingPlace === u.id ? ' on' : '')}
                        onClick={() => {
                          setPendingPlace(pendingPlace === u.id ? null : u.id)
                          setPicker(null)
                        }}
                      >
                        {u.fixture ? fixtureName(u.fixture) : u.name}
                      </button>
                    ))}
                  </div>
                  {pendingPlace && (
                    <div className="hint" style={{ marginTop: 10, color: 'var(--brand)' }}>
                      已选中「{draft.find((k) => k.id === pendingPlace)?.name}」，现在点左边的空格子把它放进去。
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
