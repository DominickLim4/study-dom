// PKCE (RFC 7636) with the S256 method, and the random strings of a login: the code verifier and
// the `state`. Both come from WebCrypto; nothing here keeps them.

/** What this module needs of WebCrypto, so tests can hand in their own. */
export type CryptoLike = Pick<Crypto, 'getRandomValues'> & { subtle: Pick<SubtleCrypto, 'digest'> }

/** Unpadded base64url (RFC 4648 §5): the alphabet of verifiers, challenges and states. */
export function base64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** 48 random bytes: 64 characters, inside RFC 7636's 43 to 128. */
const VERIFIER_BYTES = 48
/** 32 random bytes: 43 characters. */
const STATE_BYTES = 32

export const VERIFIER_PATTERN = /^[A-Za-z0-9\-._~]{43,128}$/
export const STATE_PATTERN = /^[A-Za-z0-9_-]{43}$/

export function randomVerifier(crypto: CryptoLike): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(VERIFIER_BYTES)))
}

export function randomState(crypto: CryptoLike): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(STATE_BYTES)))
}

/** BASE64URL(SHA256(ASCII(verifier))), RFC 7636 §4.2. */
export async function challengeS256(crypto: CryptoLike, verifier: string): Promise<string> {
  if (!VERIFIER_PATTERN.test(verifier)) throw new TypeError('invalid code verifier')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64Url(new Uint8Array(digest))
}
