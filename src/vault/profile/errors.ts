// Values the profile refuses (name, bio, an image, the banner's focal point): nothing is written,
// and `code` says why, so the screen can say it in words.

export type ProfileInputCode = 'name' | 'bio' | 'type' | 'content' | 'too-large' | 'focus'

/** A value the profile refuses; nothing was written. */
export class ProfileInputError extends Error {
  constructor(
    readonly code: ProfileInputCode,
    message: string,
  ) {
    super(message)
    this.name = 'ProfileInputError'
  }
}

export function isProfileInputError(
  error: unknown,
  code?: ProfileInputCode,
): error is ProfileInputError {
  return error instanceof ProfileInputError && (code === undefined || error.code === code)
}
