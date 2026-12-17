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

function ResultsTable({ r, k }: { r: ReadyResults; k: string }) {
  return (
    <div className="table-wrap">
      <table>
        <caption>Trained on {name(k)}</caption>
        <thead>
          <tr>
            <th scope="col">Test</th>
            <th scope="col" className="num">
              Right overall
            </th>
            <th scope="col" className="num">
              Attacks caught
            </th>
            <th scope="col" className="num">
              Normal flows flagged
            </th>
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
      <section className="section">
        <h1>The 99% intrusion detector, tested on a network it has never seen</h1>
        <Pending />
      </section>
    )
  }
  const r = results
  const keys = datasetKeys(r)
  const first = keys[0]!
  const h = headline(r, first)
  const names = Object.fromEntries(keys.map((k) => [k, name(k)]))

  return (
    <>
      <section className="section">
        <p className="eyebrow">Machine learning for network security</p>
        <h1>The 99% intrusion detector, tested on a network it has never seen</h1>
        <p className="lead">
          Tutorials train a random forest on a public attack dataset and report about 99% accuracy. This project
          repeats that, then asks the question a security team would ask: does it still catch attacks somewhere else?
        </p>
        {h ? (
          <>
            <dl className="compare">
              <div>
                <dt>Attacks caught in the lab ({name(h.train)})</dt>
                <dd>
                  {pct(h.labCaught)}
                  <small>right {pct(h.labAccuracy)} of the time overall</small>
                </dd>
              </div>
              <div className="after">
                <dt>Attacks caught on a new network ({name(h.test)})</dt>
                <dd>
                  {pct(h.newCaught)}
                  <small>{pct(h.newFalseAlarms)} of normal flows flagged by mistake</small>
                </dd>
              </div>
            </dl>
            {keys.map((k) => {
              const each = headline(r, k)
              return each ? <p key={k}>{verdict(each, names)}</p> : null
            })}
          </>
        ) : null}
        <p className="actions">
          <Link className="button" href="/try">
            Try the model on real flows
          </Link>
          <Link className="button secondary" href="/method">
            How it was tested
          </Link>
        </p>
      </section>

      <section className="section" aria-labelledby="every-test">
        <div className="section-head">
          <h2 id="every-test">Every test, side by side</h2>
          <p>
            Each row changes one thing. Highlighted rows test the model on the other dataset, which it never saw during
            training. The two &ldquo;no model&rdquo; rows show why accuracy alone says little.
          </p>
        </div>
        <div className="grid">
          {keys.map((k) => (
            <ResultsTable key={k} r={r} k={k} />
          ))}
        </div>
      </section>

      <section className="section" aria-labelledby="leaned-on">
        <div className="section-head">
          <h2 id="leaned-on">What the lab model leaned on</h2>
          <p>
            The ten features the tutorial-style model used most. IP addresses and port numbers describe the lab&rsquo;s
            machines, not the attacks, so a model that leans on them has partly memorised the lab.
          </p>
        </div>
        <div className="grid grid-2">
          {keys.map((k) => (
            <div className="card" key={k}>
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
      </section>

      <section className="section" aria-labelledby="slip">
        <div className="section-head">
          <h2 id="slip">Which attacks get through on a new network</h2>
          <p>Share of each attack type the random forest caught when it was moved to the other dataset.</p>
        </div>
        <div className="grid grid-2">
          {keys.map((k) => {
            const o = other(r, k)
            const e = experiment(r, `cross-rf-${k}-to-${o}`)
            const per = Object.entries(e?.metrics.perAttack ?? {})
            return (
              <div className="card" key={k}>
                <h3>
                  Trained on {name(k)}, tested on {name(o)}
                </h3>
                <Bars
                  title={`Attacks caught on ${name(o)}`}
                  max={1}
                  bars={per.map(([attack, v]) => ({ label: `${attack} (${v.flows.toLocaleString('en-KE')})`, value: v.caught, highlight: v.caught < 0.5 }))}
                />
              </div>
            )
          })}
        </div>
      </section>

      <section className="section" aria-labelledby="repeats">
        <div className="section-head">
          <h2 id="repeats">Repeated flows</h2>
          <p>
            Many flows in these datasets are exact repeats. With a random split, a copy of a test flow is often in the
            training data, so the model can pass by memory.
          </p>
        </div>
        <ul className="prose">
          {keys.map((k) => (
            <li key={k}>
              {name(k)}: {pct(r.datasets[k]!.duplicateShare)} of the {r.datasets[k]!.rowsSampled.toLocaleString('en-KE')}{' '}
              sampled flows repeat another flow exactly.
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
