/** So many jobs at once, the others in the order they came. */
export class Queue {
  #waiting: (() => void)[] = []
  #running = 0

  constructor(private readonly most: number) {}

  get length(): number {
    return this.#running + this.#waiting.length
  }

  /** A job whose `signal` has gone off by its turn is not begun. */
  async run<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (this.#running >= this.most) await new Promise<void>((turn) => this.#waiting.push(turn))
    else this.#running++
    try {
      signal?.throwIfAborted()
      return await work()
    } finally {
      // The place goes to the next one without being free in between.
      const next = this.#waiting.shift()
      if (next) next()
      else this.#running--
    }
  }
}

export class Late extends Error {
  override name = 'Late'
}

/** The answer of `work`, or a `Late` after `ms`: a page with an endless loop never answers. */
export async function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: Timer | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Late()), ms)
  })
  // It may still fail later, when its page is closed.
  work.catch(() => {})
  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}
