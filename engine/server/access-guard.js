// Who is on the other end of a request, for a party run through an https tunnel
// (cloudflared, Tailscale Funnel). The tunnel connects to us from this machine, so
// the socket address alone can't tell a guest on the internet from the projector:
// the forwarding headers can.
//
//   tunneled : came through a proxy or tunnel (it set a forwarding header)
//   loopback : this very machine, directly (the projector, the dev view)
//
// With a party code (PARTY_CODE), phones must carry it (the projector's QR code
// does) unless they're on this machine. The admin key, the projector and the dev
// view never work through a tunnel.
//
// The guard is on only with a party code (npm run party:secure sets one). A server
// that always sits behind a reverse proxy (the public deploy: Caddy + Cloudflare)
// has no party code, and there every request looks tunneled, so treating them that
// way would lock the projector and the host controls out.
export function netOf(req, { partyCode } = {}) {
  if (!partyCode) return { tunneled: false, loopback: false };
  const h = req.headers;
  const tunneled = !!(h['cf-connecting-ip'] || h['x-forwarded-for'] || h['x-real-ip'] || h['forwarded'] || h['tailscale-user-login']);
  const a = req.socket?.remoteAddress ?? '';
  const loopback = !tunneled && (a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1');
  return { tunneled, loopback };
}

// constant-time compare, so the code can't be guessed a character at a time
export function sameCode(a, b) {
  a = String(a ?? ''); b = String(b ?? '');
  if (!b) return false;
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return diff === 0;
}
