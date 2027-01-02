/**
 * A picture laid over a drawing. Both figures are found before their backgrounds, the drawing is brought to the picture's scale
 * and slid to where the two match best. What comes out is grey where they agree: lines that only the drawing has are cyan,
 * those that only the picture has red. The method is that of `compare.py` in github.com/andrewtdiz/anime-pilot (MIT).
 */
import type { Over } from '../src/over.js'

/** How far a pixel is from the edge of its row, of 255, to be part of the figure. */
const LIMIT = 22
/** The longest side a drawing is read at. */
const LONGEST = 2048
/** The height at which the best place is looked for. */
const COARSE = 200
/** A figure that fills more of its picture than this is none: a photo, a house in its grass. */
const FULL = 0.9
const PAPER = '#ffffff'

type Size = { width: number; height: number }
/** In pixels; `right` and `bottom` are the first ones beyond it. */
type Box = { left: number; top: number; right: number; bottom: number }
type Canvas = HTMLCanvasElement

/** Paper with a colour on it: one that is clear in places leaves the paper. */
function canvasOf({ width, height }: Size, fill: string): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const pen = canvas.getContext('2d', { willReadFrequently: true })!
  pen.imageSmoothingQuality = 'high'
  for (const colour of [PAPER, fill]) {
    pen.fillStyle = colour
    pen.fillRect(0, 0, width, height)
  }
  return pen
}

/** A drawing as it is compared: `shrunk` is how much smaller than the file it is read. */
export interface Drawing {
  canvas: Canvas
  shrunk: number
  read: Read
}

/** The drawing, or the part of it that was asked for, on white. */
export async function drawingOf({ name, type, data, cut }: Over): Promise<Drawing> {
  const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))
  const image = await createImageBitmap(new Blob([bytes], { type })).catch(() => {
    throw new Error(`${name} can't be read as a picture: is the file whole?`)
  })
  try {
    const [left, top, right, bottom] = cut ?? [0, 0, image.width, image.height]
    if (right > image.width || bottom > image.height) {
      throw new Error(
        `${name} has ${image.width} x ${image.height} pixels: the part @${cut!.join(',')} goes beyond it (left,top,right,bottom).`,
      )
    }
    const [wide, tall] = [right - left, bottom - top]
    const shrunk = Math.min(1, LONGEST / Math.max(wide, tall))
    const size = { width: Math.max(1, Math.round(wide * shrunk)), height: Math.max(1, Math.round(tall * shrunk)) }
    const pen = canvasOf(size, PAPER)
    pen.drawImage(image, left, top, wide, tall, 0, 0, size.width, size.height)
    return { canvas: pen.canvas, shrunk, read: read(pen) }
  } finally {
    image.close()
  }
}

interface Read extends Size {
  /** 0 to 255 for each pixel. */
  grey: Uint8Array
  /** 1 where the figure is, its outline filled. */
  figure: Uint8Array
  box: Box | undefined
  /** How many pixels the figure has. */
  count: number
}

/** What differs from the background, which is read from the left edge of the same row: a soft gradient is none. */
function read(pen: CanvasRenderingContext2D): Read {
  const { width, height } = pen.canvas
  const { data } = pen.getImageData(0, 0, width, height)
  const grey = new Uint8Array(width * height)
  const mask = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    const row = y * width * 4
    const next = width > 1 ? row + 4 : row
    const edge = [0, 1, 2].map((c) => (data[row + c]! + data[next + c]!) / 2)
    for (let x = 0; x < width; x++) {
      const at = row + x * 4
      const [r, g, b] = [data[at]!, data[at + 1]!, data[at + 2]!]
      grey[y * width + x] = Math.round(0.299 * r + 0.587 * g + 0.114 * b)
      const far = Math.max(Math.abs(r - edge[0]!), Math.abs(g - edge[1]!), Math.abs(b - edge[2]!))
      if (far > LIMIT) mask[y * width + x] = 1
    }
  }
  const figure = filled(mask, width, height)
  let count = 0
  let box: Box | undefined
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!figure[y * width + x]) continue
      count++
      box ??= { left: x, top: y, right: x + 1, bottom: y + 1 }
      box.left = Math.min(box.left, x)
      box.right = Math.max(box.right, x + 1)
      box.bottom = y + 1
    }
  }
  return { width, height, grey, figure, box, count }
}

