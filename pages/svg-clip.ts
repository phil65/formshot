/**
 * The page that formmotion makes of a clip. Its own script draws, so it runs shut in: in a frame that can't reach this page
 * and loads nothing. What comes out of it is the text of one SVG for a second, which is then shown like any other.
 */
import { svgOf } from './svg-stage.js'

export interface ClipPage {
  text: string
  /** Without it no script of the page runs. */
  nonce: string
  size: { width: number; height: number }
  seconds: number
  fps: number
}

const isHtml = (text: string) => /^\s*(<!--[\s\S]*?-->\s*)*(<!doctype\s+html|<html)/i.test(text)
const positive = (value: unknown): value is number => typeof value === 'number' && value > 0 && value < 1e6

/** Undefined: it is no page at all. One that formmotion didn't make is refused. */
export function clipPage(name: string, text: string): ClipPage | undefined {
  if (!isHtml(text) && !/\.html?$/i.test(name)) return undefined
  // Only read: nothing in it runs or loads.
  const page = new DOMParser().parseFromString(text, 'text/html')
  const written = page.querySelector('meta[name="formmotion-clip"]')?.getAttribute('content')
  if (written == null)
    throw new Error(
      `${name} is a page of HTML, and only the one that formmotion makes of a clip (\`formmotion x.clip.js\`) is drawn. For a page of your own give its code (.ts, .js), which draws and then sets window.ready = true.`,
    )
  const nonce = page.querySelector<HTMLElement>('script[nonce]')?.getAttribute('nonce') ?? ''
  try {
    const { size, seconds, fps } = JSON.parse(written)
    const [width, height] = size
    if ([width, height, seconds, fps].every(positive) && /^[\w+/=-]+$/.test(nonce))
      return { text, nonce, size: { width, height }, seconds, fps }
  } catch {
    // Said below.
  }
  throw new Error(
    `${name} has facts of a clip that can't be read: write it again with formmotion (\`formmotion x.clip.js\`).`,
  )
}

type Answer = { svg: string; paper: string } | { wrong: string }

/** In the frame, before anything of the page. */
function bridge(): void {
  addEventListener('message', ({ data, ports: [port] }) => {
    // The page may send messages of its own.
    if (!port) return
    try {
      const { __draw } = globalThis as unknown as { __draw?: (at: number) => void }
      if (!__draw) throw new Error('it has no __draw(seconds)')
      __draw(data)
      const svg = document.querySelector('svg')
      if (!svg) throw new Error('there is no <svg> in its frame')
      const papers = [document.body, document.documentElement].map((one) => getComputedStyle(one).backgroundColor)
      const paper = papers.find((colour) => colour !== 'rgba(0, 0, 0, 0)') ?? 'white'
      port.postMessage({ svg: new XMLSerializer().serializeToString(svg), paper })
    } catch (error) {
      port.postMessage({ wrong: error instanceof Error ? error.message : String(error) })
    }
  })
}

export async function openClip(name: string, { text, nonce }: ClipPage) {
  const policy = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; font-src data:`
  // Before all that the page has: a later policy can only forbid more.
  const start = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><script nonce="${nonce}">(${bridge})()</script>`
  const frame = document.createElement('iframe')
  frame.sandbox.add('allow-scripts')
  // `#manual`: it stands still until it is asked for a second.
  frame.src = `${URL.createObjectURL(new Blob([start, text], { type: 'text/html' }))}#manual`
  frame.style.cssText = 'position:fixed;border:0;visibility:hidden'
  const loaded = new Promise((done) => (frame.onload = done))
  document.body.append(frame)
  await loaded
  return {
    async at(second: number): Promise<{ svg: SVGSVGElement; paper: string }> {
      const { port1, port2 } = new MessageChannel()
      const answer = new Promise<Answer>((done) => (port1.onmessage = ({ data }) => done(data)))
      frame.contentWindow!.postMessage(second, '*', [port2])
      const drawn = await answer
      port1.close()
      if ('wrong' in drawn) throw new Error(`${name} did not draw second ${second}: ${drawn.wrong}.`)
      return { svg: svgOf(`Second ${second} of ${name}`, String(drawn.svg)), paper: drawn.paper }
    },
  }
}
