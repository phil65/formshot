/** The browser takes a canvas its drawing away when there are too many, or the driver fails: then it stays empty. */
export function assertAlive(gl: WebGLRenderingContext | WebGL2RenderingContext): void {
  if (gl.isContextLost())
    throw new RangeError('The graphics card has dropped this scene; the next try builds it again.')
}
