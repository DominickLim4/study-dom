import { VALUE_LIMITS, type RunValue } from './value'

// Runs inside the sandbox: describes a JavaScript value as a RunValue within the limits. Only plain
// objects, arrays, strings, finite or special numbers, booleans and null are JSON; a BigInt is kept
// exactly; anything else is described.

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER)
const MAX_DIGITS = 4300

export function describeOther(value: unknown): string {
  let text: string
  if (value === undefined) text = 'undefined'
  else if (typeof value === 'function') text = `function ${value.name || '(anonymous)'}`
  else if (typeof value === 'symbol') text = value.toString()
  else if (value instanceof Map) text = `Map(${String(value.size)})`
  else if (value instanceof Set) text = `Set(${String(value.size)})`
  else if (Array.isArray(value)) text = `array with holes or undefined (${String(value.length)})`
  else if (typeof value === 'object' && value !== null) {
    const constructor = (
      Object.getPrototypeOf(value) as { constructor?: { name?: unknown } } | null
    )?.constructor
    const name = typeof constructor?.name === 'string' ? constructor.name : 'object'
    text = `${name} instance`
  } else text = typeof value
  return text.slice(0, VALUE_LIMITS.maxText)
}

function isPlainObject(value: object): boolean {
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

export interface EncodeLimits {
  maxNodes?: number
  maxChars?: number
  maxDepth?: number
}

export function encodeJs(input: unknown, limits: EncodeLimits = {}): RunValue {
  const maxNodes = limits.maxNodes ?? VALUE_LIMITS.maxNodes
  const maxChars = limits.maxChars ?? VALUE_LIMITS.maxChars
  const maxDepth = limits.maxDepth ?? VALUE_LIMITS.maxDepth
  let nodes = 0
  let chars = 0

  const visit = (value: unknown, depth: number): RunValue => {
    nodes += 1
    if (nodes > maxNodes || depth > maxDepth) return { type: 'truncated' }
    if (value === null) return { type: 'null' }
    switch (typeof value) {
      case 'boolean':
        return { type: 'bool', value }
      case 'number':
        return { type: 'number', value }
      case 'bigint': {
        if (value >= -MAX_SAFE && value <= MAX_SAFE) return { type: 'number', value: Number(value) }
        const digits = value.toString()
        // Python refuses to print ints longer than 4300 digits; the same bound applies here.
        return digits.length <= MAX_DIGITS
          ? { type: 'bigint', digits }
          : { type: 'other', text: `BigInt with ${String(digits.length)} digits` }
      }
      case 'string':
        chars += value.length
        return chars > maxChars ? { type: 'truncated' } : { type: 'string', value }
      case 'object': {
        if (Array.isArray(value)) {
          const items: RunValue[] = []
          for (let index = 0; index < value.length; index += 1) {
            if (!(index in value) || value[index] === undefined) {
              return { type: 'other', text: describeOther(value) }
            }
            const item = visit(value[index], depth + 1)
            items.push(item)
            if (item.type === 'truncated') break
          }
          return { type: 'array', items }
        }
        if (!isPlainObject(value)) return { type: 'other', text: describeOther(value) }
        const entries: [string, RunValue][] = []
        for (const key of Object.keys(value)) {
          chars += key.length
          if (chars > maxChars) {
            entries.push([key.slice(0, 100), { type: 'truncated' }])
            break
          }
          const item = (value as Record<string, unknown>)[key]
          // JSON.stringify leaves out undefined properties; here they make the value not JSON.
          const encoded: RunValue =
            item === undefined ? { type: 'other', text: 'undefined' } : visit(item, depth + 1)
          entries.push([key, encoded])
          if (encoded.type === 'truncated') break
        }
        return { type: 'object', entries }
      }
      default:
        return { type: 'other', text: describeOther(value) }
    }
  }
  return visit(input, 0)
}
