import React, { useState } from 'react'
import { Icon, TopBar } from '../components/ui.jsx'
import { locations, pathText, qrUrl, countOf } from '../data.js'

export default function PrintLabels() {
  // 房间不需要贴标签；电器位不是收纳空间，也不打
  const targets = locations.filter((l) => l.kind !== 'room' && !l.fixture && l.qr)
  const [picked, setPicked] = useState(() => targets.slice(0, 9).map((t) => t.id))

  const toggle = (id) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))

  return (
    <>
      <TopBar
        title="打印位置标签"
        sub={`已选 ${picked.length} 个位置`}
        back="/locations"
        right={
          <button className="btn sm primary" onClick={() => window.print()}>
            <Icon name="print" size={15} />打印
          </button>
        }
      />

      <div style={{ padding: '0 16px 40px', display: 'grid', gridTemplateColumns: '300px 1fr', gap: 20, alignItems: 'start' }}>
        <div className="panel no-print">
          <h3>选择要打标签的位置</h3>
          <div className="tiny muted" style={{ marginBottom: 10 }}>
            建议贴在柜门内侧或收纳盒侧面，扫码直接跳到该位置清单
          </div>

          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <button className="btn sm" onClick={() => setPicked(targets.map((t) => t.id))}>全选</button>
            <button className="btn sm ghost" onClick={() => setPicked([])}>清空</button>
            <span className="tiny muted" style={{ alignSelf: 'center', marginLeft: 'auto' }}>
              共 {targets.length} 个
            </span>
          </div>

          <div style={{ maxHeight: 460, overflowY: 'auto' }}>
            {targets.length === 0 && (
              <div className="tiny muted" style={{ padding: '10px 0' }}>
                还没有可以贴标签的位置，先去建房间和柜子
              </div>
            )}
            {targets.map((t) => (
              <label
                key={t.id}
                style={{
                  display: 'flex', alignItems: 'center', gap: 9, padding: '7px 0',
                  borderBottom: '1px solid var(--surface-3)', cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={picked.includes(t.id)}
                  onChange={() => toggle(t.id)}
                  style={{ width: 16, height: 16, accentColor: 'var(--brand)' }}
                />
                <span style={{ flex: 1, fontSize: 13 }}>{t.name}</span>
                <span className="tiny muted">{countOf(t.id)}</span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <div className="tiny muted no-print" style={{ marginBottom: 8 }}>
            A4 预览 · 每页 9 张 · 虚线为裁切线
          </div>
          <div className="print-sheet">
            <div className="label-grid">
              {picked.map((id) => {
                const t = locations.find((l) => l.id === id)
                if (!t) return null
                return (
                  <div className="label" key={id}>
                    <div className="qr">
                      <img src={qrUrl(t.qr, 400)} alt="" width={92} height={92} />
                    </div>
                    <div className="ln">{t.name}</div>
                    <div className="lp">{pathText(t.id)}</div>
                  </div>
                )
              })}
              {picked.length === 0 && (
                <div style={{ gridColumn: 'span 3', padding: 40, textAlign: 'center', color: '#999' }}>
                  左边选几个位置
                </div>
              )}
            </div>
          </div>
          <div className="tiny muted no-print" style={{ marginTop: 10, lineHeight: 1.7 }}>
            二维码内容是这个位置的短链接，用手机系统相机或微信扫一扫即可打开。
            网页内不调用摄像头，所以纯 HTTP 内网环境下也能用。
          </div>
        </div>
      </div>

      <style>{`
        @media print {
          .topbar, .nav, .sidebar, .no-print { display: none !important; }
          body { background: #fff; }
          .app { box-shadow: none; max-width: none; display: block; }
          .main { margin: 0 !important; }
          .print-sheet { box-shadow: none; padding: 0; }
          div[style*="grid-template-columns: 300px"] { display: block !important; }
        }
      `}</style>
    </>
  )
}
