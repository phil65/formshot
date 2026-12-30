/** The facts beside a picture, as an agent reads them. */
import type { ClipFacts, Facts } from './types.js'

const size = (bytes: number) => (bytes < 1e6 ? `${Math.ceil(bytes / 1000)} kB` : `${(bytes / 1e6).toFixed(1)} MB`)

const time = (seconds: number) => (seconds < 1 ? `${Math.round(seconds * 1000)} ms` : `${seconds.toFixed(1)} s`)

function times({ seconds: { browser, bundle, build, pictures, total }, kept, pictures: list, clip }: Facts): string {
  const parts = [
    browser !== undefined && `browser ${time(browser)}`,
    bundle !== undefined && `bundle ${time(bundle)}`,
    build !== undefined && `build ${time(build)}`,
    kept && 'scene was there',
    clip
      ? `clip ${time(pictures)} (drawing ${time(clip.seconds.drawing)}, encoding ${time(clip.seconds.encoding)})`
      : `${list.length === 1 ? 'picture' : `${list.length} pictures`} ${time(pictures)}`,
  ]
  return `${time(total)}: ${parts.filter(Boolean).join(', ')}`
}

function clipText({
  from,
  to,
  frames,
  fps,
  width,
  height,
  format,
  codec,
  bytes,
  stills,
  dark = [],
}: ClipFacts): string[] {
  const what = format === 'mp4' ? 'MP4, H.264' : 'WebM, VP9'
  return [
    `clip from ${from} to ${to} s: ${frames} frames, ${fps} a second, ${width} x ${height}; ${what} (${codec}), ${size(bytes)}`,
    `stills at ${stills.map((second) => second.toFixed(2)).join(', ')} s`,
    ...(dark.length
      ? [`NEARLY BLACK from ${dark.map(([begins, ends]) => `${begins.toFixed(2)} to ${ends.toFixed(2)}`).join(', ')} s`]
      : []),
  ]
}

/** Short: what matters for the next picture first, how it was drawn last. */
export function factsText(facts: Facts): string {
  const {
    kind,
    name,
    width,
    height,
    clip,
    scene,
    warnings,
    pictures,
    console: lines,
    notes,
    renderer,
    browser,
    libs,
  } = facts
  const one = pictures.length === 1
  const remarks = pictures.flatMap(({ label, says, missing }) => {
    const all = [...says, ...missing.map((line) => `MISSING ${line}`)]
    const text = all.join(all.length > 4 ? '\n  ' : '; ')
    return text ? [one ? text : `- ${label}: ${text}`] : []
  })
  const block = (title: string, list: string[]) =>
    list.length ? [`${title}:`, ...list.map((line) => `- ${line}`)] : []
  return [
    `${kind} "${name}", ${clip ? 'stills ' : ''}${width} x ${height}${one ? '' : `, ${pictures.length} pictures`}`,
    ...(clip ? clipText(clip) : []),
    ...scene,
    ...remarks,
    ...block('warnings', warnings),
    ...block('the page wrote', lines),
    ...notes.map((note) => `note: ${note}`),
    times(facts),
    [
      // Which card it was says nothing about the picture, only that there was none.
      ...(/SwiftShader|llvmpipe/i.test(renderer) ? [renderer, browser] : []),
      Object.entries(libs)
        .map((pair) => pair.join(' '))
        .join(', '),
    ]
      .filter(Boolean)
      .join('; '),
  ].join('\n')
}
