/**
 * Pictures into a video file, with the browser's own encoder. A script of its own (`/-/film.js`): only a page that makes a
 * clip loads it.
 */
import {
  BufferTarget,
  canEncodeVideo,
  Mp4OutputFormat,
  Output,
  Quality,
  type VideoEncodingConfig,
  VideoSample,
  VideoSampleSource,
  WebMOutputFormat,
} from 'mediabunny'
import type { VideoFormat } from '../src/types.js'

export interface FilmSize {
  /** Even numbers. */
  width: number
  height: number
  fps: number
}

export interface Film {
  format: VideoFormat
  /** As WebCodecs names it: `avc1.64001f`. */
  codec: string
  /** Reads the canvas at once, and waits while the encoder is behind. */
  add(canvas: HTMLCanvasElement, frame: number): Promise<void>
  finish(): Promise<Blob>
  cancel(): Promise<void>
}

/** A wish only: with `contentHint` the encoder keeps the quality, and grain or flat drawings stay far below it. */
const BITS_PER_PIXEL = 0.15

/** H.264's levels: how many blocks of 16 x 16 a picture may have, and how many a second. */
const H264 = [
  ['1f', 3600, 108_000],
  ['29', 8192, 245_760],
  ['2a', 8704, 522_240],
  ['33', 36_864, 983_040],
  ['34', 36_864, 2_073_600],
] as const
/** VP9's: how many pixels a picture may have, and how many a second. */
const VP9 = [
  ['31', 983_040, 36_864_000],
  ['41', 2_228_224, 160_432_128],
  ['51', 8_912_896, 588_251_136],
  ['61', 35_651_584, 2_353_004_544],
] as const

function levelOf(levels: typeof H264 | typeof VP9, picture: number, fps: number): string {
  return (levels.find(([, most, speed]) => picture <= most && picture * fps <= speed) ?? levels.at(-1)!)[0]
}

function codecOf(format: VideoFormat, { width, height, fps }: FilmSize): string {
  if (format === 'webm') return `vp09.00.${levelOf(VP9, width * height, fps)}.08`
  return `avc1.6400${levelOf(H264, Math.ceil(width / 16) * Math.ceil(height / 16), fps)}`
}

/**
 * In software: a card's encoder says it can and then fails midway on some computers, and no two cards give the same file.
 * "detail": without it the encoder keeps to the bitrate, and what follows a full picture smears.
 */
function encodingOf(format: VideoFormat, size: FilmSize): VideoEncodingConfig {
  return {
    codec: format === 'mp4' ? 'avc' : 'vp9',
    fullCodecString: codecOf(format, size),
    ...{ hardwareAcceleration: 'prefer-software', contentHint: 'detail', latencyMode: 'quality' },
    quality: new Quality({ bitrate: Math.round(size.width * size.height * size.fps * BITS_PER_PIXEL) }),
  }
}

const can = (format: VideoFormat, size: FilmSize) =>
  canEncodeVideo(format === 'mp4' ? 'avc' : 'vp9', {
    ...encodingOf(format, size),
    ...{ width: size.width, height: size.height },
  })

const SMALL: FilmSize = { width: 320, height: 240, fps: 24 }

/** MP4 when nobody said what: more programs play it. But only Google Chrome writes it, not Chromium. */
async function formatFor(wanted: VideoFormat | undefined, size: FilmSize): Promise<VideoFormat> {
  for (const format of wanted ? [wanted] : (['mp4', 'webm'] as const)) if (await can(format, size)) return format
  const { width, height } = size
  const tooLarge = `This browser can't encode ${width} x ${height}: ask for smaller pictures (width, height) or fewer of them side by side.`
  if (wanted === 'mp4' && !(await can('mp4', SMALL)))
    throw new Error(
      'This browser has no H.264, which .mp4 needs: write a .webm instead (-o run.webm, or clip: {format: webm}), or install Google Chrome.',
    )
  throw new Error(tooLarge)
}

export async function openFilm(size: FilmSize, wanted: VideoFormat | undefined): Promise<Film> {
  const format = await formatFor(wanted, size)
  const target = new BufferTarget()
  const container = format === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat()
  const output = new Output({ format: container, target })
  let encoded = 0
  let added = 0
  let finishing = false
  const source = new VideoSampleSource({ ...encodingOf(format, size), onEncodedPacket: () => encoded++ })
  output.addVideoTrack(source, { frameRate: size.fps })
  // Nothing of the clock: the same clip is the same file.
  output.setMetadataTags({ creationTime: null })
  await output.start()
  return {
    format,
    codec: codecOf(format, size),
    async add(canvas, frame) {
      const sample = new VideoSample(canvas, { timestamp: frame / size.fps, duration: 1 / size.fps })
      try {
        await source.add(sample)
        added++
      } finally {
        sample.close()
      }
    },
    async finish() {
      finishing = true
      await output.finalize()
      if (encoded !== added) throw new RangeError(`The encoder left out ${added - encoded} of ${added} frames`)
      return new Blob([target.buffer!], { type: `video/${format}` })
    },
    // One that is finished has nothing left to end, and says so in the console.
    cancel: async () => (finishing ? undefined : output.cancel()),
  }
}
