/**
 * What this network lets a WebRTC link through (#1187): which kinds of ICE candidates the phone
 * can gather with the table's servers. `?check` on the join page shows it without a table, and
 * the "Can't reach the table" page adds it, so someone on a strict network (eduroam) can say
 * which way is shut.
 *
 * - host: the phone's own address. Enough only when phone and table see each other.
 * - srflx: its public address, from STUN. Needs UDP out.
 * - relay: a TURN server will carry the data. `udp`, `tcp` or `tls` says how the phone reached it.
 */
import type { PeerOptions } from 'peerjs';

/** PeerJS 1.5.5's own servers, used when the link names none (its `util.defaultConfig`). */
const PEERJS_ICE: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
];

export interface ProbeResult {
  host: boolean;
  srflx: boolean;
  /** How each relay candidate reached its TURN server: `udp`, `tcp` or `tls`. */
  relay: string[];
  /** The servers it asked, without their credentials. */
  servers: string[];
}

export function iceServersOf(options: PeerOptions): RTCIceServer[] {
  const servers = (options.config as RTCConfiguration | undefined)?.iceServers;
  return servers && servers.length ? servers : PEERJS_ICE;
}

/** Gathers candidates for up to `ms` and sorts them by kind. */
export async function probe(options: PeerOptions, ms = 8000): Promise<ProbeResult> {
  const iceServers = iceServersOf(options);
  const result: ProbeResult = { host: false, srflx: false, relay: [], servers: iceServers.flatMap((s) => (Array.isArray(s.urls) ? s.urls : [s.urls])) };
  const pc = new RTCPeerConnection({ iceServers });
  pc.createDataChannel('probe');
  const done = new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, ms);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer);
        resolve();
      }
    });
  });
  pc.addEventListener('icecandidate', (event) => {
    const line = event.candidate?.candidate;
    if (!line) return;
    const type = / typ (\w+)/.exec(line)?.[1];
    if (type === 'host') result.host = true;
    if (type === 'srflx' || type === 'prflx') result.srflx = true;
    if (type === 'relay') {
      // The relay's own transport to the phone; `relayProtocol` says whether TURN went over UDP, TCP or TLS.
      const how = (event.candidate as RTCIceCandidate & { relayProtocol?: string }).relayProtocol ?? (/ udp /i.test(line) ? 'udp' : 'tcp');
      if (!result.relay.includes(how)) result.relay.push(how);
    }
  });
  await pc.setLocalDescription(await pc.createOffer());
  await done;
  pc.close();
  return result;
}

/** One line for people: what the network let through, and what that means. */
export function describe(r: ProbeResult, say: (english: string) => string): string {
  const parts = [
    `${say('Direct')}: ${r.host ? say('yes') : say('no')}`,
    `STUN: ${r.srflx ? say('yes') : say('no')}`,
    `TURN: ${r.relay.length ? r.relay.join(', ') : say('no')}`,
  ];
  const verdict = r.relay.length
    ? say('This network can reach a relay, so phones should be able to join.')
    : say('This network lets no relay through, so phones on it can’t join through the join page.');
  return `${parts.join(' · ')}. ${verdict}`;
}
