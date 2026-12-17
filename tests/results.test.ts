import { describe, expect, it } from 'vitest'
import { headline, isReady, pct, results, verdict, type ReadyResults } from '@/lib/results'

describe('results file', () => {
  it('is never built from the synthetic test data', () => {
    if (isReady(results)) expect(results.synthetic).toBe(false)
    else expect(results.status).toBe('pending')
  })
})

describe('pct', () => {
  it('keeps two decimals near 0% and 100%, one elsewhere', () => {
    expect(pct(0.99512)).toBe('99.51%')
    expect(pct(0.5)).toBe('50%')
    expect(pct(0.995)).toBe('99.5%')
    expect(pct(0.1234)).toBe('12.3%')
    expect(pct(0.0042)).toBe('0.42%')
    expect(pct(1)).toBe('100%')
    expect(pct(0)).toBe('0%')
  })
})

function fake(labRecall: number, crossRecall: number): ReadyResults {
  const m = (recall: number) => ({
    accuracy: 0.99,
    precision: 0.9,
    recall,
    f1: 0.9,
    falsePositiveRate: 0.02,
    rocAuc: 0.9,
    confusion: { tn: 1, fp: 1, fn: 1, tp: 1 },
  })
  return {
    status: 'ready',
    generatedAt: '',
    synthetic: false,
    versions: {},
    seed: 7,
    datasets: { a: {} as never, b: {} as never },
    experiments: [
      { id: 'lab-all-a', group: 'lab', train: 'a', test: 'a', features: 'all', dedupe: false, model: 'rf', metrics: m(labRecall) },
      { id: 'cross-rf-a-to-b', group: 'cross', train: 'a', test: 'b', features: 'behaviour', dedupe: true, model: 'rf', metrics: m(crossRecall) },
    ],
    importances: {},
    browserModels: {},
  }
}

describe('verdict', () => {
  const names = { a: 'Lab A', b: 'Lab B' }

  it('says "only" when detection falls a long way', () => {
    const h = headline(fake(0.99, 0.2), 'a')!
    expect(h.test).toBe('b')
    expect(verdict(h, names)).toMatch(/On Lab B, a network it had never seen, it caught only 20%\./)
  })

  it('gives the size of a moderate drop', () => {
    expect(verdict(headline(fake(0.99, 0.85), 'a')!, names)).toMatch(/a drop of 14 points/)
  })

  it('says so when the model holds up', () => {
    expect(verdict(headline(fake(0.99, 0.98), 'a')!, names)).toMatch(/still caught 98%/)
  })
})
