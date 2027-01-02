/** Where an SVG is shown: a frame in which no program runs, so that it can be photographed. */
import type { Frame, Host } from '../src/contract.js'

const SVG = 'http://www.w3.org/2000/svg'
/** `EMPTY` in `src/page-files.ts`. */
const EMPTY = `/-/${'~/'.repeat(64)}`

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
  /** What it names is loaded; what of it can't be. */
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
    const still = new (frame.contentWindow as unknown as typeof globalThis).CSSStyleSheet()
    // Before anything is in it, so that the clock never gets to move something.
    still.replaceSync('*,*::before,*::after{animation-play-state:paused!important;transition:none!important}')
    frame.contentDocument!.adoptedStyleSheets = [still]
    return new Stage(host, frame)
  }

  /** Instead of what was there. All of it stands still at second 0. */
  show(root: SVGSVGElement): Shown {
    const doc = this.frame.contentDocument!
    const svg = doc.importNode(root, true)
    // One that waits until somebody scrolls to it would never come.
    for (const picture of svg.querySelectorAll('[loading]')) picture.removeAttribute('loading')
    doc.documentElement.replaceWith(svg)
    svg.pauseAnimations()
    const size = sizeOf(svg)
    if (!svg.hasAttribute('viewBox')) svg.setAttribute('viewBox', `0 0 ${size.width} ${size.height}`)
    // It fills the picture, whatever size that has.
    for (const [name, value] of [
      ...['width', 'height'].map((side) => [side, '100%'] as const),
      ...['max-width', 'max-height'].map((side) => [side, 'none'] as const),
      ...['min-width', 'min-height', 'margin'].map((side) => [side, '0'] as const),
    ])
      svg.style.setProperty(name, value, 'important')
    return { svg, size, ready: loaded(svg) }
  }

  async photograph({
    width,
    height,
    background,
  }: Pick<Frame, 'width' | 'height' | 'background'>): Promise<ImageBitmap> {
    // Only a colour: a clip's page says what is behind it, and a picture there would be loaded by this page.
    Object.assign(this.frame.style, { width: `${width}px`, height: `${height}px`, backgroundColor: background })
    const picture = await this.host.photograph({ width, height })
    // Those of a long clip are more than a browser clears away in time.
    this.#last?.close()
    return (this.#last = picture)
  }
}

const HTML = 'http://www.w3.org/1999/xhtml'
const IMPORT = 3

/** Waits for the stylesheets, pictures and fonts of an SVG, and says which there are not. */
async function loaded(svg: SVGSVGElement): Promise<string[]> {
  const doc = svg.ownerDocument
  await Promise.all([...svg.querySelectorAll<HTMLLinkElement>('link[rel~=stylesheet][href]')].map(linked))
  const styles: string[] = []
  for (const sheet of doc.styleSheets) {
    const name = (sheet.ownerNode as Element).getAttribute('href') ?? ''
    styles.push(...(await lostIn(sheet, { name, base: doc.baseURI, above: [] })))
  }
  const pictures = [...svg.querySelectorAll('image, feImage, img')].map(async (element) => {
    const html = element.namespaceURI === HTML
    const name = element.getAttribute(html ? 'src' : 'href') ?? element.getAttribute(html ? 'srcset' : 'xlink:href')
    if (!name || name.startsWith('#')) return []
    // Not every element of an SVG tells when its picture is there. A second one of the same tells it.
    const picture = html ? (element as HTMLImageElement) : Object.assign(doc.createElement('img'), { src: name })
    return picture.decode().then(
      () => [],
      () => [`the picture "${name}"`],
    )
  })
  const fonts = [...doc.fonts].map((font) =>
    font.load().then(
      () => [],
      () => [`the font ${font.family}`],
    ),
  )
  return [...styles, ...(await Promise.all([...pictures, ...fonts])).flat()]
}

const linked = (link: HTMLLinkElement) =>
  link.sheet || !isLoading(link)
    ? undefined
    : new Promise<void>((done) => {
        for (const end of ['load', 'error']) link.addEventListener(end, () => done(), { once: true })
      })

/** One that is switched off, names nothing or is of another type is never loaded, and no event says so. */
const isLoading = (link: HTMLLinkElement) =>
  link.namespaceURI === HTML &&
  !link.disabled &&
  link.getAttribute('href')!.trim() !== '' &&
  URL.canParse(link.href) &&
  /^\s*(text\/css\s*(;.*)?)?$/i.test(link.type)

/**
 * What is not there of a stylesheet (called `name`) and of those it imports; `above` are the addresses of those that import it.
 * An SVG's <style> only tells when an import fails, so it is asked again and again. Nothing is given up here: one that came
 * later would change a scene that is kept, and the job has its time limit.
 */
async function lostIn(
  sheet: CSSStyleSheet,
  { name, base, above }: { name: string; base: string; above: string[] },
): Promise<string[]> {
  let rules: CSSRule[]
  try {
    rules = [...sheet.cssRules]
  } catch {
    // From elsewhere, so it was refused.
    return []
  }
  // A missing one is there, too, as an empty one.
  if (sheet.href && !rules.length && !(await fetch(sheet.href)).ok) return [`the stylesheet "${name}"`]
  const from = sheet.href ?? base
  const chain = [...above, withoutHash(from)]
  const lost: string[] = []
  for (const rule of rules) {
    if (rule.type !== IMPORT) continue
    const { href, supportsText } = rule as CSSImportRule & { supportsText?: string | null }
    if (supportsText && !CSS.supports(supportsText)) continue
    // One that imports itself, maybe by way of others, is not loaded again.
    if (URL.canParse(href, from) && chain.includes(withoutHash(new URL(href, from).href))) continue
    let imported: CSSStyleSheet | null
    while (!(imported = (rule as CSSImportRule).styleSheet)) await new Promise((done) => setTimeout(done, 5))
    lost.push(...(await lostIn(imported, { name: href, base, above: chain })))
  }
  return lost
}

const withoutHash = (address: string) => address.split('#')[0]!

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
