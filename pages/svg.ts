/** SVG, still or moving by itself (SMIL, CSS), and the page that formmotion makes of a clip, whose frames are SVG. */
import type { Build, Built, Frame, Host, Look, Taken } from '../src/contract.js'
import { clipPage, openClip } from './svg-clip.js'
import { Stage, svgOf } from './svg-stage.js'
import { motionOf } from './svg-time.js'

export interface Source {
  /** Its file; none when the text itself was given. */
  name?: string
  text: string
}

const isSource = (input: unknown): input is Source => typeof (input as Source | null)?.text === 'string'

export const build: Build = async (input, host) => {
  if (!isSource(input))
    throw new Error('An SVG is a file (x.svg) or its text, <svg xmlns="http://www.w3.org/2000/svg" …>.')
  const { name = 'the text', text } = input
  const page = clipPage(name, text)
  return page ? ofClip(name, page, host) : ofDrawing(name, text, host)
}

async function ofDrawing(name: string, text: string, host: Host): Promise<Built> {
  const root = svgOf(name, text)
  const stage = await Stage.open(host)
  const { svg, size, ready } = stage.show(root)
  if (!(size.width > 0 && size.height > 0))
    throw new Error(`${name} has no size: write viewBox="0 0 800 600", or a width and a height above 0.`)
  const motion = motionOf(svg)
  const lost = (await ready).map(
    (one) => `The picture "${cut(one)}" is not in it: there is no such file here, or it is broken.`,
  )
  const says = [`${pixels(size)}, ${motion?.says ?? 'nothing in it moves'}`, ...contentOf(svg)]
  return {
    ...{ size, says, warnings: [...programsIn(root), ...lost] },
    ...(motion && { moves: true }),
    ...(motion?.seconds !== undefined && { lasts: () => ({ seconds: motion.seconds!, goesOn: true as const }) }),
    look(look, frame) {
      const at = secondOf(look)
      motion?.seek(at)
      return taken(stage, frame, 'white', motion && !('at' in look))
    },
  }
}

async function ofClip(name: string, page: ReturnType<typeof clipPage> & object, host: Host): Promise<Built> {
  const { size, seconds, fps } = page
  const clip = await openClip(name, page)
  const stage = await Stage.open(host)
  return {
    ...{ size, moves: true, lasts: () => ({ seconds, fps }) },
    says: [`a clip made by formmotion: ${pixels(size)}, ${short(seconds)} s, ${fps} frames a second`],
    async look(look, frame) {
      const at = secondOf(look)
      const { svg, paper } = await clip.at(at)
      await stage.show(svg).ready
      const missing =
        at > seconds ? [`second ${short(at)}: it is over at ${short(seconds)} s, and this is its end.`] : []
      return { ...(await taken(stage, frame, paper, !('at' in look))), missing }
    },
  }
}

async function taken(stage: Stage, frame: Frame, paper: string, begins = false): Promise<Taken> {
  const picture = await stage.photograph({ ...frame, background: frame.background ?? paper })
  return { picture, says: begins ? ['this is second 0, and at 1.5 there is another picture'] : [] }
}

function secondOf({ at = 0, ...others }: Look): number {
  const [strange] = Object.keys(others)
  if (strange)
    throw new Error(
      `An SVG has no ${strange === 'view' ? `view "${String(others.view)}"` : strange}: it is drawn as it is, and what moves at a second (--at 1.5, rows: [{at: 1.5}]).`,
    )
  if (typeof at === 'number' && at >= 0 && at <= 86_400) return at
  throw new Error(`at is a second from 0 on, not ${JSON.stringify(at)}.`)
}

const short = (seconds: number) => String(Math.round(seconds * 1000) / 1000)
const pixels = ({ width, height }: { width: number; height: number }) => `${short(width)} x ${short(height)}`

const MOST_TEXTS = 12
const cut = (text: string) => (text.length > 60 ? `${text.slice(0, 60)}…` : text)
const wordsOf = (element: Element | null | undefined) => element?.textContent?.replaceAll(/\s+/g, ' ').trim() ?? ''

/** Its title and its words, as far as they are written as such. */
function contentOf(svg: SVGSVGElement): string[] {
  const title = wordsOf(svg.querySelector(':scope > title')) || svg.getAttribute('aria-label')?.trim()
  const texts = [...new Set([...svg.querySelectorAll('text')].map(wordsOf))].filter(Boolean)
  const more = texts.length > MOST_TEXTS ? ` and ${texts.length - MOST_TEXTS} more` : ''
  return [
    ...(title ? [`title: ${cut(title)}`] : []),
    ...(texts.length ? [`texts: ${texts.slice(0, MOST_TEXTS).map(cut).join(' | ')}${more}`] : []),
  ]
}

function programsIn(root: Element): string[] {
  const all = [root, ...root.querySelectorAll('*')]
  const some = all.some(
    ({ localName, attributes }) => localName === 'script' || [...attributes].some(({ name }) => /^on/i.test(name)),
  )
  return some
    ? ['It has a program (script or on…), and none runs here: what that would draw or move is not in the picture.']
    : []
}
