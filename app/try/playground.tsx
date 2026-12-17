'use client'

import { useId, useRef, useState } from 'react'
import { parseCsv, toFlowTable } from '@/lib/csv'
import { isForest, scoreRows, type Forest } from '@/lib/forest'

export interface ModelOption {
  key: string
  name: string
  file: string
  note: string
}

interface Sample {
  dataset: string
  datasetName: string
  features: string[]
  rows: number[][]
  label: number[]
  attack: string[]
}

interface Scored {
  source: string
  features: string[]
  rows: number[][]
  scores: number[]
  label?: number[]
  attack?: string[]
  skipped?: number
}

const MAX_FILE_BYTES = 25 * 1024 * 1024
const MAX_ROWS = 100_000
const SHOWN_COLUMNS = ['PROTOCOL', 'L7_PROTO', 'IN_BYTES', 'OUT_BYTES', 'FLOW_DURATION_MILLISECONDS']

const percent = (v: number) => `${(v * 100).toFixed(1).replace(/\.0$/, '')}%`

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`could not load ${url} (HTTP ${res.status})`)
  return res.json()
}

function Summary({ s }: { s: Scored }) {
  const flagged = s.scores.filter((p) => p >= 0.5).length
  if (!s.label) {
    return (
      <dl className="stats">
        <div>
          <dt>Flows scored</dt>
          <dd>{s.rows.length.toLocaleString('en-KE')}</dd>
        </div>
        <div>
          <dt>Flagged as attacks</dt>
          <dd>{flagged.toLocaleString('en-KE')}</dd>
        </div>
      </dl>
    )
  }
  const y = s.label
  let tp = 0, fp = 0, tn = 0, fn = 0
  s.scores.forEach((p, i) => {
    const pred = p >= 0.5
    if (y[i] === 1) pred ? tp++ : fn++
    else pred ? fp++ : tn++
  })
  return (
    <dl className="stats">
      <div>
        <dt>Flows scored</dt>
        <dd>{s.rows.length.toLocaleString('en-KE')}</dd>
      </div>
      <div>
        <dt>Attacks caught</dt>
        <dd>{tp + fn ? percent(tp / (tp + fn)) : 'none in file'}</dd>
      </div>
      <div>
        <dt>Normal flows flagged</dt>
        <dd>{fp + tn ? percent(fp / (fp + tn)) : 'none in file'}</dd>
      </div>
      <div>
        <dt>Right overall</dt>
        <dd>{percent((tp + tn) / s.rows.length)}</dd>
      </div>
    </dl>
  )
}

