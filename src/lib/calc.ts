export type CalcResult =
  | { ok: true; value: number }
  | { ok: false; error: string }

/** Small recursive-descent calculator for `= 245 * 18` style input. */
export function evaluateExpression(raw: string): CalcResult {
  const src = raw
    .replace(/^=/, '')
    .replace(/[×x]/g, '*')
    .replace(/÷/g, '/')
    .replace(/,/g, '')
    .replace(/\s+/g, '')

  if (!src) return { ok: false, error: 'Type an expression, e.g. = 245 * 18' }
  if (!/^[0-9+\-*/%^().]+$/.test(src)) {
    return { ok: false, error: 'Only numbers and + - * / % ^ ( ) are supported' }
  }

  let pos = 0
  const peek = () => src[pos]

  const parseExpr = (): number => {
    let value = parseTerm()
    while (peek() === '+' || peek() === '-') {
      const op = src[pos++]
      const rhs = parseTerm()
      value = op === '+' ? value + rhs : value - rhs
    }
    return value
  }

  const parseTerm = (): number => {
    let value = parsePower()
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = src[pos++]
      const rhs = parsePower()
      if ((op === '/' || op === '%') && rhs === 0) throw new Error('Cannot divide by zero')
      value = op === '*' ? value * rhs : op === '/' ? value / rhs : value % rhs
    }
    return value
  }

  const parsePower = (): number => {
    const base = parseUnary()
    if (peek() === '^') {
      pos++
      return Math.pow(base, parsePower())
    }
    return base
  }

  const parseUnary = (): number => {
    if (peek() === '-') {
      pos++
      return -parseUnary()
    }
    if (peek() === '+') {
      pos++
      return parseUnary()
    }
    return parsePrimary()
  }

  const parsePrimary = (): number => {
    if (peek() === '(') {
      pos++
      const value = parseExpr()
      if (peek() !== ')') throw new Error('Missing closing bracket')
      pos++
      return value
    }
    const match = /^\d+(\.\d+)?|^\.\d+/.exec(src.slice(pos))
    if (!match) throw new Error('Invalid expression')
    pos += match[0].length
    return Number(match[0])
  }

  try {
    const value = parseExpr()
    if (pos !== src.length) throw new Error('Invalid expression')
    if (!Number.isFinite(value)) throw new Error('Result is not a finite number')
    return { ok: true, value }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Invalid expression' }
  }
}

export function formatNumber(value: number): string {
  if (Number.isInteger(value) && Math.abs(value) < 1e15) return value.toLocaleString('en-US')
  const rounded = Number(value.toPrecision(12))
  return rounded.toLocaleString('en-US', { maximumFractionDigits: 10 })
}
