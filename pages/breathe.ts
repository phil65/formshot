/** Lets go for a moment, so that whoever wants long work ended is heard. A timer would take four milliseconds. */
export const breathe = (): Promise<void> =>
  new Promise((done) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => done()
    port2.postMessage(0)
  })
