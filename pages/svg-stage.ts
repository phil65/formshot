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
/** Milliseconds to wait at most for an `@import` stylesheet, and grace after its fetch finishes. */
const IMPORT_WAIT = 1000
const IMPORT_GRACE = 50

/** Waits for the stylesheets, pictures and fonts of an SVG, and says which there are not. */
async function loaded(svg: SVGSVGElement): Promise<string[]> {
  const doc = svg.ownerDocument
  await Promise.all([...svg.querySelectorAll<HTMLLinkElement>('link[rel~=stylesheet][href]')].map(linked))
  const seen = new Set<CSSStyleSheet>()
  const seenHrefs = new Set<string>()
  const styles: string[] = []
  for (const sheet of doc.styleSheets) styles.push(...(await imported(sheet, doc, seen, seenHrefs)))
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
  link.namespaceURI !== HTML || link.sheet
    ? undefined
    : new Promise<void>((done) => {
        for (const end of ['load', 'error']) link.addEventListener(end, () => done(), { once: true })
      })

function resolvedHref(href: string, base: string): string | undefined {
  try {
    return new URL(href, base).href
  } catch {
    return undefined
  }
}

/** What a stylesheet imports. An SVG's <style> only tells when that fails, so it is asked again and again. */
async function imported(
  sheet: CSSStyleSheet,
  doc: Document,
  seen: Set<CSSStyleSheet>,
  seenHrefs: Set<string>,
): Promise<string[]> {
  if (seen.has(sheet)) return []
  seen.add(sheet)
  if (sheet.href) seenHrefs.add(sheet.href)
  let rules: CSSRule[]
  try {
    rules = [...sheet.cssRules]
  } catch {
    // From elsewhere, so it was refused.
    return []
  }
  const missing: string[] = []
  for (const rule of rules) {
    if (rule.type !== IMPORT) continue
    const from = rule as CSSImportRule & { supportsText?: string | null }
    if (from.supportsText && !CSS.supports(from.supportsText)) continue
    const resolved = resolvedHref(from.href, sheet.href ?? doc.baseURI)
    if (resolved && seenHrefs.has(resolved)) continue
    const end = performance.now() + IMPORT_WAIT
    let doneAt: number | undefined
    const entryOf = () =>
      resolved
        ? (doc.defaultView?.performance.getEntriesByName(resolved, 'resource').at(-1) as
            | (PerformanceResourceTiming & { responseStatus?: number })
            | undefined)
        : undefined
    while (!from.styleSheet) {
      const now = performance.now()
      if (doneAt === undefined && entryOf()) doneAt = now + IMPORT_GRACE
      if (now >= (doneAt ?? end)) break
      await new Promise((done) => setTimeout(done, 5))
    }
    const status = entryOf()?.responseStatus
    if (!from.styleSheet || (status !== undefined && status >= 400)) {
      missing.push(`the stylesheet "${from.href}"`)
      continue
    }
    missing.push(...(await imported(from.styleSheet, doc, seen, seenHrefs)))
  }
  return missing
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
