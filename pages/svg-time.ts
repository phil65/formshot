/** What moves in an SVG by itself, set to a second instead of left to the clock. */

export interface Motion {
  seek(at: number): void
  /** Until all of it has moved once; undefined when that can't be known. */
  seconds?: number
  /** When all that moves only once has come to rest, if something does and that can be known. */
  settled?: number
  says: string
}

/** One animation: when it begins, and how long it goes on, or one of its rounds when it never ends. */
interface Course {
  begins: number
  takes: number
  endless: boolean
}

/** Of an SVG that is shown (`svg-stage.ts`), where everything is paused at its beginning. */
export function motionOf(svg: SVGSVGElement): Motion | undefined {
  const css = cssIn(svg)
  const smil = [...svg.querySelectorAll('animate, animateMotion, animateTransform, animateColor, set')]
  if (!css.length && !smil.length) return undefined
  const courses = [...css.flatMap((one) => one.courses), ...smil.map(courseOf)]
  return {
    ...told(courses),
    seek(at) {
      // By the delay and not by the animation: what <use> repeats has animations that nobody can get at, and this style.
      for (const { element, delays } of css)
        element.style.setProperty('animation-delay', delays.map((delay) => `${delay(at)}s`).join(), 'important')
      svg.setCurrentTime(at)
    },
  }
}

interface Moving {
  element: SVGElement
  /** Of each of its animations, for a second. */
  delays: ((at: number) => number)[]
  courses: Course[]
}

function cssIn(svg: SVGSVGElement): Moving[] {
  const doc = svg.ownerDocument
  const still = doc.adoptedStyleSheets
  // For a moment, in which no time goes by, everything is as its author wrote it: also what is meant to stand still.
  doc.adoptedStyleSheets = []
  const all = movingIn(svg)
  for (const element of [svg, ...svg.querySelectorAll<SVGElement>('*')])
    if (element.style?.getPropertyPriority('transition-duration'))
      element.style.setProperty('transition', 'none', 'important')
  // Nothing an author can write is stronger than this.
  for (const { element } of all) element.style.setProperty('animation-play-state', 'paused', 'important')
  doc.adoptedStyleSheets = still
  return all
}

function movingIn(svg: SVGSVGElement): Moving[] {
  // A name without @keyframes moves nothing.
  const real = new Set(svg.ownerDocument.getAnimations().map((one) => (one as CSSAnimation).animationName))
  return [svg, ...svg.querySelectorAll<SVGElement>('*')].flatMap((element) => {
    const style = getComputedStyle(element)
    const names = style.animationName.split(', ')
    if (!names.some((name) => real.has(name))) return []
    // Shorter lists begin anew.
    const listed = (list: string) => names.map((_, i) => list.split(', ')[i % list.split(', ').length]!)
    const [delays, durations] = [style.animationDelay, style.animationDuration].map((list) =>
      listed(list).map((text) => Number.parseFloat(text) || 0),
    ) as [number[], number[]]
    const [counts, ways, states] = [
      ...[listed(style.animationIterationCount), listed(style.animationDirection), listed(style.animationPlayState)],
    ] as [string[], string[], string[]]
    // A paused one has a state of its own to keep, among others that move.
    if (states.every((state) => state === 'paused')) return []
    return {
      element,
      delays: delays.map((delay, i) => (at: number) => (states[i] === 'paused' ? delay : delay - at)),
      courses: names.flatMap((name, i): Course[] => {
        if (!real.has(name) || states[i] === 'paused') return []
        const endless = counts[i] === 'infinite'
        const rounds = endless ? (ways[i]!.startsWith('alternate') ? 2 : 1) : Number(counts[i])
        return [{ begins: delays[i]!, takes: durations[i]! * rounds, endless }]
      }),
    }
  })
}

