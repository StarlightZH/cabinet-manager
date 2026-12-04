import React, { useState } from 'react'
import { api } from '../api.js'

export default function Login({ onDone }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    setErr('')
    setBusy(true)
    try {
      const res = await api.login(username.trim(), password)
      onDone(res.user)
    } catch (ex) {
      setErr(ex.message || '登录失败')
      setBusy(false)
    }
  }

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-brand">
          <span className="auth-logo">柜</span>
          <div>
            <h1>收纳管家</h1>
            <div className="tiny muted">家里的东西，放在哪</div>
          </div>
        </div>

        <div className="field">
          <label>用户名</label>
          <input
            className="input"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoFocus
            placeholder="家里的账号"
          />
        </div>

        <div className="field">
          <label>密码</label>
          <input
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            placeholder="••••••"
          />
        </div>

        {err && <div className="auth-err">{err}</div>}

        <button className="btn primary block" type="submit" disabled={busy || !username || !password}>
          {busy ? '登录中…' : '登录'}
        </button>

        <div className="auth-foot">
          这是内网服务，只有连上家里网络才能打开
        </div>
      </form>
    </div>
  )
}
