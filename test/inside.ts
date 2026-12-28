import { ALL_FORMATS, BufferSource, EncodedPacketSink, Input } from 'mediabunny'

/** What a program that plays a video would find in it, without decoding. */
export async function inside(video: Uint8Array) {
  const input = new Input({ source: new BufferSource(video), formats: ALL_FORMATS })
  const track = (await input.getPrimaryVideoTrack())!
  const frames: { at: number; bytes: string }[] = []
  for await (const packet of new EncodedPacketSink(track).packets())
    frames.push({ at: packet.timestamp, bytes: Buffer.from(packet.data).toString('base64') })
  return {
    ...{ codec: await track.getCodec(), width: await track.getCodedWidth(), height: await track.getCodedHeight() },
    frames,
  }
}