function FlowTable({ s, missedOnly }: { s: Scored; missedOnly: boolean }) {
  const cols = SHOWN_COLUMNS.map((c) => s.features.indexOf(c)).filter((i) => i >= 0)
  let order = s.scores.map((_, i) => i)
  if (missedOnly && s.label) order = order.filter((i) => s.label![i] === 1 && s.scores[i]! < 0.5)
  else if (!s.label) order.sort((a, b) => s.scores[b]! - s.scores[a]!)
  const shown = order.slice(0, 40)
  if (!shown.length) return <p className="muted">No flows to show.</p>
  return (
    <div className="table-wrap">
      <table>
        <caption>
          {missedOnly ? 'Attacks the model missed' : s.label ? 'First flows in the sample' : 'Most suspicious flows'} (up
          to 40 of {order.length.toLocaleString('en-KE')})
        </caption>
        <thead>
          <tr>
            {s.attack ? <th scope="col">Truth</th> : null}
            <th scope="col">Model says</th>
            <th scope="col" className="num">
              Attack score
            </th>
            {cols.map((c) => (
              <th key={c} scope="col" className="num mono">
                {s.features[c]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((i) => {
            const p = s.scores[i]!
            return (
              <tr key={i}>
                {s.attack ? <td>{s.attack[i]}</td> : null}
                <td className={p >= 0.5 ? 'verdict-attack' : 'verdict-normal'}>{p >= 0.5 ? 'Attack' : 'Normal'}</td>
                <td className="num">{p.toFixed(2)}</td>
                {cols.map((c) => (
                  <td key={c} className="num">
                    {s.rows[i]![c]!.toLocaleString('en-KE')}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function Playground({ options }: { options: ModelOption[] }) {
  const ids = { model: useId(), sample: useId(), file: useId(), missed: useId() }
  const [modelKey, setModelKey] = useState(options[0]?.key ?? '')
  const [sampleKey, setSampleKey] = useState(options[1]?.key ?? options[0]?.key ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [scored, setScored] = useState<Scored | null>(null)
  const [missedOnly, setMissedOnly] = useState(false)
  const cache = useRef(new Map<string, unknown>())

  const load = async (url: string) => {
    if (!cache.current.has(url)) cache.current.set(url, await getJson(url))
    return cache.current.get(url)
  }

  const loadModel = async (): Promise<Forest> => {
    const option = options.find((o) => o.key === modelKey)
    if (!option) throw new Error('pick a model first')
    const model = await load(option.file)
    if (!isForest(model)) throw new Error('the model file did not load correctly')
    return model
  }

  const run = async (work: () => Promise<Scored>) => {
    setBusy(true)
    setError(null)
    try {
      setScored(await work())
      setMissedOnly(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'something went wrong')
    } finally {
      setBusy(false)
    }
  }

  const scoreSample = () =>
    run(async () => {
      const model = await loadModel()
      const sample = (await load(`/samples/${sampleKey}.json`)) as Sample
      if (sample.features.join() !== model.features.join()) throw new Error('the sample and model use different features')
      const from = options.find((o) => o.key === sampleKey)?.name ?? sampleKey
      return {
        source: `${sample.rows.length} held-out flows from ${from}`,
        features: sample.features,
        rows: sample.rows,
        scores: scoreRows(model, sample.rows),
        label: sample.label,
        attack: sample.attack,
      }
    })

  const scoreFile = (file: File) =>
    run(async () => {
      if (file.size > MAX_FILE_BYTES) throw new Error('that file is over 25 MB; try a smaller export')
      const model = await loadModel()
      const cells = parseCsv(await file.text(), MAX_ROWS)
      const table = toFlowTable(cells, model.features)
      if (!table.rows.length) throw new Error('no flows found in the file')
      const rows = table.rows.slice(0, MAX_ROWS)
      return {
        source: `${rows.length.toLocaleString('en-KE')} flows from ${file.name}`,
        features: model.features,
        rows,
        scores: scoreRows(model, rows),
        ...(table.label ? { label: table.label.slice(0, MAX_ROWS) } : {}),
        ...(table.attack ? { attack: table.attack.slice(0, MAX_ROWS) } : {}),
        skipped: table.skipped,
      }
    })

  const selected = options.find((o) => o.key === modelKey)

  return (
    <>
      <div className="card">
        <div className="controls">
          <div className="field">
            <label htmlFor={ids.model}>Model trained on</label>
            <select id={ids.model} value={modelKey} onChange={(e) => setModelKey(e.target.value)}>
              {options.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={ids.sample}>Flows to score</label>
            <select id={ids.sample} value={sampleKey} onChange={(e) => setSampleKey(e.target.value)}>
              {options.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.name} (held-out sample)
                </option>
              ))}
            </select>
          </div>
          <button className="button" type="button" onClick={scoreSample} aria-busy={busy} disabled={busy}>
            {busy ? 'Scoring…' : 'Score the flows'}
          </button>
        </div>
        {selected ? <p className="hint">{selected.note}</p> : null}
      </div>

      <div className="card after-stack">
        <h2 className="card-title">Score your own NetFlow export</h2>
        <p className="hint">
          A CSV with the NetFlow v2 column names, such as an nProbe export or a file from the UQ datasets. The file is
          read and scored in your browser and is never uploaded. Up to 25 MB and 100,000 flows. If it has Label and
          Attack columns, the page also checks the model&rsquo;s answers.
        </p>
        <div className="field">
          <label htmlFor={ids.file}>CSV file</label>
          <input
            id={ids.file}
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void scoreFile(f)
              e.target.value = ''
            }}
          />
        </div>
      </div>

      <div aria-live="polite" className="after-stack">
        {error ? (
          <div className="notice error" role="alert">
            <p>
              <strong>Could not score that.</strong> {error[0]!.toUpperCase() + error.slice(1)}.
            </p>
          </div>
        ) : null}
        {scored ? (
          <div className="card">
            <h2 className="card-title">Results</h2>
            <p className="muted small">
              {selected?.name} model on {scored.source}
              {scored.skipped ? `, ${scored.skipped} short lines skipped` : ''}.
            </p>
            <Summary s={scored} />
            {scored.label ? (
              <div className="check">
                <input id={ids.missed} type="checkbox" checked={missedOnly} onChange={(e) => setMissedOnly(e.target.checked)} />
                <label htmlFor={ids.missed}>Show only attacks the model missed</label>
              </div>
            ) : null}
            <FlowTable s={scored} missedOnly={missedOnly} />
          </div>
        ) : null}
      </div>
    </>
  )
}
