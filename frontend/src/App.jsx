import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Routes, Route, useLocation, useNavigationType, useParams, useNavigate } from 'react-router-dom'
import { BottomNav } from './components/ui.jsx'
import Sidebar from './components/Sidebar.jsx'
import { useDb, refresh } from './data.js'
import { api, subscribeConnection, isConnected } from './api.js'

import Home from './pages/Home.jsx'
import Locations from './pages/Locations.jsx'
import LocationManager from './pages/LocationManager.jsx'
import RoomView from './pages/RoomView.jsx'
import CabinetView from './pages/CabinetView.jsx'
import CabinetEditor from './pages/CabinetEditor.jsx'
import LocationDetail from './pages/LocationDetail.jsx'
import ItemForm from './pages/ItemForm.jsx'
import SearchPage from './pages/SearchPage.jsx'
import PrintLabels from './pages/PrintLabels.jsx'
import Settings from './pages/Settings.jsx'
import Account from './pages/Account.jsx'
import Login from './pages/Login.jsx'
import Setup from './pages/Setup.jsx'

/** 扫码短链落地：把 /p/<token> 换成 /loc/<id> */
function ScanLanding() {
  const { token } = useParams()
  const nav = useNavigate()
  const [err, setErr] = useState('')

  useEffect(() => {
    let alive = true
    api.resolve(token)
      .then((r) => { if (alive) nav('/loc/' + r.id, { replace: true }) })
      .catch((e) => { if (alive) setErr(e.message) })
    return () => { alive = false }
  }, [token, nav])

  if (err) {
    return (
      <div className="empty-state">
        打不开这个位置
        <div className="tiny muted" style={{ marginTop: 8 }}>{err}</div>
        <button className="btn sm" style={{ marginTop: 16 }} onClick={() => nav('/')}>回首页</button>
      </div>
    )
  }
  return <div className="splash">正在打开…</div>
}

function Splash({ text = '正在打开…' }) {
  return (
    <div className="splash">
      <span className="splash-dot" />
      {text}
    </div>
  )
}

/**
 * 换页时复位滚动。
 *
 * 浏览器只在前进/后退时自己记位置。SPA 里从一屏柜子点进详情，会停在
 * 页面中间甚至底部，装到主屏后没有地址栏，这种"从半空开始"特别像出错。
 * 前进则回到顶部，后退则回到上一次停留的位置。
 */
function ScrollManager() {
  const { key } = useLocation()
  const navType = useNavigationType()
  const saved = useRef(new Map())

  // 随手记录当前这一页滚到哪了（滚动事件本身很频繁，只写 Map 不做渲染）
  useEffect(() => {
    const remember = () => saved.current.set(key, window.scrollY)
    window.addEventListener('scroll', remember, { passive: true })
    return () => window.removeEventListener('scroll', remember)
  }, [key])

  useLayoutEffect(() => {
    const y = navType === 'POP' ? saved.current.get(key) || 0 : 0
    window.scrollTo(0, y)
  }, [key])

  return null
}

/**
 * 连不上服务时的常驻提示。
 *
 * 装到主屏以后没有地址栏、没有刷新按钮，NAS 重启的那几十秒里
 * 用户只会觉得"点了没反应"。这里把状态挑明，并给一个重试入口。
 */
function ConnectionBar() {
  const online = useSyncExternalStore(subscribeConnection, isConnected, () => true)
  if (online) return null
  return (
    <div className="conn-bar" role="status">
      <span className="conn-dot" />
      <span>连不上服务，看看 NAS 是不是没开</span>
      <button onClick={() => refresh().catch(() => {})}>重试</button>
    </div>
  )
}

/**
 * 数据是整份拉在内存里的，家里另一个人刚放进去的东西不会自己出现。
 * 这里在「回到前台」和「页面一直开着」两个时机静默对一次数据库：
 * 切回来那次最有用——装到主屏后没有刷新按钮，切出去再回来是最自然的动作。
 *
 * 编辑态（录入表单、布局草稿、打印页）不刷，免得把用户正在填的东西冲掉。
 * 失败不提示：连不上时顶部那条常驻提示已经说明问题了。
 */
