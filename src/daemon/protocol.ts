/** What goes over the socket, as JSON: `GET /` a `Status`; `POST /shoot` a `Job` for an `Answer`; `POST /stop`. */
import type { Facts } from '../types.js'

export interface Status {
  name: 'formshot'
  version: string
  pid: number
  /** Since it began. */
  seconds: number
  /** Running and waiting. */
  jobs: number
  scenes: number
  browsers: number
}

/** `png` and `video` are base64. `error` is for the caller, as a `ShotError` says it. */
export type Answer = { png: string; video?: string; facts: Facts } | { error: string }
