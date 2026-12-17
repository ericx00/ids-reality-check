import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { attackProbability, isForest, scoreRows, type Forest } from '@/lib/forest'

const root = join(import.meta.dirname, '..')

// x0 <= 1.5 ? (x1 <= 10 ? 0 : 1) : 0.8
const tiny: Forest = {
  features: ['A', 'B'],
  trainedOn: 'test',
  datasetName: 'test',
  trees: [
    { f: [0, 1, -1, -1, -1], t: [1.5, 10, 0, 1, 0.8], l: [1, 2, -1, -1, -1], r: [4, 3, -1, -1, -1] },
    { f: [-1], t: [0.25], l: [-1], r: [-1] },
  ],
}

describe('forest', () => {
  it('walks each tree and averages the leaves', () => {
    expect(attackProbability(tiny, [1, 5])).toBeCloseTo((0 + 0.25) / 2)
    expect(attackProbability(tiny, [1, 11])).toBeCloseTo((1 + 0.25) / 2)
    expect(attackProbability(tiny, [2, 0])).toBeCloseTo((0.8 + 0.25) / 2)
  })

  it('sends a value equal to the threshold left, as scikit-learn does', () => {
    expect(attackProbability(tiny, [1.5, 10])).toBeCloseTo(0.125)
  })

  it('rounds inputs to float32 before comparing', () => {
    // 1.50000001 is 1.5 in float32, so it goes left; in float64 it would go right.
    expect(attackProbability(tiny, [1.50000001, 0])).toBeCloseTo(0.125)
  })

  it('treats missing or infinite values as zero', () => {
    expect(attackProbability(tiny, [Number.NaN, Number.POSITIVE_INFINITY])).toBeCloseTo(0.125)
  })

  it('rejects rows of the wrong length and malformed files', () => {
    expect(() => attackProbability(tiny, [1])).toThrow(/expected 2 features/)
    expect(isForest({ features: [], trees: [{ f: [0], t: [], l: [], r: [] }] })).toBe(false)
    expect(isForest(tiny)).toBe(true)
    const loop: Forest = { ...tiny, trees: [{ f: [0], t: [1], l: [0], r: [0] }] }
    expect(() => attackProbability(loop, [0, 0])).toThrow(/loop/)
  })
})

const fixture = join(root, 'tests/fixtures/parity.json')

// The training workflow writes this fixture with the models. Before the first run there is none.
const parity = (existsSync(fixture) ? JSON.parse(readFileSync(fixture, 'utf8')) : { features: [], cases: [] }) as {
  features: string[]
  cases: { model: string; sample: string; proba: number[] }[]
}

describe.runIf(parity.cases.length > 0)('matches scikit-learn exactly', () => {
  for (const c of parity.cases) {
    it(`model ${c.model} on flows from ${c.sample}`, () => {
      const model = JSON.parse(readFileSync(join(root, 'public/models', `${c.model}.json`), 'utf8')) as unknown
      const sample = JSON.parse(readFileSync(join(root, 'public/samples', `${c.sample}.json`), 'utf8')) as {
        features: string[]
        rows: number[][]
      }
      expect(isForest(model)).toBe(true)
      const forest = model as Forest
      expect(forest.features).toEqual(parity.features)
      expect(sample.features).toEqual(parity.features)
      const ours = scoreRows(forest, sample.rows)
      expect(ours).toHaveLength(c.proba.length)
      // Leaf values are stored to six decimals, so allow a millionth.
      ours.forEach((p, i) => expect(Math.abs(p - c.proba[i]!)).toBeLessThan(2e-6))
      // And the verdicts agree on every flow.
      ours.forEach((p, i) => expect(p >= 0.5).toBe(c.proba[i]! >= 0.5))
    })
  }
})
