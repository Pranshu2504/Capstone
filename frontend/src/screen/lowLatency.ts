/**
 * A browser holds incoming WebRTC video back for a moment to smooth over network
 * jitter. A mirror should show the dressed picture as soon as it can, so ask for
 * the shortest hold. The try-on SDK owns the connection and exposes only the
 * stream, so the request is made where every connection passes: when it is
 * given the other side's description.
 */
interface Receiver {
  /** Standard, in milliseconds. */
  jitterBufferTarget?: number | null;
  /** Older Chrome, in seconds. */
  playoutDelayHint?: number | null;
  track?: { kind?: string };
}

export function preferLiveVideo(scope: { RTCPeerConnection?: unknown } = globalThis): void {
  const proto = (scope.RTCPeerConnection as { prototype?: Record<string, any> } | undefined)?.prototype;
  if (!proto?.setRemoteDescription || proto.zoraLive) return;
  const original = proto.setRemoteDescription;
  proto.zoraLive = true;
  proto.setRemoteDescription = function (this: { getReceivers?: () => Receiver[] }, ...args: unknown[]) {
    return Promise.resolve(original.apply(this, args)).then((result) => {
      for (const r of this.getReceivers?.() ?? []) {
        if (r.track?.kind !== 'video') continue;
        try {
          if ('jitterBufferTarget' in r) r.jitterBufferTarget = 0;
          if ('playoutDelayHint' in r) r.playoutDelayHint = 0;
        } catch {
          // A browser that refuses the value keeps its own buffering.
        }
      }
      return result;
    });
  };
}
