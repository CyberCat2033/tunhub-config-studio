import { expect, it } from 'vitest'
import { lineDiff } from '../diff'

it('aligns repeated lines and numbers both sides', () => {
  expect(lineDiff('a\r\nb\r\na', 'a\nc\na')).toEqual([
    { kind: 'equal', text: 'a', oldLine: 1, newLine: 1 },
    { kind: 'remove', text: 'b', oldLine: 2 },
    { kind: 'add', text: 'c', newLine: 2 },
    { kind: 'equal', text: 'a', oldLine: 3, newLine: 3 },
  ])
})

it('retains the final newline', () => {
  expect(lineDiff('a', 'a\n').at(-1)).toEqual({ kind: 'add', text: '', newLine: 2 })
})
