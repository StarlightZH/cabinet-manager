import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon, TopBar, Sec } from '../components/ui.jsx'
import { totals, allCabinets, allRooms, refresh } from '../data.js'
import { api } from '../api.js'
import { toast, toastError } from '../toast.js'

function Row({ icon, title, desc, right, onClick }) {
  return (
    <button className="row" onClick={onClick}>
      <div style={{ width: 34, height: 34, borderRadius: 9, background: 'var(--surface-3)', display: 'grid', placeItems: 'center', flex: '0 0 34px', color: 'var(--text-2)' }}>
        <Icon name={icon} size={17} />
      </div>
      <div className="body">
        <div className="t">{title}</div>
        {desc && <div className="d">{desc}</div>}
      </div>
      {right || <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />}
    </button>
  )
}

const fmtSize = (n) => {
  if (!n) return '0 B'
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB'
  return (n / 1024 / 1024).toFixed(1) + ' MB'
}

const fmtTime = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

const LINK_ROW = { textDecoration: 'none', color: 'inherit' }

export default function Settings({ user }) {
  const nav = useNavigate()
  const t = totals()
  const [status, setStatus] = useState(null)
  const [busy, setBusy] = useState(false)
  const [purgeOpen, setPurgeOpen] = useState(false)
  const [purgeWord, setPurgeWord] = useState('')
  const [ver, setVer] = useState(null)

  const load = () => api.status().then(setStatus).catch(() => {})

  useEffect(() => {
    load()
    api.version().then(setVer).catch(() => {})
  }, [])

  const backupNow = async () => {
    if (busy) return
    setBusy(true)
    try {
      const r = await api.doBackup()
      toast(`已备份 ${r.filename}（${fmtSize(r.size)}）`)
      load()
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(false)
    }
  }

  const doPurge = async () => {
    if (busy) return
    setBusy(true)
    try {
      const r = await api.purge(purgeWord.trim())
      await refresh()
      setPurgeOpen(false)
      setPurgeWord('')
      toast(`已清空，清空前的数据备份在 ${r.backup}`)
      load()
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(false)
    }
  }

  const logout = async () => {
    await api.logout().catch(() => {})
    window.location.href = '/'
  }

  return (
    <>
      <TopBar title="我的" />
      <div className="page narrow">
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 48, height: 48, borderRadius: '50%', background: 'var(--brand-soft)', color: 'var(--brand)', display: 'grid', placeItems: 'center', fontSize: 18, fontWeight: 600, flex: '0 0 48px' }}>
            {(user?.displayName || user?.username || '?').slice(0, 1)}
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 15.5, fontWeight: 600 }}>{user?.displayName || user?.username}</div>
            <div className="tiny muted">{user?.role === 'admin' ? '管理员' : '成员'}</div>
          </div>
          {user?.role === 'admin' && (
            <button className="btn sm ghost" onClick={() => nav('/account')}>成员</button>
          )}
        </div>

        <div className="stats" style={{ marginTop: 14 }}>
          <div className="stat"><div className="n">{allRooms().length}</div><div className="l">房间</div></div>
          <div className="stat"><div className="n">{allCabinets().length}</div><div className="l">柜子</div></div>
          <div className="stat"><div className="n">{t.items}</div><div className="l">物品</div></div>
        </div>

        <Sec title="数据" />
        <div className="rows">
          <Row
            icon="db"
            title="自动备份"
            desc={status?.lastBackup
              ? `上次 ${fmtTime(status.lastBackup.createdAt)} · ${fmtSize(status.lastBackup.size)}`
              : '还没有备份记录，点一下立即备份'}
            right={<span className="badge ghost">{busy ? '备份中…' : '立即备份'}</span>}
            onClick={backupNow}
          />
          <a className="row" href="/api/export/excel" download style={LINK_ROW}>
            <div style={{ width: 34, height: 34, borderRadius: 9, background: 'var(--surface-3)', display: 'grid', placeItems: 'center', flex: '0 0 34px', color: 'var(--text-2)' }}>
              <Icon name="export" size={17} />
            </div>
            <div className="body">
              <div className="t">导出 Excel</div>
              <div className="d">位置、物品、药品三张表</div>
            </div>
            <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
          </a>
          <a className="row" href="/api/export/json" download style={LINK_ROW}>
            <div style={{ width: 34, height: 34, borderRadius: 9, background: 'var(--surface-3)', display: 'grid', placeItems: 'center', flex: '0 0 34px', color: 'var(--text-2)' }}>
              <Icon name="db" size={17} />
            </div>
            <div className="body">
              <div className="t">导出 JSON 快照</div>
              <div className="d">完整数据，用于迁移或恢复</div>
            </div>
            <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
          </a>
          <Row icon="qr" title="位置标签" desc="批量生成并打印二维码" onClick={() => nav('/print')} />
        </div>

        <Sec title="管理" />
        <div className="rows">
          {user?.role === 'admin' && (
            <Row icon="user" title="账号与成员" desc="创建账号、重置密码、停用" onClick={() => nav('/account')} />
          )}
          <Row
            icon="box"
            title="房间与柜子"
            desc={`${allRooms().length} 个房间 · ${allCabinets().length} 个柜子`}
            onClick={() => nav('/locations/manage')}
          />
          <Row icon="layers" title="位置浏览" desc="按房间查看所有柜子" onClick={() => nav('/locations')} />
          {user?.role === 'admin' && (
            <Row
              icon="trash"
              title="清空所有位置与物品"
              desc="账号会保留，清空前自动备份一份"
              onClick={() => { setPurgeWord(''); setPurgeOpen(true) }}
            />
          )}
        </div>

        <Sec title="关于" />
        <div className="rows">
          <Row
            icon="alert"
            title="版本"
            desc={ver?.builtAt ? `构建于 ${ver.builtAt}` : 'v1.0 · 自托管 · 仅内网访问'}
            right={<span className="tiny muted">{ver?.version || 'v1.0'}</span>}
          />
          <Row
            icon="refresh"
            title="重新载入应用"
            desc="装成 app 后没有地址栏，用这里换到最新版"
            onClick={() => window.location.reload()}
          />
          <Row icon="back" title="退出登录" desc={user?.username} onClick={logout} />
        </div>

        <div className="tiny muted" style={{ textAlign: 'center', marginTop: 22, lineHeight: 1.8 }}>
          收纳管家 · 只在你自己的网络里运行<br />
          数据存在部署目录的 data 卷里
        </div>
      </div>

      {purgeOpen && (
        <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) setPurgeOpen(false) }}>
          <div className="modal">
            <h3>确定清空所有数据？</h3>
            <div className="tiny muted" style={{ lineHeight: 1.8, marginBottom: 14 }}>
              所有房间、柜子、格子、物品和照片都会被删除，账号会保留。
              清空之前会自动做一份备份，但你得记得备份放在哪。
            </div>
            <div className="field">
              <label>输入「清空全部数据」确认</label>
              <input
                className="input"
                autoFocus
                value={purgeWord}
                onChange={(e) => setPurgeWord(e.target.value)}
                placeholder="清空全部数据"
              />
            </div>
            <div className="btn-row" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
              <button className="btn sm ghost" onClick={() => setPurgeOpen(false)}>取消</button>
              <button
                className="btn sm danger"
                disabled={busy || purgeWord.trim() !== '清空全部数据'}
                onClick={doPurge}
              >
                {busy ? '清空中…' : '清空'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
