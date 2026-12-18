import Link from 'next/link'
import { Bars } from './bars'
import {
  datasetKeys,
  experiment,
  headline,
  identifierShare,
  IDENTIFIERS,
  isReady,
  other,
  pct,
  results,
  verdict,
  type ReadyResults,
} from '@/lib/results'
import { SHORT_NAMES } from '@/lib/site'
import { Pending } from './pending'
import { InstrumentPanel } from './instrument-panel'

const name = (k: string) => SHORT_NAMES[k] ?? k

function rowsFor(r: ReadyResults, k: string) {
  const o = other(r, k)
  return [
    { id: `lab-all-${k}`, label: 'Random 70/30 split, all 43 features (the usual tutorial)', kind: 'lab' },
    { id: `lab-behaviour-${k}`, label: 'Same, without IP addresses and ports', kind: 'lab' },
    { id: `lab-clean-${k}`, label: 'Same, with repeated flows removed first', kind: 'lab' },
    { id: `baseline-attack-${k}`, label: 'No model: call every flow an attack', kind: 'baseline' },
    { id: `baseline-benign-${k}`, label: 'No model: call every flow normal', kind: 'baseline' },
    { id: `cross-rf-${k}-to-${o}`, label: `Trained here, tested on ${name(o)}`, kind: 'cross' },
    { id: `cross-hgb-${k}-to-${o}`, label: `Same, with gradient boosting instead of a random forest`, kind: 'cross' },
    { id: `cross-all-${k}-to-${o}`, label: `Same random forest, with IP addresses and ports put back`, kind: 'cross' },
  ]
}

