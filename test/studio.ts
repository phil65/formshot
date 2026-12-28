/** What the tests that draw have in common: software only, small pictures, and one browser for each file. */
import { afterAll, setDefaultTimeout } from 'bun:test'
import { EXAMPLES } from 'formfolk'
import { exampleHouse } from 'formhouse/example'
import { type Request, readRequest, type Shot, Studio, type StudioOptions } from '../src/index.js'

/** A browser without a card is slow, on a busy computer above all. It counts for one file only. */
export const patient = () => setDefaultTimeout(180_000)

export const SMALL = { software: true, width: 160, height: 120, timeout: 150 } as const
export const house = exampleHouse
export const anna = EXAMPLES.find(({ name }) => name === 'anna')!.text

/** For one file of tests: draws in a browser that is closed after it. */
export function studioOf(
  options?: StudioOptions,
): (request: Request, on?: Studio, signal?: AbortSignal) => Promise<Shot> {
  patient()
  const studio = new Studio(options)
  afterAll(() => studio.close())
  return (request, on = studio, signal) => on.shoot(readRequest({ ...SMALL, ...request }), signal)
}

/** Width and height, as the file says them. */
export function sizeOf(png: Uint8Array): [number, number] {
  const view = new DataView(png.buffer, png.byteOffset)
  if (view.getUint32(0) !== 0x89504e47) throw new Error('no PNG')
  return [view.getUint32(16), view.getUint32(20)]
}