/** Everything that can't be reached from outside is the figure: pale cloth before a pale background would leave holes. */
function filled(mask: Uint8Array, width: number, height: number): Uint8Array {
  const outside = new Uint8Array(width * height)
  const next: number[] = []
  const visit = (at: number) => {
    if (mask[at] || outside[at]) return
    outside[at] = 1
    next.push(at)
  }
  for (let x = 0; x < width; x++) {
    visit(x)
    visit((height - 1) * width + x)
  }
  for (let y = 0; y < height; y++) {
    visit(y * width)
    visit(y * width + width - 1)
  }
  while (next.length) {
    const at = next.pop()!
    const x = at % width
    if (x > 0) visit(at - 1)
    if (x < width - 1) visit(at + 1)
    if (at >= width) visit(at - width)
    if (at < width * (height - 1)) visit(at + width)
  }
  return outside.map((out) => (out ? 0 : 1))
}

const hasFigure = ({ box, count, width, height }: Read): boolean =>
  box !== undefined && box.bottom - box.top > 1 && count < FULL * width * height

type Place = { scale: number; x: number; y: number }
type Laid = Size & Pick<Read, 'grey' | 'figure'>

/**
 * The drawing in the picture's frame: `scale` times its size, its upper left corner at `x`, `y`. Its figure is the one that
 * was found in all of it: what the frame cuts off would open an outline, and what is beside it has no edge to be read from.
 */
function laid(drawing: Canvas, theirs: Read, size: Size, { scale, x, y }: Place): Laid {
  const [r, g, b] = drawing.getContext('2d')!.getImageData(0, 0, 1, 1).data
  const pen = canvasOf(size, `rgb(${r}, ${g}, ${b})`)
  pen.drawImage(drawing, x, y, drawing.width * scale, drawing.height * scale)
  const { data } = pen.getImageData(0, 0, size.width, size.height)
  const grey = new Uint8Array(size.width * size.height)
  const figure = new Uint8Array(size.width * size.height)
  for (let row = 0; row < size.height; row++) {
    const from = Math.floor((row + 0.5 - y) / scale)
    for (let column = 0; column < size.width; column++) {
      const at = row * size.width + column
      grey[at] = Math.round(0.299 * data[at * 4]! + 0.587 * data[at * 4 + 1]! + 0.114 * data[at * 4 + 2]!)
      const of = Math.floor((column + 0.5 - x) / scale)
      if (from >= 0 && from < theirs.height && of >= 0 && of < theirs.width)
        figure[at] = theirs.figure[from * theirs.width + of]!
    }
  }
  return { ...size, grey, figure }
}

/**
 * How far two pictures of grey are apart when the second is moved by `dx`, `dy`; what comes in from outside is paper. Not
 * counted to its end once it is more than `most`.
 */
function apart(
  a: Uint8Array,
  b: Uint8Array,
  { width, height }: Size,
  { dx, dy, paper, most }: { dx: number; dy: number; paper: number; most: number },
): number {
  let sum = 0
  for (let y = 0; y < height && sum <= most; y++) {
    const from = y - dy
    for (let x = 0; x < width; x++) {
      const of = x - dx
      const other = from < 0 || from >= height || of < 0 || of >= width ? paper : b[from * width + of]!
      sum += Math.abs(a[y * width + x]! - other)
    }
  }
  return sum
}

/** A picture of grey, `step` times smaller. */
function smaller(grey: Uint8Array, { width, height }: Size, step: number): { grey: Uint8Array } & Size {
  const size = { width: Math.ceil(width / step), height: Math.ceil(height / step) }
  const small = new Uint8Array(size.width * size.height)
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) small[y * size.width + x] = grey[y * step * width + x * step]!
  }
  return { grey: small, ...size }
}

