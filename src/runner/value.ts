import type { JsonValue, Returned } from './types'

// What a solution returned, described by the sandbox as data. The comparison with the expected value
// happens on the page, never next to the solution's code.

export type RunValue =
  | { type: 'null' }
  | { type: 'bool'; value: boolean }
  /** Any double, including -0, NaN and the infinities (messages keep them; JSON would not). */
  | { type: 'number'; value: number }
  /** An integer outside ±2^53 (a Python int or a JavaScript BigInt), exactly, in decimal digits. */
  | { type: 'bigint'; digits: string }
  | { type: 'string'; value: string }
  /** A JavaScript array, a Python list or tuple. */
  | { type: 'array'; items: RunValue[] }
  /** A plain object or a Python dict, keys converted as Python's json.dumps does. */
  | { type: 'object'; entries: [string, RunValue][] }
  /** Not JSON (undefined, a function, a set, a class instance…): only described. */
  | { type: 'other'; text: string }
  /** The value went past the size limits below this point. */
  | { type: 'truncated' }

/** Limits on a described value; the sandbox applies them and the page checks them again. */
export const VALUE_LIMITS = {
  maxNodes: 100_000,
  /** Characters of strings and keys, in total. */
  maxChars: 1_000_000,
  maxDepth: 64,
  /** Length of an 'other' description. */
  maxText: 200,
} as const

/**
 * Deep JSON equality, with these decisions:
 * - object keys in any order; arrays in order;
 * - numbers compare with ===: -0 equals 0, NaN equals nothing, floats are compared exactly
 *   (0.1 + 0.2 is not 0.3);
 * - a big integer equals an expected number only if that number is the same integer (an expected
 *   value beyond 2^53 is already rounded when tests.json is read, so it rarely matches);
 * - a boolean is not a number (Python's True is not 1);
 * - 'other' and 'truncated' never match.
 * Iterative: the depth of either value cannot overflow the stack.
 */
export function matchesExpected(expected: JsonValue, actual: RunValue): boolean {
  const stack: [JsonValue, RunValue][] = [[expected, actual]]
  for (let pair = stack.pop(); pair !== undefined; pair = stack.pop()) {
    const [want, got] = pair
    if (want === null) {
      if (got.type !== 'null') return false
    } else if (typeof want === 'boolean') {
      if (got.type !== 'bool' || got.value !== want) return false
    } else if (typeof want === 'number') {
      if (got.type === 'number') {
        if (got.value !== want) return false
      } else if (got.type === 'bigint') {
        if (!Number.isInteger(want) || BigInt(want) !== BigInt(got.digits)) return false
      } else {
        return false
      }
    } else if (typeof want === 'string') {
      if (got.type !== 'string' || got.value !== want) return false
    } else if (Array.isArray(want)) {
      if (got.type !== 'array' || got.items.length !== want.length) return false
      for (const [index, item] of got.items.entries()) {
        const wanted = want[index]
        if (wanted === undefined) return false
        stack.push([wanted, item])
      }
    } else {
      if (got.type !== 'object') return false
      const keys = Object.keys(want)
      if (got.entries.length !== keys.length) return false
      const byKey = new Map(got.entries)
      if (byKey.size !== got.entries.length) return false
      for (const key of keys) {
        const value = byKey.get(key)
        if (value === undefined) return false
        stack.push([want[key] as JsonValue, value])
      }
    }
  }
  return true
}

const NOT_JSON = Symbol('not JSON')

/** The value as JSON, or null when any part of it is not JSON. */
function toJson(value: RunValue, depth = 0): JsonValue | typeof NOT_JSON {
  if (depth > VALUE_LIMITS.maxDepth) return NOT_JSON
  switch (value.type) {
    case 'null':
      return null
    case 'bool':
    case 'string':
      return value.value
    case 'number':
      // -0 is shown as 0, like JSON.stringify does; it equals 0 anyway.
      return Number.isFinite(value.value) ? value.value + 0 : NOT_JSON
    case 'array': {
      const items: JsonValue[] = []
      for (const item of value.items) {
        const json = toJson(item, depth + 1)
        if (json === NOT_JSON) return NOT_JSON
        items.push(json)
      }
      return items
    }
    case 'object': {
      const object: Record<string, JsonValue> = {}
      for (const [key, item] of value.entries) {
        const json = toJson(item, depth + 1)
        if (json === NOT_JSON || Object.hasOwn(object, key)) return NOT_JSON
        object[key] = json
      }
      return object
    }
    case 'bigint':
    case 'other':
    case 'truncated':
      return NOT_JSON
  }
}

