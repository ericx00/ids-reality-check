'use client'

import { useState, type ReactNode } from 'react'

type Tab = { id: string; label: string; content: ReactNode }

export function DossierTabs({ tabs }: { tabs: Tab[] }) {
  const [active, setActive] = useState(tabs[0]?.id ?? '')

  return (
    <div className="dossier-body">
      <nav className="dossier-tab-bar" aria-label="Report sections">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`dossier-tab${active === tab.id ? ' dossier-tab--active' : ''}`}
            onClick={() => setActive(tab.id)}
            aria-pressed={active === tab.id}
          >
            {tab.label}
          </button>
        ))}
      </nav>
      <div className="dossier-content">
        {tabs.find((t) => t.id === active)?.content}
      </div>
    </div>
  )
}
