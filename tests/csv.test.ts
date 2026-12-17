import { describe, expect, it } from 'vitest'
import { parseCsv, toFlowTable } from '@/lib/csv'

describe('parseCsv', () => {
  it('reads quoted fields, escaped quotes and CRLF line ends', () => {
    expect(parseCsv('a,b\r\n"x,1","say ""hi"""\r\n')).toEqual([
      ['a', 'b'],
      ['x,1', 'say "hi"'],
    ])
  })

  it('skips blank lines and keeps a last line with no newline', () => {
    expect(parseCsv('a,b\n\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })

  it('stops after the row limit', () => {
    expect(parseCsv('h\n1\n2\n3\n4\n', 2)).toHaveLength(3)
  })
})

describe('toFlowTable', () => {
  const features = ['IN_BYTES', 'OUT_BYTES']

  it('picks the model columns in the model order, whatever the file order and case', () => {
    const t = toFlowTable(parseCsv('\uFEFFout_bytes,Other,IN_BYTES,Label,Attack\n5,x,7,1,DDoS\n6,y,bad,0,Benign\n'), features)
    expect(t.rows).toEqual([
      [7, 5],
      [0, 6],
    ])
    expect(t.label).toEqual([1, 0])
    expect(t.attack).toEqual(['DDoS', 'Benign'])
  })

  it('names the missing columns', () => {
    expect(() => toFlowTable(parseCsv('IN_BYTES\n1\n'), features)).toThrow(/missing 1 of the 2 .*OUT_BYTES/)
  })

  it('counts short lines instead of guessing', () => {
    const t = toFlowTable(parseCsv('IN_BYTES,OUT_BYTES\n1,2\n3\n'), features)
    expect(t.rows).toEqual([[1, 2]])
    expect(t.skipped).toBe(1)
    expect(t.label).toBeUndefined()
  })
})
