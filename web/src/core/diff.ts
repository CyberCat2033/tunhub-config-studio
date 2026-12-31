export interface DiffLine {
  kind: 'equal' | 'add' | 'remove'
  text: string
  oldLine?: number
  newLine?: number
}

// One direction byte per cell, two score rows. The default profile is ~300 lines.
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before.split(/\r?\n/)
  const b = after.split(/\r?\n/)
  const steps = new Uint8Array(a.length * b.length)
  let row = new Uint32Array(b.length + 1)
  let next = row.slice()
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const same = a[i] === b[j]
      row[j] = same ? next[j + 1] + 1 : Math.max(next[j], row[j + 1])
      steps[i * b.length + j] = same ? 0 : next[j] >= row[j + 1] ? 1 : 2
    }
    const swap = next
    next = row
    row = swap
  }
  const lines: DiffLine[] = []
  let i = 0, j = 0
  while (i < a.length || j < b.length) {
    const step = i === a.length ? 2 : j === b.length ? 1 : steps[i * b.length + j]
    if (step === 1) lines.push({ kind: 'remove', text: a[i], oldLine: ++i })
    else if (step === 2) lines.push({ kind: 'add', text: b[j], newLine: ++j })
    else lines.push({ kind: 'equal', text: a[i], oldLine: ++i, newLine: ++j })
  }
  return lines
}
