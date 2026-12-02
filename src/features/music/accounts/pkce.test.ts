import { describe, expect, it } from 'vitest'
import {
  STATE_PATTERN,
  VERIFIER_PATTERN,
  base64Url,
  challengeS256,
  randomState,
  randomVerifier,
} from './pkce'

describe('PKCE S256', () => {
  it('matches the example of RFC 7636, appendix B', async () => {
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
    expect(await challengeS256(crypto, verifier)).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    )
  })

  it('encodes the appendix B octets of the verifier as base64url without padding', () => {
    const octets = [
      116, 24, 223, 180, 151, 153, 224, 37, 79, 250, 96, 125, 216, 173, 187, 186, 22, 212, 37, 77,
      105, 214, 191, 240, 91, 88, 5, 88, 83, 132, 141, 121,
    ]
    expect(base64Url(new Uint8Array(octets))).toBe('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')
  })

  it('makes 64-character verifiers and 43-character states, different each time', () => {
    const verifiers = new Set(Array.from({ length: 20 }, () => randomVerifier(crypto)))
    const states = new Set(Array.from({ length: 20 }, () => randomState(crypto)))
    expect(verifiers.size).toBe(20)
    expect(states.size).toBe(20)
    for (const verifier of verifiers) {
      expect(verifier).toHaveLength(64)
      expect(verifier).toMatch(VERIFIER_PATTERN)
    }
    for (const state of states) expect(state).toMatch(STATE_PATTERN)
  })

  it('refuses a verifier outside RFC 7636', async () => {
    await expect(challengeS256(crypto, 'short')).rejects.toThrow(TypeError)
    await expect(challengeS256(crypto, 'a'.repeat(129))).rejects.toThrow(TypeError)
    await expect(challengeS256(crypto, `${'a'.repeat(42)} `)).rejects.toThrow(TypeError)
  })
})
