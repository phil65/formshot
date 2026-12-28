/** Something the caller can put right: the message says what is wrong and what to write instead. */
export class ShotError extends Error {
  override name = 'ShotError'
}

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))
