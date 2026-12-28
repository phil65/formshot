/** So many jobs at once, the others in the order they came. */
export class Queue {
  #waiting: (() => void)[] = []
  #running = 0

  constructor(private readonly most: number) {}

  get length(): number {
    return this.#running + this.#waiting.length
  }

  /** A job whose `signal` goes off while it waits leaves the queue at once. */
  async run<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted()
    if (this.#running >= this.most) await this.#turn(signal)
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

  #turn(signal: AbortSignal | undefined): Promise<void> {
    return new Promise((done, fail) => {
      const leave = () => {
        this.#waiting = this.#waiting.filter((one) => one !== turn)
        fail(signal!.reason)
      }
      const turn = () => {
        signal?.removeEventListener('abort', leave)
        done()
      }
      this.#waiting.push(turn)
      signal?.addEventListener('abort', leave, { once: true })
    })
  }
}

/** The time of a job, or of closing a page, is up. */
export class Late extends Error {
  override name = 'Late'
}

/** The answer of `work`, unless `signal` goes off before: then its reason, and whatever `work` still says is nobody's matter. */
export async function until<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  work.catch(() => {})
  signal.throwIfAborted()
  const { promise: gone, reject } = Promise.withResolvers<never>()
  const leave = () => reject(signal.reason)
  signal.addEventListener('abort', leave, { once: true })
  try {
    return await Promise.race([work, gone])
  } finally {
    signal.removeEventListener('abort', leave)
  }
}

/** Goes off with a `Late` after so many milliseconds, or as many from now on as `again` says. `clear` when nobody waits for it any more. */
export function deadline(ms: number): { signal: AbortSignal; again: (ms: number) => void; clear: () => void } {
  const late = new AbortController()
  const start = (after: number) => setTimeout(() => late.abort(new Late()), after)
  let timer = start(ms)
  return {
    signal: late.signal,
    again(after) {
      clearTimeout(timer)
      timer = start(after)
    },
    clear: () => clearTimeout(timer),
  }
}
