// Scores flows with a random forest exported from scikit-learn (see ml/run.py, export_forest).
// Each tree is four parallel arrays: f is the feature index (-1 marks a leaf), t is the threshold
// (or, at a leaf, the share of attack flows that reached it), and l and r are the children.

export interface Tree {
  f: number[]
  t: number[]
  l: number[]
  r: number[]
}

export interface Forest {
  features: string[]
  trees: Tree[]
  trainedOn: string
  datasetName: string
}

const F32_MAX = 3.4028234663852886e38

export function isForest(value: unknown): value is Forest {
  if (!value || typeof value !== 'object') return false
  const v = value as Partial<Forest>
  return (
    Array.isArray(v.features) &&
    Array.isArray(v.trees) &&
    v.trees.length > 0 &&
    v.trees.every(
      (t) =>
        Array.isArray(t.f) &&
        t.f.length > 0 &&
        t.f.length === t.t.length &&
        t.f.length === t.l.length &&
        t.f.length === t.r.length,
    )
  )
}

function scoreTree(tree: Tree, x: ArrayLike<number>): number {
  let node = 0
  // A tree with n nodes can never need more than n steps; the bound guards against a bad file.
  for (let steps = 0; steps <= tree.f.length; steps++) {
    const feature = tree.f[node]!
    if (feature === -1) return tree.t[node]!
    node = x[feature]! <= tree.t[node]! ? tree.l[node]! : tree.r[node]!
  }
  throw new Error('model file is malformed: a tree has a loop')
}

/** Probability that a flow is an attack, the same value scikit-learn's predict_proba gives. */
export function attackProbability(forest: Forest, row: ArrayLike<number>): number {
  if (row.length !== forest.features.length) {
    throw new Error(`expected ${forest.features.length} features, got ${row.length}`)
  }
  // scikit-learn compares float32 inputs with float64 thresholds, so round to float32 first.
  // Values that are not finite count as 0 and the rest are capped at the float32 range, as in ml/run.py.
  const x = Float64Array.from(row, (v) => Math.fround(Number.isFinite(v) ? Math.min(Math.max(v, -F32_MAX), F32_MAX) : 0))
  let sum = 0
  for (const tree of forest.trees) sum += scoreTree(tree, x)
  return sum / forest.trees.length
}

export function scoreRows(forest: Forest, rows: ArrayLike<number>[]): number[] {
  return rows.map((row) => attackProbability(forest, row))
}