function useLivePull(enabled) {
  useEffect(() => {
    if (!enabled) return
    let last = Date.now()

    const pull = async () => {
      if (document.visibilityState !== 'visible') return
      // 切来切去很频繁，20 秒内不重复打
      if (Date.now() - last < 20000) return
      last = Date.now()
      try {
        await refresh()
      } catch {
        /* 交给顶部提示条 */
      }
    }

    const onBack = () => {
      if (document.visibilityState === 'visible') pull()
    }

    document.addEventListener('visibilitychange', onBack)
    window.addEventListener('focus', onBack)
    window.addEventListener('pageshow', onBack)
    const timer = setInterval(pull, 90000)
    return () => {
      document.removeEventListener('visibilitychange', onBack)
      window.removeEventListener('focus', onBack)
      window.removeEventListener('pageshow', onBack)
      clearInterval(timer)
    }
  }, [enabled])
}

/**
 * 兜底错误边界。
 * 家庭应用没有监控，出问题时最怕白屏——至少让用户看到发生了什么、能回首页。
 */
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('页面出错了', error, info)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="empty-state">
        这一页出错了
        <div className="tiny muted" style={{ marginTop: 8, maxWidth: 420, lineHeight: 1.7 }}>
          {String(this.state.error?.message || this.state.error)}
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
          <button className="btn sm" onClick={() => this.setState({ error: null })}>再试一次</button>
          <button className="btn sm primary" onClick={() => { window.location.href = '/' }}>回首页</button>
        </div>
      </div>
    )
  }
}

export default function App() {
  const { pathname } = useLocation()
  // 一个订阅点：任何数据变化都会重渲染整棵树，页面里的同步选择器拿到新值
  useDb()

  const [auth, setAuth] = useState({ phase: 'loading', user: null, error: '' })

  const bare = pathname.endsWith('/edit') || pathname.startsWith('/print') || pathname.startsWith('/item/')
  useLivePull(auth.phase === 'ready' && !bare)

  const boot = async () => {
    setAuth({ phase: 'loading', user: null, error: '' })
    try {
      const b = await api.bootstrap()
      if (!b.initialized) return setAuth({ phase: 'setup', user: null, error: '' })

      let user = null
      try {
        user = await api.me()
      } catch (e) {
        if (e.status === 401) return setAuth({ phase: 'login', user: null, error: '' })
        throw e
      }
      await refresh()
      setAuth({ phase: 'ready', user, error: '' })
    } catch (e) {
      setAuth({ phase: 'error', user: null, error: e.message || '服务没响应' })
    }
  }

  useEffect(() => { boot() }, [])

  if (auth.phase === 'loading') return <Splash />
  if (auth.phase === 'error') {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <h1 style={{ fontSize: 18, marginBottom: 8 }}>连不上服务</h1>
          <div className="tiny muted" style={{ lineHeight: 1.8, marginBottom: 16 }}>{auth.error}</div>
          <button className="btn primary block" onClick={boot}>重试</button>
        </div>
      </div>
    )
  }
  if (auth.phase === 'setup') {
    return <Setup onDone={async (user) => { await refresh(); setAuth({ phase: 'ready', user, error: '' }) }} />
  }
  if (auth.phase === 'login') {
    return <Login onDone={async (user) => { await refresh(); setAuth({ phase: 'ready', user, error: '' }) }} />
  }

  const wide = pathname.endsWith('/edit') || pathname.startsWith('/print')

  return (
    <>
      <ConnectionBar />
      <div className={'app' + (wide ? ' wide' : '')}>
        <ScrollManager />
        <Sidebar user={auth.user} />
        <div className="main">
          <ErrorBoundary key={pathname}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/locations" element={<Locations />} />
              <Route path="/locations/manage" element={<LocationManager />} />
              <Route path="/room/:id" element={<RoomView />} />
              <Route path="/cabinet/:id" element={<CabinetView />} />
              <Route path="/cabinet/:id/edit" element={<CabinetEditor />} />
              <Route path="/loc/:id" element={<LocationDetail />} />
              <Route path="/item/new" element={<ItemForm />} />
              <Route path="/item/:id" element={<ItemForm />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/print" element={<PrintLabels />} />
              <Route path="/settings" element={<Settings user={auth.user} />} />
              <Route path="/account" element={<Account user={auth.user} />} />
              <Route path="/p/:token" element={<ScanLanding />} />
              <Route path="*" element={<div className="empty-state">这个页面不存在</div>} />
            </Routes>
          </ErrorBoundary>
        </div>
        {!bare && <BottomNav />}
      </div>
    </>
  )
}
