/** A picture as a model takes it: clients refuse large ones, and models make them smaller anyway. */
import { ShotError } from './shot-error.js'

/** Pixels of the long side. */
export const LONGEST = 1568
/** Bytes up to which a PNG stays one: people before a plain background, not houses in their grass. */
const SMALL = 500_000
/** Base64 makes a third more of it, and 5 MB is what the strictest client takes. */
const MOST = 3_500_000

export interface Sent {
  bytes: Uint8Array
  mimeType: 'image/png' | 'image/jpeg'
  width: number
  height: number
}

export function longestIn(value: unknown): number {
  if (value === undefined) return LONGEST
  if (typeof value === 'number' && value >= 64 && value <= 8192) return Math.round(value)
  throw new ShotError(`longest is the long side in pixels, a number from 64 to 8192, not ${JSON.stringify(value)}.`)
}

export async function forModel(
  png: Uint8Array,
  size: { width: number; height: number },
  longest: number,
): Promise<Sent> {
  const scale = Math.min(1, longest / Math.max(size.width, size.height))
  if (scale === 1 && png.length <= SMALL) return { bytes: png, mimeType: 'image/png', ...size }
  const [width, height] = [size.width, size.height].map((one) => Math.max(1, Math.round(one * scale))) as [
    number,
    number,
  ]
  const smaller = () => (scale === 1 ? new Bun.Image(png) : new Bun.Image(png).resize(width, height))
  // Not tried where it is hopeless: packing a large PNG takes longer than all the rest.
  if (png.length * scale ** 2 <= 3 * SMALL) {
    const bytes = await smaller().png().bytes()
    if (bytes.length <= SMALL) return { bytes, mimeType: 'image/png', width, height }
  }
  return { bytes: await smaller().jpeg({ quality: 85, maxBytes: MOST }).bytes(), mimeType: 'image/jpeg', width, height }
}
