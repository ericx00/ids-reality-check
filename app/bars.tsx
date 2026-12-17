import { pct } from '@/lib/results'

export interface Bar {
  label: string
  value: number
  note?: string
  highlight?: boolean
}

/** Labelled horizontal bars. Each bar is a small SVG, so the page needs no inline styles under its CSP. */
export function Bars({ bars, title, max }: { bars: Bar[]; title: string; max?: number }) {
  const top = max ?? Math.max(...bars.map((b) => b.value), 1e-9)
  return (
    <ul className="bars" aria-label={title}>
      {bars.map((b) => (
        <li key={b.label} className={b.highlight ? 'hot' : undefined}>
          <span className="bar-label">
            <span className="mono">{b.label}</span>
            {b.note ? <span className="badge warn">{b.note}</span> : null}
          </span>
          <svg className="bar-track" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <rect x="0" y="0" width="100" height="6" className="bar-bg" />
            <rect x="0" y="0" width={Math.max(0.5, (100 * b.value) / top)} height="6" className="bar-fill" />
          </svg>
          <span className="num bar-value">{pct(b.value)}</span>
        </li>
      ))}
    </ul>
  )
}