function EvidenceTable({ r, k }: { r: ReadyResults; k: string }) {
  return (
    <div className="table-wrap">
      <table>
        <caption>Trained on {name(k)}</caption>
        <thead>
          <tr>
            <th scope="col">Test</th>
            <th scope="col" className="num">Right overall</th>
            <th scope="col" className="num">Attacks caught</th>
            <th scope="col" className="num">Normal flows flagged</th>
          </tr>
        </thead>
        <tbody>
          {rowsFor(r, k).map((row) => {
            const e = experiment(r, row.id)
            if (!e) return null
            return (
              <tr key={row.id} className={row.kind === 'cross' ? 'row-cross' : row.kind === 'baseline' ? 'row-baseline' : undefined}>
                <th scope="row">{row.label}</th>
                <td className="num">{pct(e.metrics.accuracy)}</td>
                <td className="num">{pct(e.metrics.recall)}</td>
                <td className="num">{pct(e.metrics.falsePositiveRate)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export default function Home() {
  if (!isReady(results) || results.synthetic) {
    return (
      <div className="ip-container">
        <div className="ip-boot">
          <div className="ip-scanline" aria-hidden="true" />
          <h1>IDS Reality Check</h1>
          <p className="ip-boot-status">SYSTEM INITIALIZING // LOADING ANALYSIS DATA</p>
          <Pending />
        </div>
      </div>
    )
  }

  const r = results
  const keys = datasetKeys(r)
  const first = keys[0]!
  const h = headline(r, first)
  const names = Object.fromEntries(keys.map((k) => [k, name(k)]))

  const ipShare = identifierShare(r, first)
  const o = other(r, first)
  const crossExp = experiment(r, `cross-rf-${first}-to-${o}`)
  const perAttack = Object.entries(crossExp?.metrics.perAttack ?? {})
  const attacksCaught = perAttack.filter(([, v]) => v.caught >= 0.5).length
  const dupShare = r.datasets[first]?.duplicateShare ?? 0

  const panels = [
    {
      id: 'summary',
      label: 'Executive Summary',
      icon: '◎',
      metric: h ? `${pct(h.labCaught)} → ${pct(h.newCaught)}` : '—',
      detail: 'Lab vs field detection rate',
      status: 'red' as const,
      content: (
        <div className="panel-content">
          <h2>Subject: IDS Cross-Network Validation</h2>
          <p className="lead">
            Tutorials train a random forest on a public attack dataset and report about 99% accuracy. This project
            repeats that, then asks the question a security team would ask: does it still catch attacks somewhere else?
          </p>
          {h && (
            <div className="evidence-cards">
              <div className="evidence-card evidence-card--lab">
                <div className="evidence-label">Lab Environment ({name(h.train)})</div>
                <div className="evidence-value">{pct(h.labCaught)}</div>
                <div className="evidence-detail">attacks caught</div>
                <div className="evidence-subtext">Accuracy: {pct(h.labAccuracy)}</div>
              </div>
              <div className="evidence-card evidence-card--field">
                <div className="evidence-label">Field Test ({name(h.test)})</div>
                <div className="evidence-value">{pct(h.newCaught)}</div>
                <div className="evidence-detail">attacks caught</div>
                <div className="evidence-subtext">{pct(h.newFalseAlarms)} false alarm rate</div>
              </div>
            </div>
          )}
          {keys.map((k) => {
            const each = headline(r, k)
            return each ? <p key={k} className="verdict-line">{verdict(each, names)}</p> : null
          })}
          <div className="panel-actions">
            <Link className="button" href="/try">Test the model on live flows</Link>
            <Link className="button secondary" href="/method">Review methodology</Link>
          </div>
        </div>
      ),
    },
    {
      id: 'evidence',
      label: 'Test Results',
      icon: '▦',
      metric: `${keys.length * 8}`,
      detail: 'Experiments conducted',
      status: 'amber' as const,
      content: (
        <div className="panel-content">
          <h2>Every test, side by side</h2>
          <p>
            Each row changes one thing. Highlighted rows test the model on the other dataset, which it never saw during
            training. The two &ldquo;no model&rdquo; rows show why accuracy alone says little.
          </p>
          <div className="evidence-grid">
            {keys.map((k) => (
              <EvidenceTable key={k} r={r} k={k} />
            ))}
          </div>
        </div>
      ),
    },
    {
      id: 'features',
      label: 'Feature Analysis',
      icon: '◈',
      metric: pct(ipShare),
      detail: 'Weight from IP addresses & ports',
      status: ipShare > 0.4 ? ('red' as const) : ('amber' as const),
      content: (
        <div className="panel-content">
          <h2>What the lab model leaned on</h2>
          <p>
            The ten features the tutorial-style model used most. IP addresses and port numbers describe the lab&rsquo;s
            machines, not the attacks, so a model that leans on them has partly memorised the lab.
          </p>
          <div className="evidence-grid evidence-grid--2">
            {keys.map((k) => (
              <div className="exhibit" key={k}>
                <h3>{name(k)}</h3>
                <p className="small muted">
                  IP addresses and ports carry {pct(identifierShare(r, k))} of the weight among these ten.
                </p>
                <Bars
                  title={`Top features for ${name(k)}`}
                  bars={(r.importances[k] ?? []).map((i) => ({
                    label: i.feature,
                    value: i.importance,
                    highlight: IDENTIFIERS.includes(i.feature),
                    ...(IDENTIFIERS.includes(i.feature) ? { note: i.feature.includes('PORT') ? 'port' : 'IP address' } : {}),
                  }))}
                />
              </div>
            ))}
          </div>
        </div>
      ),
    },
    {
      id: 'attacks',
      label: 'Attack Breakdown',
      icon: '⬡',
      metric: `${attacksCaught}/${perAttack.length}`,
      detail: 'Attack types caught on new network',
      status: attacksCaught < perAttack.length * 0.5 ? ('red' as const) : ('amber' as const),
      content: (
        <div className="panel-content">
          <h2>Which attacks get through on a new network</h2>
          <p>Share of each attack type the random forest caught when it was moved to the other dataset.</p>
          <div className="evidence-grid evidence-grid--2">
            {keys.map((k) => {
              const o2 = other(r, k)
              const e = experiment(r, `cross-rf-${k}-to-${o2}`)
              const per = Object.entries(e?.metrics.perAttack ?? {})
              return (
                <div className="exhibit" key={k}>
                  <h3>Trained on {name(k)}, tested on {name(o2)}</h3>
                  <Bars
                    title={`Attacks caught on ${name(o2)}`}
                    max={1}
                    bars={per.map(([attack, v]) => ({
                      label: `${attack} (${v.flows.toLocaleString('en-KE')})`,
                      value: v.caught,
                      highlight: v.caught < 0.5,
                    }))}
                  />
                </div>
              )
            })}
          </div>
        </div>
      ),
    },
    {
      id: 'quality',
      label: 'Data Quality',
      icon: '◇',
      metric: pct(dupShare),
      detail: 'Duplicate flows in dataset',
      status: dupShare > 0.3 ? ('red' as const) : dupShare > 0.1 ? ('amber' as const) : ('green' as const),
      content: (
        <div className="panel-content">
          <h2>Repeated flows</h2>
          <p>
            Many flows in these datasets are exact repeats. With a random split, a copy of a test flow is often in the
            training data, so the model can pass by memory.
          </p>
          <ul className="prose">
            {keys.map((k) => (
              <li key={k}>
                {name(k)}: {pct(r.datasets[k]!.duplicateShare)} of the {r.datasets[k]!.rowsSampled.toLocaleString('en-KE')}{' '}
                sampled flows repeat another flow exactly.
              </li>
            ))}
          </ul>
        </div>
      ),
    },
  ]

  return (
    <div className="ip-container">
      <header className="ip-header">
        <div className="ip-class-bar">
          <span className="ip-class-stamp">CLASSIFIED</span>
          <span className="ip-class-rule" aria-hidden="true" />
          <span className="ip-class-text">IDS CROSS-NETWORK VALIDATION REPORT</span>
        </div>
        <h1>Reality Check</h1>
        <p className="ip-subtitle">
          The 99&thinsp;% intrusion detector, tested on a network it has never seen
        </p>
      </header>
      <InstrumentPanel panels={panels} />
    </div>
  )
}