/** Where the drawing matches best, in pixels beside where the boxes put it: what lies inside decides, a wide coat doesn't. */
function slide(ours: Read, theirs: Laid): [dx: number, dy: number] {
  const step = Math.max(1, Math.round(ours.height / COARSE))
  const [a, b] = [smaller(ours.grey, ours, step), smaller(theirs.grey, theirs, step)]
  const paper = b.grey[0]!
  const [far, high] = [Math.round(a.height / 15), Math.round(a.height / 60)]
  // Mostly it lies right already, and then the others are soon out.
  let best = { sum: apart(a.grey, b.grey, a, { dx: 0, dy: 0, paper, most: Infinity }), dx: 0, dy: 0 }
  for (let dy = -high; dy <= high; dy++) {
    for (let dx = -far; dx <= far; dx++) {
      const sum = apart(a.grey, b.grey, a, { dx, dy, paper, most: best.sum })
      // Of two that are as good the nearer one.
      const nearer = sum === best.sum && Math.abs(dx) + Math.abs(dy) < Math.abs(best.dx) + Math.abs(best.dy)
      if (sum < best.sum || nearer) best = { sum, dx, dy }
    }
  }
  return [best.dx * step, best.dy * step]
}

const percent = (share: number) => `${(100 * share).toFixed(1)} %`

/** The picture over the drawing, and what there is to say about how they agree. */
export function laidOver(
  picture: CanvasImageSource,
  { canvas: drawing, shrunk, read: theirs }: Drawing,
  name: string,
  size: Size,
  background = PAPER,
): { picture: Canvas; says: string } {
  const pen = canvasOf(size, background)
  pen.drawImage(picture, 0, 0, size.width, size.height)
  const ours = read(pen)
  const found = hasFigure(ours) && hasFigure(theirs)
  let over: Laid
  let says: string
  if (found) {
    const [a, b] = [ours.box!, theirs.box!]
    const scale = (a.bottom - a.top) / (b.bottom - b.top)
    // Feet on feet, middle on middle.
    const place = { scale, x: (a.left + a.right - (b.left + b.right) * scale) / 2, y: a.bottom - b.bottom * scale }
    const [dx, dy] = slide(ours, laid(drawing, theirs, size, place))
    over = laid(drawing, theirs, size, { scale, x: place.x + dx, y: place.y + dy })
    let [both, either, drawn] = [0, 0, 0]
    for (let i = 0; i < ours.figure.length; i++) {
      both += ours.figure[i]! & over.figure[i]!
      either += ours.figure[i]! | over.figure[i]!
      drawn += over.figure[i]!
    }
    const all = Math.max(1, either)
    says = `over ${name}, at ${(scale * shrunk).toFixed(2)} of its size: the figures agree in ${percent(both / all)}, ${percent((drawn - both) / all)} is only in the drawing (cyan), ${percent((ours.count - both) / all)} only in the picture (red)`
  } else {
    const scale = Math.min(size.width / drawing.width, size.height / drawing.height)
    const place = { scale, x: (size.width - drawing.width * scale) / 2, y: (size.height - drawing.height * scale) / 2 }
    over = laid(drawing, theirs, size, place)
    const where = hasFigure(ours) ? name : 'the picture'
    says = `over ${name}: there is no figure before a plain background in ${where}, so the whole drawing lies over the whole picture and nothing was brought to one scale; what only the drawing has is cyan, what only the picture has red`
  }
  const out = pen.createImageData(size.width, size.height)
  for (let i = 0; i < ours.grey.length; i++) {
    out.data[i * 4] = over.grey[i]!
    out.data[i * 4 + 1] = out.data[i * 4 + 2] = ours.grey[i]!
    out.data[i * 4 + 3] = 255
  }
  pen.putImageData(out, 0, 0)
  return { picture: pen.canvas, says }
}
