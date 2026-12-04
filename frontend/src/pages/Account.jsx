import React, { useEffect, useState } from 'react'
import { Icon, TopBar } from '../components/ui.jsx'
import { api } from '../api.js'
import { toast, toastError } from '../toast.js'

const ROLE_LABEL = { admin: '管理员', member: '成员' }

export default function Account({ user }) {
  const [list, setList] = useState(null)
  const [busy, setBusy] = useState(false)
  const [sheet, setSheet] = useState(null)   // { mode:'new'|'reset', target? }
  const [form, setForm] = useState({ username: '', displayName: '', password: '', role: 'member' })
  const [confirmDel, setConfirmDel] = useState(null)

  const load = () => api.users().then(setList).catch(toastError)
  useEffect(() => { load() }, [])

  if (user?.role !== 'admin') {
    return (
      <>
        <TopBar title="账号与成员" back="/settings" />
        <div className="empty-state">只有管理员能管理账号</div>
      </>
    )
  }

  const openNew = () => {
    setForm({ username: '', displayName: '', password: '', role: 'member' })
    setSheet({ mode: 'new' })
  }

  const openReset = (t) => {
    setForm({ ...form, password: '' })
    setSheet({ mode: 'reset', target: t })
  }

  const submit = async () => {
    if (busy) return
    setBusy(true)
    try {
      if (sheet.mode === 'new') {
        if (form.username.trim().length < 2) throw new Error('用户名至少 2 个字')
        if (form.password.length < 6) throw new Error('密码至少 6 位')
        await api.createUser({
          username: form.username.trim(),
          password: form.password,
          displayName: form.displayName.trim() || form.username.trim(),
          role: form.role,
        })
        toast('成员已创建')
      } else {
        if (form.password.length < 6) throw new Error('密码至少 6 位')
        await api.patchUser(sheet.target.id, { password: form.password })
        toast('密码已重置')
      }
      setSheet(null)
      load()
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(false)
    }
  }

  const toggleActive = async (t) => {
    try {
      await api.patchUser(t.id, { isActive: !t.isActive })
      toast(t.isActive ? '已停用' : '已启用')
      load()
    } catch (e) {
      toastError(e)
    }
  }

  const doDelete = async (t) => {
    if (confirmDel !== t.id) return setConfirmDel(t.id)
    try {
      await api.deleteUser(t.id)
      toast('已删除')
      setConfirmDel(null)
      load()
    } catch (e) {
      toastError(e)
      setConfirmDel(null)
    }
  }

  return (
    <>
      <TopBar
        title="账号与成员"
        sub={list ? `${list.length} 个账号` : ''}
        back="/settings"
        right={
          <button className="btn sm primary" onClick={openNew}>
            <Icon name="plus" size={15} />成员
          </button>
        }
      />

      <div className="page narrow">
        <div className="mgr-tip">
          家里人可以各自用自己的账号登录，看到的是同一份数据。停用后不能登录，但记录会保留。
        </div>

        {!list && <div className="tiny muted" style={{ padding: 20 }}>加载中…</div>}

        <div className="rows">
          {(list || []).map((u) => {
            const me = u.id === user.id
            return (
              <div key={u.id} className="row" style={{ cursor: 'default' }}>
                <div style={{
                  width: 38, height: 38, borderRadius: '50%', flex: '0 0 38px',
                  background: u.isActive ? 'var(--brand-soft)' : 'var(--surface-3)',
                  color: u.isActive ? 'var(--brand)' : 'var(--faint)',
                  display: 'grid', placeItems: 'center', fontWeight: 600, fontSize: 15,
                }}>
                  {(u.displayName || u.username).slice(0, 1)}
                </div>
                <div className="body">
                  <div className="t">
                    {u.displayName || u.username}
                    {me && <span className="tiny muted" style={{ marginLeft: 6 }}>（我）</span>}
                  </div>
                  <div className="d">
                    @{u.username} · {ROLE_LABEL[u.role]}
                    {!u.isActive && <span style={{ color: 'var(--red)' }}> · 已停用</span>}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="btn sm ghost" onClick={() => openReset(u)}>改密码</button>
                  {!me && (
                    <button className="btn sm ghost" onClick={() => toggleActive(u)}>
                      {u.isActive ? '停用' : '启用'}
                    </button>
                  )}
                  {!me && (
                    <button
                      className={'btn sm' + (confirmDel === u.id ? ' danger' : ' ghost')}
                      onClick={() => doDelete(u)}
                    >
                      {confirmDel === u.id ? '确认' : <Icon name="trash" size={14} />}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        <div className="mgr-note" style={{ marginTop: 14 }}>
          忘记管理员密码时，可以在 NAS 上删掉 data 目录里的会话记录重新初始化 —— 但那样数据也会没，
          所以建议至少留两个管理员账号。
        </div>
      </div>

      {sheet && (
        <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) setSheet(null) }}>
          <div className="modal">
            <h3>{sheet.mode === 'new' ? '新增成员' : `重置「${sheet.target.displayName || sheet.target.username}」的密码`}</h3>

            {sheet.mode === 'new' && (
              <>
                <div className="field">
                  <label>用户名（登录用）</label>
                  <input
                    className="input" autoFocus
                    value={form.username}
                    onChange={(e) => setForm({ ...form, username: e.target.value })}
                    placeholder="比如 lisi"
                  />
                </div>
                <div className="field">
                  <label>显示名</label>
                  <input
                    className="input"
                    value={form.displayName}
                    onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                    placeholder="比如 妈妈"
                  />
                </div>
                <div className="field">
                  <label>角色</label>
                  <div className="chips">
                    {['member', 'admin'].map((r) => (
                      <button
                        key={r}
                        className={'chip' + (form.role === r ? ' on' : '')}
                        onClick={() => setForm({ ...form, role: r })}
                      >
                        {ROLE_LABEL[r]}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            <div className="field">
              <label>{sheet.mode === 'new' ? '初始密码' : '新密码'}</label>
              <input
                className="input" type="password" autoFocus={sheet.mode === 'reset'}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="至少 6 位"
                autoComplete="new-password"
              />
            </div>

            <div className="btn-row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
              <button className="btn sm ghost" onClick={() => setSheet(null)}>取消</button>
              <button className="btn sm primary" onClick={submit} disabled={busy}>
                {busy ? '处理中…' : '确定'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
