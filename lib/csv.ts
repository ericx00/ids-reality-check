// A small CSV reader for NetFlow exports (nProbe and the UQ datasets use plain comma-separated text).

export function parseCsv(text: string, maxRows = Infinity): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += ch
      continue
    }
    if (ch === '"' && field === '') quoted = true
    else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      field = ''
      if (row.length > 1 || row[0] !== '') rows.push(row)
      row = []
      if (rows.length > maxRows) return rows
    } else field += ch
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

export interface FlowTable {
  rows: number[][]
  /** Up to two labels the file may carry, so the page can score the model when they exist. */
  label?: number[]
  attack?: string[]
  skipped: number
}

const norm = (s: string) => s.trim().replace(/^\uFEFF/, '').toUpperCase()

/** Pull the model's feature columns out of a parsed CSV. Throws with the missing column names. */
export function toFlowTable(cells: string[][], features: string[]): FlowTable {
  const [header, ...body] = cells
  if (!header) throw new Error('the file is empty')
  const index = new Map(header.map((h, i) => [norm(h), i]))
  const missing = features.filter((f) => !index.has(norm(f)))
  if (missing.length) {
    throw new Error(
      `the file is missing ${missing.length} of the ${features.length} NetFlow v2 columns the model needs: ${missing.slice(0, 6).join(', ')}${missing.length > 6 ? ', …' : ''}`,
    )
  }
  const cols = features.map((f) => index.get(norm(f))!)
  const labelCol = index.get('LABEL')
  const attackCol = index.get('ATTACK')
  const rows: number[][] = []
  const label: number[] = []
  const attack: string[] = []
  let skipped = 0
  for (const line of body) {
    if (line.length < header.length) {
      skipped++
      continue
    }
    rows.push(cols.map((c) => {
      const n = Number(line[c])
      return Number.isFinite(n) ? n : 0
    }))
    if (labelCol !== undefined) label.push(Number(line[labelCol]) > 0 ? 1 : 0)
    if (attackCol !== undefined) attack.push(line[attackCol]!.trim())
  }
  return {
    rows,
    skipped,
    ...(labelCol !== undefined ? { label } : {}),
    ...(attackCol !== undefined ? { attack } : {}),
  }
}
