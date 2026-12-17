import raw from '@/data/results.json'

export interface Metrics {
  accuracy: number
  precision: number
  recall: number
  f1: number
  falsePositiveRate: number
  rocAuc: number | null
  confusion: { tn: number; fp: number; fn: number; tp: number }
  perAttack?: Record<string, { flows: number; caught: number }>
}

export interface Experiment {
  id: string
  group: 'lab' | 'cross' | 'baseline'
  train: string | null
  test: string
  features: 'all' | 'behaviour' | null
  dedupe: boolean
  model: string
  metrics: Metrics
}

export interface DatasetInfo {
  key: string
  name: string
  network: string
  sourceUrl: string
  sourceLabel: string
  version: string
  file: string
  rowsInFile: number
  rowsSampled: number
  attackShare: number
  duplicateShare: number
  /** Values that were infinite, missing or beyond the float32 range, and so set to 0 or capped. */
  valuesCleaned?: number
  flowsAfterDedupe: number
  attackTypes: Record<string, number>
}

export interface BrowserModel {
  file: string
  trees: number
  nodes: number
  lab: Metrics
  cross: Record<string, Metrics>
}

export interface ReadyResults {
  status: 'ready'
  generatedAt: string
  synthetic: boolean
  versions: Record<string, string>
  seed: number
  datasets: Record<string, DatasetInfo>
  experiments: Experiment[]
  importances: Record<string, { feature: string; importance: number }[]>
  browserModels: Record<string, BrowserModel>
}

export type Results = ReadyResults | { status: 'pending' }

export const results = raw as unknown as Results

export function isReady(r: Results): r is ReadyResults {
  return r.status === 'ready'
}

export function experiment(r: ReadyResults, id: string): Experiment | undefined {
  return r.experiments.find((e) => e.id === id)
}

export function datasetKeys(r: ReadyResults): string[] {
  return Object.keys(r.datasets).sort()
}

export function other(r: ReadyResults, key: string): string {
  return datasetKeys(r).find((k) => k !== key) ?? key
}

/** 0.99512 -> "99.5%". Keeps one decimal, and two when the value is within a point of 0 or 100. */
export function pct(value: number): string {
  const p = value * 100
  const digits = p > 99 && p < 100 ? 2 : p > 0 && p < 1 ? 2 : 1
  return `${p.toFixed(digits).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')}%`
}

export const IDENTIFIERS = ['IPV4_SRC_ADDR', 'L4_SRC_PORT', 'IPV4_DST_ADDR', 'L4_DST_PORT']

export interface Headline {
  train: string
  test: string
  labAccuracy: number
  labCaught: number
  newCaught: number
  newFalseAlarms: number
  newAccuracy: number
  /** Attack detection lost on the new network, in percentage points (positive means worse). */
  drop: number
}

export function headline(r: ReadyResults, train: string): Headline | undefined {
  const test = other(r, train)
  const lab = experiment(r, `lab-all-${train}`)
  const cross = experiment(r, `cross-rf-${train}-to-${test}`)
  if (!lab || !cross) return undefined
  return {
    train,
    test,
    labAccuracy: lab.metrics.accuracy,
    labCaught: lab.metrics.recall,
    newCaught: cross.metrics.recall,
    newFalseAlarms: cross.metrics.falsePositiveRate,
    newAccuracy: cross.metrics.accuracy,
    drop: (lab.metrics.recall - cross.metrics.recall) * 100,
  }
}

/** One plain sentence on what happened when the model met a new network. */
export function verdict(h: Headline, names: Record<string, string>): string {
  const from = names[h.train] ?? h.train
  const to = names[h.test] ?? h.test
  const lab = `Tested the usual way on ${from}, the model was right ${pct(h.labAccuracy)} of the time and caught ${pct(h.labCaught)} of attacks.`
  if (h.drop >= 20) {
    return `${lab} On ${to}, a network it had never seen, it caught only ${pct(h.newCaught)}.`
  }
  if (h.drop >= 5) {
    return `${lab} On ${to}, a network it had never seen, it caught ${pct(h.newCaught)}, a drop of ${Math.round(h.drop)} points.`
  }
  return `${lab} On ${to}, a network it had never seen, it still caught ${pct(h.newCaught)}, with ${pct(h.newFalseAlarms)} of normal traffic flagged by mistake.`
}

/** How much of the lab model's decision rested on who talked to whom rather than how. */
export function identifierShare(r: ReadyResults, key: string): number {
  return (r.importances[key] ?? [])
    .filter((i) => IDENTIFIERS.includes(i.feature))
    .reduce((sum, i) => sum + i.importance, 0)
}
