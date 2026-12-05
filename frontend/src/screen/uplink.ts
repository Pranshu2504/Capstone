/**
 * Is the camera actually reaching the try-on service? Its SDK owns the WebRTC
 * connections, so they are noted as they pass, and their own statistics read.
 * iKawn takes the camera as H.264, which not every browser can encode.
 */
type Stats = Map<string, Record<string, any>> | { forEach(fn: (s: Record<string, any>) => void): void };
interface Peer {
  connectionState?: string;
  getStats(): Promise<Stats>;
}

const peers = new Set<Peer>();

export function watchPeers(scope: { RTCPeerConnection?: unknown } = globalThis): void {
  const proto = (scope.RTCPeerConnection as { prototype?: Record<string, any> } | undefined)?.prototype;
  if (!proto?.setLocalDescription || proto.zoraWatched) return;
  const original = proto.setLocalDescription;
  proto.zoraWatched = true;
  proto.setLocalDescription = function (this: Peer, ...args: unknown[]) {
    peers.add(this);
    return original.apply(this, args);
  };
}

/** Whether this browser says it can send H.264. */
export function h264Support(scope: { RTCRtpSender?: any } = globalThis as never): 'yes' | 'no' | 'unknown' {
  const codecs: { mimeType: string }[] | undefined = scope.RTCRtpSender?.getCapabilities?.('video')?.codecs;
  if (!codecs) return 'unknown';
  return codecs.some((c) => /h264/i.test(c.mimeType)) ? 'yes' : 'no';
}

/** One line on the video going out and coming back over the live connections. */
export async function uplinkReport(): Promise<string> {
  const lines: string[] = [];
  for (const peer of peers) {
    if (peer.connectionState === 'closed') {
      peers.delete(peer);
      continue;
    }
    try {
      const all: Record<string, any>[] = [];
      (await peer.getStats()).forEach((s: Record<string, any>) => all.push(s));
      const codec = (id: string) => all.find((s) => s.id === id)?.mimeType ?? '?';
      for (const s of all) {
        if ((s.kind ?? s.mediaType) !== 'video') continue;
        if (s.type === 'outbound-rtp') lines.push(`sent ${codec(s.codecId)} frames=${s.framesEncoded ?? '?'} packets=${s.packetsSent ?? '?'}`);
        if (s.type === 'inbound-rtp') lines.push(`received frames=${s.framesDecoded ?? '?'} packets=${s.packetsReceived ?? '?'}`);
      }
    } catch {
      lines.push('statistics unavailable');
    }
  }
  return lines.length ? lines.join('; ') : 'no video on any connection';
}
