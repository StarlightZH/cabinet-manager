import React, { useState } from 'react'
import { api } from '../api.js'

export default function Setup({ onDone }) {
  const [username, setUsername] = useState('admin')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    if (username.trim().length < 2) return setErr('用户名至少 2 个字')
    if (password.length < 6) return setErr('密码至少 6 位，别设 123456')
    if (password !== confirm) return setErr('两次输入的密码不一样')

    setErr('')
    setBusy(true)
    try {
      const res = await api.setup({
        username: username.trim(),
        password,
        displayName: displayName.trim() || username.trim(),
      })
      onDone(res.user)
    } catch (ex) {
      setErr(ex.message || '创建失败')
      setBusy(false)
    }
  }

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-brand">
          <span className="auth-logo">柜</span>
          <div>
            <h1>第一次使用</h1>
            <div className="tiny muted">先建一个管理员账号，之后可以再添加家人</div>
          </div>
        </div>

        <div className="field">
          <label>管理员用户名</label>
          <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
        </div>

        <div className="field">
          <label>显示名（可选）</label>
          <input className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="比如：爸爸" />
        </div>

        <div className="field">
          <label>密码</label>
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="至少 6 位" autoComplete="new-password" />
        </div>

        <div className="field">
          <label>再输一次</label>
          <input className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        </div>

        {err && <div className="auth-err">{err}</div>}

        <button className="btn primary block" type="submit" disabled={busy}>
          {busy ? '创建中…' : '创建账号并进入'}
        </button>

        <div className="auth-foot">
          密码只存在家里的 NAS 上，忘记的话可以在服务器上重置
        </div>
      </form>
    </div>
  )
}
