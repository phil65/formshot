/** Where an SVG is shown: a frame in which no program runs, so that it can be photographed. */
import type { Frame, Host } from '../src/contract.js'

const SVG = 'http://www.w3.org/2000/svg'
/** `EMPTY` in `src/page-files.ts`. */
const EMPTY = `/-/${'-up-/'.repeat(8)}`

/** Of a file or a text. What is broken is not drawn: a browser would show half of it. */
export function svgOf(name: string, text: string): SVGSVGElement {
  // XML allows nothing before its declaration.
  const parsed = new DOMParser().parseFromString(text.trimStart(), 'image/svg+xml')
  const broken = parsed.querySelector('parsererror')
  if (broken) {
    const [, line, column, what] = /error on line (\d+) at column (\d+): ([^\n]*)/.exec(broken.textContent ?? '') ?? []
    const where = line ? `line ${line}, column ${column}: ${what!.trim()}` : 'it is no XML'
    throw new Error(`${name} is broken, ${where}. An SVG is XML: every tag is closed, & is &amp;, < is &lt;.`)
  }
  const root = parsed.documentElement
  if (root.localName !== 'svg')
    throw new Error(`${name} is no SVG: it begins with <${root.localName}> and not with <svg>.`)
  if (root.namespaceURI !== SVG)
    throw new Error(`${name} lacks its namespace, without which nothing is drawn: write <svg xmlns="${SVG}" …>.`)
  return root as unknown as SVGSVGElement
}

export interface Shown {
  svg: SVGSVGElement
  /** Its own, in pixels. */
  size: { width: number; height: number }
  /** The pictures and fonts in it are loaded; the names of the pictures that can't be. */
  ready: Promise<string[]>
}

export class Stage {
  #last?: ImageBitmap

  private constructor(
    private readonly host: Host,
    private readonly frame: HTMLIFrameElement,
  ) {}

  static async open(host: Host): Promise<Stage> {
    const frame = document.createElement('iframe')
    // This page may touch what is in it, and nothing in it runs: no script, no onload, no link.
    frame.sandbox.add('allow-same-origin')
    frame.src = EMPTY
    frame.style.cssText = 'position:fixed;left:0;top:0;border:0'
    const loaded = new Promise((done) => (frame.onload = done))
    document.body.append(frame)
    await loaded
    return new Stage(host, frame)
  }

  /** Instead of what was there. */
  show(root: SVGSVGElement): Shown {
    const doc = this.frame.contentDocument!
    const svg = doc.importNode(root, true)
    // One that waits until somebody scrolls to it would never come.
    for (const picture of svg.querySelectorAll('[loading]')) picture.removeAttribute('loading')
    const pictures = [...svg.querySelectorAll('image, img')].map(async (picture) => {
      const name = ['href', 'xlink:href', 'src', 'srcset'].map((one) => picture.getAttribute(one)).find(Boolean)
      if (!name) return []
      const how = await new Promise<string>((done) => {
        for (const end of ['load', 'error']) picture.addEventListener(end, () => done(end), { once: true })
      })
      return how === 'load' ? [] : [name]
    })
    doc.documentElement.replaceWith(svg)
    const size = sizeOf(svg)
    if (!svg.hasAttribute('viewBox')) svg.setAttribute('viewBox', `0 0 ${size.width} ${size.height}`)
    // It fills the picture, whatever size that has.
    for (const [name, value] of [
      ...['width', 'height'].map((side) => [side, '100%'] as const),
      ...['max-width', 'max-height'].map((side) => [side, 'none'] as const),
      ...['min-width', 'min-height', 'margin'].map((side) => [side, '0'] as const),
    ])
      svg.style.setProperty(name, value, 'important')
    const ready = Promise.all([...pictures, doc.fonts.ready.then(() => [])])
    return { svg, size, ready: ready.then((lost) => lost.flat()) }
  }

  async photograph({
    width,
    height,
    background,
  }: Pick<Frame, 'width' | 'height' | 'background'>): Promise<ImageBitmap> {
    Object.assign(this.frame.style, { width: `${width}px`, height: `${height}px`, background })
    const picture = await this.host.photograph({ width, height })
    // Those of a long clip are more than a browser clears away in time.
    this.#last?.close()
    return (this.#last = picture)
  }
}

/** By width and height, else by the viewBox; without all of them what browsers take. */
function sizeOf(svg: SVGSVGElement): Shown['size'] {
  const [width, height] = (['width', 'height'] as const).map((side) => {
    const { unitType, value } = svg[side].baseVal
    return svg.hasAttribute(side) && unitType !== SVGLength.SVG_LENGTHTYPE_PERCENTAGE ? value : undefined
  })
  const box = svg.hasAttribute('viewBox') ? svg.viewBox.baseVal : { width: width ?? 300, height: height ?? 150 }
  const ratio = box.width / box.height
  return {
    width: width ?? (height === undefined ? box.width : height * ratio),
    height: height ?? (width === undefined ? box.height : width / ratio),
  }
}
