import React from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Icon } from './ui.jsx'
import { api } from '../api.js'
import { totals, allCabinets } from '../data.js'

const MAIN = [
  { to: '/', label: '总览', icon: 'home' },
  { to: '/locations', label: '位置', icon: 'layers' },
  { to: '/search', label: '搜索', icon: 'search' },
]

const TOOLS = [
  { to: '/item/new', label: '放入物品', icon: 'plus' },
  { to: '/print', label: '标签', icon: 'qr' },
  { to: '/settings', label: '设置', icon: 'user' },
]

/** 桌面端左侧导航；手机上由 CSS 隐藏，改用底部 tab */
export default function Sidebar({ user }) {
  const { pathname } = useLocation()
  const nav = useNavigate()
  const t = totals()
  const on = (to) => (to === '/' ? pathname === '/' : pathname.startsWith(to))

  const logout = async () => {
    await api.logout().catch(() => {})
    window.location.href = '/'
  }

  return (
    <aside className="sidebar">
      <div className="sb-brand">
        <span className="sb-logo"><Icon name="box" size={17} /></span>
        <span className="sb-name">收纳管家</span>
      </div>

      <nav className="sb-nav">
        {MAIN.map((n) => (
          <Link key={n.to} to={n.to} className={'sb-item' + (on(n.to) ? ' on' : '')} title={n.label}>
            <Icon name={n.icon} size={19} />
            <span className="sb-label">{n.label}</span>
          </Link>
        ))}
      </nav>

      <div className="sb-sep" />

      <nav className="sb-nav">
        {TOOLS.map((n) => (
          <Link key={n.to} to={n.to} className={'sb-item' + (on(n.to) ? ' on' : '')} title={n.label}>
            <Icon name={n.icon} size={19} />
            <span className="sb-label">{n.label}</span>
          </Link>
        ))}
      </nav>

      <div className="sb-foot">
        <div className="sb-stat"><b>{t.locations}</b><span>处位置</span></div>
        <div className="sb-stat"><b>{allCabinets().length}</b><span>个柜子</span></div>
        <div className="sb-stat"><b>{t.items}</b><span>件物品</span></div>
      </div>

      {user && (
        <div className="sb-user">
          <div className="sb-avatar">{(user.displayName || user.username).slice(0, 1)}</div>
          <div className="sb-user-main">
            <div className="sb-user-name">{user.displayName || user.username}</div>
            <div className="sb-user-role">{user.role === 'admin' ? '管理员' : '成员'}</div>
          </div>
          <button className="sb-logout" onClick={logout} title="退出登录">
            <Icon name="back" size={15} />
          </button>
        </div>
      )}
    </aside>
  )
}