/** `1.5s`, `200ms`, `0:02`, `3`; undefined for what is no time. */
export function clockValue(text: string | null | undefined): number | undefined {
  const found = /^\s*([+-]?)\s*(?:(?:(\d+):)?(\d+):)?(\d*\.?\d+)(h|min|s|ms)?\s*$/.exec(text ?? '')
  if (!found) return undefined
  const [, sign, hours = 0, minutes = 0, number, unit = 's'] = found
  const seconds = Number(number) * { h: 3600, min: 60, s: 1, ms: 0.001 }[unit]!
  return (sign === '-' ? -1 : 1) * (Number(hours) * 3600 + Number(minutes) * 60 + seconds)
}

/** Undefined: it begins or ends with something else, or takes a time that isn't written. */
function courseOf(element: Element): Course | undefined {
  const read = (name: string) => element.getAttribute(name)
  const starts = (read('begin') ?? '0s')
    .split(';')
    .filter((one) => one.trim())
    .map(clockValue)
  if (!starts.length || starts.some((one) => one === undefined) || element.hasAttribute('end')) return undefined
  const begins = Math.max(...(starts as number[]))
  const once = clockValue(read('dur'))
  if (once === undefined) return element.localName === 'set' ? { begins, takes: 0, endless: false } : undefined
  // The shorter of the two counts.
  const counted = amount(read('repeatCount'), Number)
  const ends = [counted === undefined ? undefined : counted * once, amount(read('repeatDur'), clockValue)]
  const known = ends.filter((one) => one !== undefined)
  const takes = known.length ? Math.min(...known) : once
  return takes === Infinity ? { begins, takes: once, endless: true } : { begins, takes, endless: false }
}

/** `indefinite` is without an end; undefined: nothing, or nothing that can be read. */
function amount(text: string | null, read: (text: string) => number | undefined): number | undefined {
  if (text?.trim() === 'indefinite') return Infinity
  const value = text?.trim() ? read(text) : undefined
  return value !== undefined && value >= 0 ? value : undefined
}

const short = (seconds: number) => `${Math.round(seconds * 1000) / 1000} s`

function told(courses: (Course | undefined)[]): Pick<Motion, 'seconds' | 'settled' | 'says'> {
  const known = courses.filter((one) => one !== undefined)
  if (known.length < courses.length)
    return {
      says: 'moves; for how long is not known, since some of it begins or ends with something else (begin="a.end"), or on a click, which never comes',
    }
  const until = (list: Course[]) =>
    Math.max(0, ...list.map(({ begins, takes }) => Math.max(0, begins) + Math.max(0, takes + Math.min(0, begins))))
  const [endless, once] = [known.filter((one) => one.endless), known.filter((one) => !one.endless)]
  const longest = Math.max(0, ...endless.map(({ takes }) => takes))
  const settled = Math.max(until(once), ...endless.map(({ begins }) => begins))
  const seconds = Math.max(settled, longest, ...endless.map(({ begins, takes }) => Math.max(0, begins) + takes))
  const says = [
    ...(settled > 0
      ? [endless.length ? `moves until ${short(settled)} once` : `moves once, until ${short(settled)}, and stays`]
      : []),
    ...(endless.length
      ? [`${settled > 0 ? 'and' : 'moves'} in rounds, the longest of ${short(longest)}${anew(endless, longest)}`]
      : []),
  ]
  return { ...(seconds > 0 && { seconds }), ...(settled > 0 && { settled }), says: says.join(', ') || 'moves' }
}

/** When all of them are again where they began, which makes a video that can be repeated. */
function anew(endless: Course[], longest: number): string {
  const ms = endless.map(({ takes }) => Math.round(takes * 1000)).filter((one) => one > 0)
  const divisor = (a: number, b: number): number => (b ? divisor(b, a % b) : a)
  const all = ms.reduce((a, b) => (a / divisor(a, b)) * b, 1) / 1000
  return all > longest && all <= 600
    ? `; all of them begin anew together every ${short(all)}: a video of so long repeats without a jump`
    : ''
}