/** JSON-like text for any value: NaN, Infinity, big integers and descriptions included. */
export function formatValue(value: RunValue, maxLength = 10_000): string {
  const parts: string[] = []
  let length = 0
  const write = (text: string) => {
    parts.push(text)
    length += text.length
  }
  const visit = (node: RunValue, depth: number): void => {
    if (length > maxLength) return
    switch (node.type) {
      case 'null':
        write('null')
        return
      case 'bool':
        write(String(node.value))
        return
      case 'number':
        write(Object.is(node.value, -0) ? '-0' : String(node.value))
        return
      case 'bigint':
        write(node.digits)
        return
      case 'string':
        write(JSON.stringify(node.value))
        return
      case 'other':
        write(`<${node.text}>`)
        return
      case 'truncated':
        write('…')
        return
      case 'array':
        if (depth >= VALUE_LIMITS.maxDepth) {
          write('[…]')
          return
        }
        write('[')
        node.items.forEach((item, index) => {
          if (index > 0) write(', ')
          visit(item, depth + 1)
        })
        write(']')
        return
      case 'object':
        if (depth >= VALUE_LIMITS.maxDepth) {
          write('{…}')
          return
        }
        write('{')
        node.entries.forEach(([key, item], index) => {
          if (index > 0) write(', ')
          write(`${JSON.stringify(key)}: `)
          visit(item, depth + 1)
        })
        write('}')
        return
    }
  }
  visit(value, 0)
  const text = parts.join('')
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text
}

export function toReturned(value: RunValue): Returned {
  const json = toJson(value)
  return json === NOT_JSON
    ? { kind: 'description', text: formatValue(value) }
    : { kind: 'json', value: json }
}

/**
 * Checks a value received from the sandbox for its shape, within twice the limits the sandbox
 * applies (the bound is about resources, not exact counting). Iterative, so a value built to be
 * deep cannot overflow the stack.
 */
export function isRunValue(input: unknown): input is RunValue {
  let nodes = 0
  let chars = 0
  const stack: [unknown, number][] = [[input, 0]]
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    const [node, depth] = item
    nodes += 1
    if (nodes > 2 * VALUE_LIMITS.maxNodes || depth > VALUE_LIMITS.maxDepth + 2) return false
    if (typeof node !== 'object' || node === null || Array.isArray(node)) return false
    const record = node as Record<string, unknown>
    const keys = Object.keys(record)
    const value = record['value']
    switch (record['type']) {
      case 'null':
      case 'truncated':
        if (keys.length !== 1) return false
        break
      case 'bool':
        if (keys.length !== 2 || typeof value !== 'boolean') return false
        break
      case 'number':
        if (keys.length !== 2 || typeof value !== 'number') return false
        break
      case 'bigint': {
        const digits = record['digits']
        if (keys.length !== 2 || typeof digits !== 'string' || !/^-?\d{1,5000}$/u.test(digits)) {
          return false
        }
        chars += digits.length
        break
      }
      case 'string':
        if (keys.length !== 2 || typeof value !== 'string') return false
        chars += value.length
        break
      case 'other': {
        const text = record['text']
        if (keys.length !== 2 || typeof text !== 'string' || text.length > VALUE_LIMITS.maxText) {
          return false
        }
        break
      }
      case 'array': {
        const items = record['items']
        if (keys.length !== 2 || !Array.isArray(items)) return false
        for (const child of items as unknown[]) stack.push([child, depth + 1])
        break
      }
      case 'object': {
        const entries = record['entries']
        if (keys.length !== 2 || !Array.isArray(entries)) return false
        for (const entry of entries as unknown[]) {
          if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string') {
            return false
          }
          chars += entry[0].length
          stack.push([entry[1], depth + 1])
        }
        break
      }
      default:
        return false
    }
    if (chars > 2 * VALUE_LIMITS.maxChars) return false
  }
  return true
}
