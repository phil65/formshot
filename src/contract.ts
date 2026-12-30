/**
 * What a page entry has to do with formshot: `export const build: Build`. It makes a scene of an input once, and the scene
 * then gives a picture for every camera. Types only; `docs/design.md` tells the why.
 */

/** What is wanted of one picture, as far as the kind knows it: `{ view: 'front', pose: 'sit' }`. A view given as a word is `view`. */
export type Look = Record<string, unknown>

export interface Host {
  /** What the job says about the building: `{ body: 'coarse' }`. */
  options: Record<string, unknown>
  /**
   * What is in a file the input names, relative to the folder the input is from; null when there is none. When a file that
   * was read changes, the scene is built again. One outside the root of the job is refused: it throws an error with the name
   * `Refused`, whose message tells the caller how to allow it.
   */
  file(name: string): Promise<Uint8Array | null>
  /**
   * What the page shows now, its upper left corner, in this many pixels: for what a browser draws and no canvas has (SVG,
   * HTML). The frame it takes is made for it, so whatever was set before is in it.
   */
  photograph(size: { width: number; height: number }): Promise<ImageBitmap>
}

export interface Frame {
  /** Of this one picture, in pixels. */
  width: number
  height: number
  /** A CSS colour, when one was asked for. */
  background?: string
  /** All pictures of the same sheet, this one among them: for whoever draws them at one scale. */
  all: Look[]
  clip?: InClip
}

export interface InClip {
  fps: number
  /** This same picture in every frame, one after the other. `all` of the frame has all of them, too. */
  looks: Look[]
  /** Which of them this one is. */
  at: number
  /** Goes off when nobody waits for the clip any more: for whoever prepares all of it before the first picture. */
  signal: AbortSignal
}

export interface Taken {
  /** Read at once: a canvas that is drawn in this call, or keeps what is in it. */
  picture: HTMLCanvasElement | HTMLImageElement | ImageBitmap | OffscreenCanvas
  /** What there is to say about it: from where, what is in the middle. */
  says?: string[]
  /** What was asked for and is not in the picture, and how to get it. */
  missing?: string[]
  /** Hardly anything can be seen, and nobody asked for that. A clip's facts say from which second to which. */
  dark?: boolean
}

/** What there is to know of a look before its first frame. */
export interface Lasting {
  seconds: number
  /** The seconds to see if one sees only some: the stills of a clip. Default: evenly spaced ones. */
  moments?: number[]
  /** Frames a second it was made for: those of a clip when nobody says how many. */
  fps?: number
  /** Something is there after its seconds, too, a new round or how it ended: a clip may be longer. */
  goesOn?: true
  says?: string[]
  /** What looks wrong with it, and what to write instead. */
  warnings?: string[]
}

export interface Built {
  /** Of its own, in pixels: the size of a picture when nobody asks for one. With only one side asked for the other follows. */
  size?: { width: number; height: number }
  /** The picture from this camera. Cheap, called many times, and the same for the same look whatever came before. */
  look(look: Look, frame: Frame): Taken | Promise<Taken>
  /**
   * It can move: `look` has the second to show as `at`, a number, and draws just that one. Seconds are asked for in any order
   * and as fast as they are drawn, so nothing may go by the clock, by `requestAnimationFrame` or by what was drawn before.
   */
  moves?: true
  /**
   * Of a look that has an end of its own (a film): a clip is all of it when nobody says from when to when, and never longer.
   * With several looks it goes on until the last one ends, and the others show their end.
   */
  lasts?(look: Look): Lasting | Promise<Lasting>
  /** The columns of the sheet when nobody asks for any. Default: one picture, whose look has no `view`. */
  views?: Look[]
  /** What was built, with the names a view can use. */
  says?: string[]
  /** What looks wrong with it, and what to write instead. */
  warnings?: string[]
  /** When it is several things, a row for each: what `look` gets to know which one is meant. `label` names the row. */
  rows?: Look[]
}

/** Throw an `Error` for what the caller can put right, with what to write instead: its message is all they see. */
export type Build = (input: unknown, host: Host) => Built | Promise<Built>
