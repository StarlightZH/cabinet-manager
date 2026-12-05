import React, { useRef, useState } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { Icon, TopBar } from '../components/ui.jsx'
import LocationPicker from '../components/LocationPicker.jsx'
import {
  CATEGORIES, UNITS, items, locations, byId, canHoldItems,
  expiryState, effectiveExpiry, addItem, updateItem, removeItem, hrefOf,
} from '../data.js'
import { toast, toastError } from '../toast.js'
import { recognize } from '../recognize.js'

export default function ItemForm() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const editing = Boolean(id)
  const src = editing ? items.find((i) => i.id === id) : null

  /** 没指定位置时，落到第一个能放东西的格子上 */
  const fallbackLoc = () => {
    const first = locations.find((l) => canHoldItems(l))
    return first?.id || ''
  }

  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(src?.image ? `/media/${src.image}` : null)
  const [photoRemoved, setPhotoRemoved] = useState(false)
  const fileInput = useRef(null)

  const [name, setName] = useState(src?.name || '')
  const [category, setCategory] = useState(src?.category || '日用品')
  const [qty, setQty] = useState(src?.qty ?? 1)
  const [unit, setUnit] = useState(src?.unit || '件')
  const [locId, setLocId] = useState(src?.locId || sp.get('loc') || fallbackLoc())
  const [note, setNote] = useState(src?.note || '')
  const [isMed, setIsMed] = useState(src?.isMedicine ?? false)
  const [producedOn, setProducedOn] = useState(src?.producedOn || '')
  const [expireOn, setExpireOn] = useState(src?.expireOn || '')
  const [openedOn, setOpenedOn] = useState(src?.openedOn || '')
  const [shelfLife, setShelfLife] = useState(src?.shelfLifeDays || '')
  const [form, setForm] = useState(src?.form || '')
  const [spec, setSpec] = useState(src?.spec || '')
  const [busy, setBusy] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)

  // 识别结果，以及「有没有自动填过」。
  // 第一次识别自动填表单；后来重跑（换了照片、或手动点重试）只更新结果卡片，
  // 不覆盖你已经改过的字。
  const [ocr, setOcr] = useState(null)
  const [rawOpen, setRawOpen] = useState(false)
  const appliedRef = useRef(false)
  const seqRef = useRef(0)

  if (editing && !src) return <div className="empty-state">这件物品找不到了，可能已经被删了</div>

  const medDraft = { isMedicine: true, expireOn, openedOn, shelfLifeDays: Number(shelfLife) || 0 }
  const effExpiry = isMed ? effectiveExpiry(medDraft) : null
  const st = isMed && effExpiry ? expiryState(medDraft) : null

  /** 把识别结果填进表单。只填空着的字段，不动你已经打过的字。 */
  const applyFields = (f) => {
    if (!f) return
    if (f.name) setName((v) => (v.trim() ? v : f.name))
    if (f.spec) setSpec((v) => v || f.spec)
    if (f.dosageForm) setForm((v) => v || f.dosageForm)
    if (f.expireOn) setExpireOn((v) => v || f.expireOn)
    if (f.producedOn) setProducedOn((v) => v || f.producedOn)
    if (f.isMedicine) {
      setIsMed(true)
      setCategory((c) => (c === '药品' ? c : '药品'))
    }
  }

  /** 跑一次识别。seq 用来丢过期结果——连着换几张照片时只认最后一张。 */
  const runOcr = async (input) => {
    if (!input) {
      setOcr(null)
      return
    }
    const seq = ++seqRef.current
    setOcr({ status: 'run' })

    try {
      const r = await recognize(input)
      if (seq !== seqRef.current) return
      if (!r) {
        setOcr(null)
        return
      }
      setOcr({
        status: 'ok',
        ms: r.ms,
        loadMs: r.loadMs || 0,
        texts: r.texts,
        fields: r.fields,
      })
      if (!appliedRef.current) {
        applyFields(r.fields)
        appliedRef.current = true
      }
    } catch (e) {
      if (seq !== seqRef.current) return
      setOcr({ status: 'err', error: e.message || '识别失败' })
    }
  }

  const pickPhoto = (f) => {
    if (!f) return
    setFile(f)
    setPreview(URL.createObjectURL(f))
    setPhotoRemoved(false)
    setRawOpen(false)
    appliedRef.current = false
    runOcr(f)
  }

  /** 重试：编辑已有物品时手上没有 File，把服务端那张图取回来再跑一次。 */
  const retryOcr = async () => {
    let input = file
    if (!input && preview?.startsWith('/media/')) {
      try {
        input = await (await fetch(preview)).blob()
      } catch {
        input = null
      }
    }
    if (!input) return
    appliedRef.current = true // 重跑只更新卡片，不覆盖表单
    runOcr(input)
  }

  const clearPhoto = () => {
    setFile(null)
    setPreview(null)
    setPhotoRemoved(true)
    // 照片没了，识别结果也就没意义了；同时让还没回来的那次请求作废
    seqRef.current += 1
    setOcr(null)
    setRawOpen(false)
    if (fileInput.current) fileInput.current.value = ''
  }

  const save = async () => {
    if (busy) return
    if (!name.trim()) return toast('先给它起个名字')
    if (!locId) return toast('先选一个要放的位置')
    if (!byId(locId)) return toast('选中的位置已经不存在了，重新选一个')

    setBusy(true)
    try {
      const fields = {
        name: name.trim(),
        category,
        quantity: String(qty === '' ? 0 : qty),
        unit,
        locationId: locId,
        note,
        isMedicine: isMed,
        producedOn,
        expireOn,
        openedOn,
        shelfLifeDays: String(shelfLife || ''),
        dosageForm: form,
        spec,
      }
      if (file) fields.file = file
      if (photoRemoved) fields.removePhoto = true

      if (editing) {
        await updateItem(id, fields)
        toast('已保存')
      } else {
        await addItem(fields)
        toast('已放入')
      }
      // 回到这件东西所在的位置，而不是历史上一页 ——
      // 从扫码 / 直接打开链接进来时，历史里没有可靠的上一页。
      nav(hrefOf(locId), { replace: true })
    } catch (e) {
      toastError(e)
      setBusy(false)
    }
  }

  const doDelete = async () => {
    if (!confirmDel) return setConfirmDel(true)
    setBusy(true)
    try {
      await removeItem(id)
      toast('已删除')
      nav('/', { replace: true })
    } catch (e) {
      toastError(e)
      setBusy(false)
    }
  }

  return (
    <>
      <TopBar
        title={editing ? '编辑物品' : '放入物品'}
        sub={src ? src.name : undefined}
        back={hrefOf(locId)}
        right={editing ? (
          <button className={'btn sm' + (confirmDel ? ' danger' : ' ghost')} onClick={doDelete} disabled={busy}>
            <Icon name="trash" size={14} />
            {confirmDel ? '确认删除' : '删除'}
          </button>
        ) : null}
      />

      <div className="page form-page">
        <div className="form-shell">
          {/* 左列：照片与基础信息 */}
          <div>
            <div className="field">
              <label>照片</label>
              {preview ? (
                <div className="photo-drop has">
                  <img src={preview} alt="" />
                  <button
                    onClick={clearPhoto}
                    style={{ position: 'absolute', top: 8, right: 8, background: 'rgba(0,0,0,.5)', color: '#fff', borderRadius: 999, width: 26, height: 26, display: 'grid', placeItems: 'center' }}
                    aria-label="移除照片"
                  >
                    ×
                  </button>
                </div>
              ) : (
                <label className="photo-drop">
                  <Icon name="camera" size={26} style={{ color: 'var(--faint)' }} />
                  <span>拍一张，或从相册选择</span>
                  <span className="tiny" style={{ color: 'var(--faint)' }}>调用系统相机，不需要授权</span>
                  <input
                    ref={fileInput}
                    type="file" accept="image/*" capture="environment" style={{ display: 'none' }}
                    onChange={(e) => pickPhoto(e.target.files?.[0])}
                  />
                </label>
              )}
            </div>

            {/* 识别：拍完自动跑一次，只填空着的字段，结果当建议给人确认 */}
            {ocr && (
              <div className={'ocr-card' + (ocr.status === 'err' ? ' bad' : '')}>
                <div className="ocr-head">
                  <span className="ocr-name">
                    {ocr.status === 'err' ? '没认出来' : ocr.status === 'run' ? '识别中…' : '识别结果'}
                  </span>
                  {ocr.status === 'ok' && (
                    <span className="tiny muted">
                      {ocr.ms} ms
                      {ocr.loadMs ? ` · 首次另加 ${(ocr.loadMs / 1000).toFixed(1)}s 加载` : ''}
                    </span>
                  )}
                  {ocr.status === 'ok' && (
                    <button className="ocr-link" onClick={() => setRawOpen((v) => !v)}>
                      {rawOpen ? '收起原文' : '看原文'}
                    </button>
                  )}
                </div>

                {ocr.status === 'run' && (
                  <div className="ocr-bar"><i style={{ width: '65%' }} /></div>
                )}

                {ocr.status === 'err' && (
                  <div className="tiny" style={{ color: 'var(--red)', lineHeight: 1.6 }}>{ocr.error}</div>
                )}

                {ocr.status === 'ok' && (
                  <>
                    <div className="ocr-fields">
                      {ocr.fields?.name && <span><b>名称</b>{ocr.fields.name}</span>}
                      {ocr.fields?.spec && <span><b>规格</b>{ocr.fields.spec}</span>}
                      {ocr.fields?.dosageForm && <span><b>剂型</b>{ocr.fields.dosageForm}</span>}
                      {ocr.fields?.expireOn && <span><b>到期</b>{ocr.fields.expireOn}</span>}
                      {ocr.fields?.producedOn && <span><b>生产</b>{ocr.fields.producedOn}</span>}
                      {ocr.fields?.approval && <span><b>文号</b>{ocr.fields.approval}</span>}
                      {ocr.fields?.isMedicine && <span><b>药品</b>是</span>}
                      {!ocr.fields?.name && !ocr.fields?.spec && !ocr.fields?.expireOn && (
                        <span className="muted">没解析出字段，看看原文</span>
                      )}
                    </div>

                    {rawOpen && (
                      <pre className="ocr-raw">{ocr.texts.join('\n') || '（没认出文字）'}</pre>
                    )}

                    <div className="ocr-actions">
                      <button className="btn sm ghost" onClick={() => applyFields(ocr.fields)}>
                        填入表单
                      </button>
                    </div>
                  </>
                )}

                {ocr.status === 'err' && (
                  <div className="ocr-actions">
                    <button className="btn sm ghost" onClick={retryOcr}>重试</button>
                  </div>
                )}
              </div>
            )}

            <div className="field">
              <label>名称</label>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="比如：布洛芬缓释胶囊" autoFocus={!editing} />
            </div>

            <div className="field">
              <label>类别</label>
              <div className="chips" style={{ flexWrap: 'wrap', overflow: 'visible' }}>
                {CATEGORIES.map((c) => (
                  <button
                    key={c}
                    className={'chip' + (category === c ? ' on' : '')}
                    onClick={() => {
                      setCategory(c)
                      if (c === '药品') setIsMed(true)
                    }}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 右列：数量、位置、药品与备注 */}
          <div>
            <div className="field">
              <label>数量</label>
              <div className="grid2">
                <div style={{ display: 'flex', alignItems: 'center', gap: 0, border: '1px solid var(--line)', borderRadius: 11, background: 'var(--surface)', overflow: 'hidden' }}>
                  <button style={{ width: 40, height: 42, fontSize: 18, color: 'var(--text-2)' }} onClick={() => setQty(Math.max(0, Number(qty) - 1))}>−</button>
                  <input
                    className="input" style={{ border: 'none', textAlign: 'center', padding: '10px 0', width: '100%' }}
                    value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal"
                  />
                  <button style={{ width: 40, height: 42, fontSize: 18, color: 'var(--text-2)' }} onClick={() => setQty(Number(qty) + 1)}>+</button>
                </div>
                <select className="input" value={unit} onChange={(e) => setUnit(e.target.value)}>
                  {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </div>
            </div>

            <div className="field">
              <label>放在哪</label>
              <LocationPicker value={locId} onChange={setLocId} />
              <div className="tiny muted" style={{ marginTop: 6 }}>
                逐级点选，只有一个位置的那一级会自动展开
              </div>
            </div>

            <div className="divider" />

            <div className="switch-row">
              <div>
                <div style={{ fontSize: 14.5, fontWeight: 500, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Icon name="alert" size={15} style={{ color: 'var(--amber)' }} />这是药品
                </div>
                <div className="tiny muted">填了有效期，首页会自动提醒临期</div>
              </div>
              <button className={'switch' + (isMed ? ' on' : '')} onClick={() => setIsMed(!isMed)} aria-label="切换药品"><i /></button>
            </div>

            {isMed && (
              <div style={{ marginTop: 6 }}>
                <div className="grid2">
                  <div className="field">
                    <label>生产日期</label>
                    <input className="input" type="date" value={producedOn} onChange={(e) => setProducedOn(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>到期日</label>
                    <input className="input" type="date" value={expireOn} onChange={(e) => setExpireOn(e.target.value)} />
                  </div>
                </div>
                <div className="grid2">
                  <div className="field">
                    <label>开封日（可选）</label>
                    <input className="input" type="date" value={openedOn} onChange={(e) => setOpenedOn(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>开封后可用天数</label>
                    <input className="input" inputMode="numeric" placeholder="比如 180" value={shelfLife} onChange={(e) => setShelfLife(e.target.value.replace(/\D/g, ''))} />
                  </div>
                </div>
                <div className="grid2">
                  <div className="field">
                    <label>剂型</label>
                    <input className="input" placeholder="片剂 / 胶囊" value={form} onChange={(e) => setForm(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>规格</label>
                    <input className="input" placeholder="0.3g×20粒" value={spec} onChange={(e) => setSpec(e.target.value)} />
                  </div>
                </div>
                {st && (
                  <div className="card flat" style={{ background: 'var(--surface-2)', marginBottom: 16 }}>
                    <div className="tiny muted">按规则计算的实际到期日</div>
                    <div style={{ fontSize: 15, fontWeight: 500, marginTop: 3 }}>
                      {effExpiry}
                      <span className={'badge ' + (st.days < 0 ? 'danger' : st.days <= 30 ? 'warn' : 'ok')} style={{ marginLeft: 8 }}>{st.text}</span>
                    </div>
                    {openedOn && shelfLife ? (
                      <div className="tiny muted" style={{ marginTop: 4 }}>
                        取「到期日」与「开封日 + {shelfLife} 天」中较早的一个
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            )}

            <div className="field">
              <label>备注</label>
              <textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="比如：牙疼时用，放最下层" />
            </div>
          </div>
        </div>
      </div>

      <div className="sticky-save form-save">
        <button className="btn primary block" onClick={save} disabled={!name.trim() || busy}>
          {busy ? '保存中…' : editing ? '保存修改' : '放入柜子'}
        </button>
      </div>
    </>
  )
}
