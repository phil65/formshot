/** Resolves when the text has left this process: `process.exit` throws away what a slow reader has not taken yet. */
export const say = (text: string, stream: NodeJS.WriteStream = process.stdout): Promise<void> =>
  // An error means that nobody reads any more.
  new Promise((done) => stream.write(text, () => done()))
