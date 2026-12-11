// The scribe: live voice transcription for the host (/transcription).
//
//   browser mic ──webm/opus──► /ws/transcribe ──► Deepgram live (nova-3)
//        ▲                          │
//        └──── interim + final ─────┤ finals appended to .data/transcripts/<session>.md
//                                   ▼ on stop: the whole session goes to the agent (scribe-agent.js)
//
// - Host only: the socket needs the admin key, so strangers can't spend Deepgram
//   credit or start agents.
// - The Deepgram key stays on the server; the browser only ever talks to us.
// - One socket = one session. The page closes it when transcription turns off;
//   we then ask Deepgram to flush (CloseStream) so the last words aren't lost.
import fs from 'node:fs';
import path from 'node:path';
import WebSocket, { WebSocketServer } from 'ws';
import { sameCode } from './access-guard.js';

const DEEPGRAM_URL = 'wss://api.deepgram.com/v1/listen?' + new URLSearchParams({
  model: 'nova-3',
  smart_format: 'true',
  interim_results: 'true',
  endpointing: '300',
  utterance_end_ms: '1000',
}).toString();
const MAX_SESSION_MS = 5 * 60_000;   // the page turns itself off after ~90 s; this is the server's backstop
const FLUSH_WAIT_MS = 4000;

// Opens the upstream socket. Tests pass their own.
export function connectDeepgram(key) {
  return new WebSocket(DEEPGRAM_URL, { headers: { Authorization: `Token ${key}` } });
}

export class Scribe {
  constructor({ adminKey, deepgramKey, dataDir, agent = null, connect = connectDeepgram, log = console.log }) {
    this.adminKey = adminKey;
    this.deepgramKey = deepgramKey;
    this.dir = path.join(dataDir, 'transcripts');
    this.agent = agent;
    this.connect = connect;
    this.log = log;
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
    this.live = 0;
  }

  handleUpgrade(req, socket, head) {
    const url = new URL(req.url, 'http://x');
    let sameOrigin = req.headers.origin === undefined;
    try { sameOrigin ||= new URL(req.headers.origin).host === req.headers.host; } catch { /* bad origin */ }
    if (!sameOrigin || !sameCode(url.searchParams.get('key'), this.adminKey)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      return socket.destroy();
    }
    this.wss.handleUpgrade(req, socket, head, ws => this.session(ws));
  }

  session(ws) {
    const send = m => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
    if (!this.deepgramKey) {
      send({ t: 'error', text: 'No DEEPGRAM_API_KEY on the server' });
      return ws.close();
    }
    const id = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const file = path.join(this.dir, `${id}.md`);
    fs.mkdirSync(this.dir, { recursive: true });
    fs.appendFileSync(file, `# Transcript ${id}\n\n`);
    const lines = [];
    let ended = false, upstreamOpen = false;
    const pending = [];   // audio that arrives before Deepgram's socket is open
    this.live++;
    this.log(`scribe: session ${id} started`);

    const dg = this.connect(this.deepgramKey);
    dg.on('open', () => {
      upstreamOpen = true;
      for (const b of pending.splice(0)) dg.send(b);
      send({ t: 'listening', id });
    });
    dg.on('message', raw => {
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (m.type !== 'Results') return;
      const text = m.channel?.alternatives?.[0]?.transcript?.trim() ?? '';
      if (!text) return;
      if (m.is_final) {
        const stamp = new Date().toISOString().slice(11, 19);
        lines.push(text);
        fs.appendFileSync(file, `[${stamp}] ${text}\n`);
        send({ t: 'final', text });
      } else {
        send({ t: 'interim', text });
      }
    });
    dg.on('error', e => { this.log(`scribe: deepgram error: ${e.message}`); send({ t: 'error', text: `Deepgram: ${e.message}` }); });
    dg.on('close', () => finish());

    const backstop = setTimeout(() => stop(), MAX_SESSION_MS);
    let flushTimer = null;
    const stop = () => {
      if (flushTimer) return;
      if (upstreamOpen && dg.readyState === WebSocket.OPEN) dg.send(JSON.stringify({ type: 'CloseStream' }));
      flushTimer = setTimeout(() => { try { dg.terminate(); } catch { /* gone */ } finish(); }, FLUSH_WAIT_MS);
    };
    const finish = () => {
      if (ended) return;
      ended = true;
      this.live--;
      clearTimeout(backstop);
      clearTimeout(flushTimer);
      const text = lines.join('\n');
      this.log(`scribe: session ${id} ended, ${lines.length} lines`);
      const run = text && this.agent ? this.agent.enqueue({ session: id, transcript: text }) : null;
      send({ t: 'saved', id, file: path.relative(path.dirname(this.dir), file), lines: lines.length, run: run?.id ?? null });
      ws.close();
    };

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        if (ended || flushTimer) return;
        if (upstreamOpen) dg.send(data);
        else pending.push(data);
        return;
      }
      let m;
      try { m = JSON.parse(data); } catch { return; }
      if (m.t === 'stop') stop();
    });
    ws.on('close', () => stop());
  }

  status() {
    return { deepgram: !!this.deepgramKey, live: this.live, agent: this.agent?.status() ?? null };
  }
}
