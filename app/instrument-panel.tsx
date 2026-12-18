'use client'

import { useState, type ReactNode } from 'react'

type Panel = {
  id: string
  label: string
  icon: string
  metric: string
  detail: string
  status: 'green' | 'amber' | 'red'
  content: ReactNode
}

export function InstrumentPanel({ panels }: { panels: Panel[] }) {
  const [active, setActive] = useState<string | null>(null)
  const current = panels.find((p) => p.id === active)

  return (
    <div className="ip-body">
      {!current ? (
        <>
          <div className="ip-grid">
            {panels.map((p, i) => (
              <button
                key={p.id}
                className={`ip-cell ip-cell--${p.status}`}
                onClick={() => setActive(p.id)}
                style={{ animationDelay: `${i * 100}ms` }}
              >
                <span className="ip-cell-icon" aria-hidden="true">
                  {p.icon}
                </span>
                <span className="ip-cell-metric">{p.metric}</span>
                <span className="ip-cell-detail">{p.detail}</span>
                <span className="ip-cell-label">{p.label}</span>
                <span className={`ip-led ip-led--${p.status}`} aria-hidden="true" />
              </button>
            ))}
          </div>
          <p className="ip-hint">Select any instrument to view the full analysis</p>
        </>
      ) : (
        <div className="ip-detail">
          <div className="ip-detail-bar">
            <button className="ip-back" onClick={() => setActive(null)} type="button">
              ← Dashboard
            </button>
            <span className="ip-detail-title">
              {current.icon} {current.label}
            </span>
            <span className={`ip-badge ip-badge--${current.status}`}>
              {current.status === 'green' ? 'NOMINAL' : current.status === 'amber' ? 'CAUTION' : 'ALERT'}
            </span>
          </div>
          <div className="ip-detail-content">{current.content}</div>
        </div>
      )}
    </div>
  )
}
