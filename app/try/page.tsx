import type { Metadata } from 'next'
import { datasetKeys, isReady, pct, results } from '@/lib/results'
import { SHORT_NAMES } from '@/lib/site'
import { Pending } from '../pending'
import { Playground, type ModelOption } from './playground'

export const metadata: Metadata = { title: 'Try the model' }

export default function TryPage() {
  const r = isReady(results) && !results.synthetic ? results : null
  const ready = r !== null
  const options: ModelOption[] = r
    ? datasetKeys(r).map((k) => {
        const m = r.browserModels[k]!
        return {
          key: k,
          name: SHORT_NAMES[k] ?? k,
          file: m.file,
          note: `${m.trees} trees. Caught ${pct(m.lab.recall)} of attacks on held-out ${SHORT_NAMES[k] ?? k} flows.`,
        }
      })
    : []
  return (
    <section className="section">
      <h1>Try the model</h1>
      <p className="lead">
        Score real flows in your browser with a small version of the model. Pick what it was trained on and which flows
        to give it. Mixing the two shows the drop for yourself.
      </p>
      {ready ? <Playground options={options} /> : <Pending />}
    </section>
  )
}
