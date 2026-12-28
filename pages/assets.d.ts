/** What a page imports as a file: its address. */
declare module '*.bin' {
  const address: string
  export default address
}
/** As far as `formmotion.ts` uses it. It is not installed here: only the folder that a job names has it. */
declare module 'formmotion' {
  type Given = { name: string; text: string }
  type Clip = { size: [number, number]; seconds: number; fps: number }
  type ClipProgram = { clip: Clip }
  export function drawingOf(given: Given, options: { kind: (name: string) => string | undefined }): Promise<unknown>
  export function compile(drawing: unknown): { svg?: string; errors: string[]; warnings: string[] }
  export function clipProgram(given: Given): Promise<ClipProgram>
  export function framesOf(program: ClipProgram): Promise<string[]>
  export function pageOf(clip: Clip, frames: readonly string[], title?: string): string
}
