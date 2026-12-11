// The scribe (/transcription): the socket needs the admin key, audio reaches
// Deepgram, final lines land in the transcript file and on the page, and the
// finished transcript goes to the agent.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { createVibeServer } from '../server/server.js';
import { ScribeAgent, agentPrompt } from '../server/scribe-agent.js';

// Stands in for Deepgram's live socket: records what it's sent, and replies
// with a final line for each audio chunk.
class FakeDeepgram extends EventEmitter {
  constructor() {
    super();
    this.readyState = 0;
    this.sent = [];
    setTimeout(() => { this.readyState = 1; this.emit('open'); }, 20);
  }
  send(data) {
    this.sent.push(data);
    if (Buffer.isBuffer(data)) {
      const said = data.toString();
      this.emit('message', JSON.stringify({ type: 'Results', is_final: false, channel: { alternatives: [{ transcript: said.slice(0, 3) }] } }));
      this.emit('message', JSON.stringify({ type: 'Results', is_final: true, channel: { alternatives: [{ transcript: said }] } }));
    } else if (JSON.parse(data).type === 'CloseStream') {
      setTimeout(() => { this.readyState = 3; this.emit('close'); }, 10);
    }
  }
  terminate() { this.readyState = 3; this.emit('close'); }
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-scribe-'));
const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-lib-'));
const upstreams = [];
const agentRuns = [];
let server, urls;
before(async () => {
  server = createVibeServer({
    port: 0, piecesPort: 0, bind: '127.0.0.1', libraryDir: lib, dataDir,
    adminKey: 'secret', statsFile: null, scanMs: 600_000, repoUrl: '', log: () => {},
    scribe: {
      deepgramKey: 'dg', githubToken: 'gh',
      connect: () => { const d = new FakeDeepgram(); upstreams.push(d); return d; },
      agent: { runner: async run => { agentRuns.push(run); run.prs.push('https://github.com/x/y/pull/7'); } },
    },
  });
  urls = await server.start();
});
after(() => server.stop());

const open = (q) => new WebSocket(`ws://127.0.0.1:${urls.port}/ws/transcribe${q}`);

test('the transcription socket refuses a missing or wrong key', async () => {
  for (const q of ['', '?key=nope']) {
    const ws = open(q);
    const status = await new Promise(resolve => {
      ws.on('unexpected-response', (_req, res) => resolve(res.statusCode));
      ws.on('open', () => resolve('open'));
      ws.on('error', () => {});
    });
    assert.equal(status, 403);
  }
});

test('/api/scribe needs the admin key', async () => {
  assert.equal((await fetch(`http://127.0.0.1:${urls.port}/api/scribe`)).status, 403);
  const s = await (await fetch(`http://127.0.0.1:${urls.port}/api/scribe?key=secret`)).json();
  assert.equal(s.deepgram, true);
  assert.equal(s.agent.enabled, true);
});

test('a session relays audio, saves finals, and hands the transcript to the agent', async () => {
  const ws = open('?key=secret');
  const got = [];
  const saved = new Promise(resolve => ws.on('message', raw => {
    const m = JSON.parse(raw);
    got.push(m);
    if (m.t === 'saved') resolve(m);
  }));
  await new Promise(r => ws.on('open', r));
  ws.send(Buffer.from('make the snake game faster'));   // sent before Deepgram is open: buffered
  await new Promise(r => setTimeout(r, 60));
  ws.send(Buffer.from('and add a purple piece'));
  await new Promise(r => setTimeout(r, 30));
  ws.send(JSON.stringify({ t: 'stop' }));
  const m = await saved;

  assert.equal(m.lines, 2);
  assert.ok(got.some(x => x.t === 'interim' && x.text === 'mak'));
  assert.deepEqual(got.filter(x => x.t === 'final').map(x => x.text), ['make the snake game faster', 'and add a purple piece']);
  const up = upstreams.at(-1);
  assert.equal(JSON.parse(up.sent.at(-1)).type, 'CloseStream', 'Deepgram is asked to flush');
  const file = fs.readFileSync(path.join(dataDir, m.file), 'utf8');
  assert.match(file, /\] make the snake game faster\n.*\] and add a purple piece\n/s);

  await new Promise(r => setTimeout(r, 30));
  assert.equal(agentRuns.at(-1).transcript, 'make the snake game faster\nand add a purple piece');
  const s = await (await fetch(`http://127.0.0.1:${urls.port}/api/scribe?key=secret`)).json();
  assert.equal(s.agent.runs[0].status, 'done');
  assert.deepEqual(s.agent.runs[0].prs, ['https://github.com/x/y/pull/7']);
});

test('the agent collects PR links and tool activity from the stream', () => {
  const agent = new ScribeAgent({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'vn-sa-')), token: 't', runner: async () => {} });
  const run = { prs: [], activity: '', summary: '' };
  agent.onEvent(run, { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Agent', input: { description: 'Purple piece' } }] } });
  assert.equal(run.activity, 'subagent: Purple piece');
  agent.onEvent(run, { type: 'user', message: { content: [{ type: 'tool_result', content: 'https://github.com/qemqemqem/vibenight/pull/90\n' }] } });
  agent.onEvent(run, { type: 'result', result: 'Opened https://github.com/qemqemqem/vibenight/pull/90 and https://github.com/qemqemqem/vibenight/pull/91' });
  assert.deepEqual(run.prs, ['https://github.com/qemqemqem/vibenight/pull/90', 'https://github.com/qemqemqem/vibenight/pull/91']);
  assert.match(run.summary, /pull\/91/);
});

test('runs that were going when the server stopped are marked failed on restart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-sa-'));
  fs.mkdirSync(path.join(dir, 'scribe'));
  fs.writeFileSync(path.join(dir, 'scribe', 'runs.json'), JSON.stringify([{ id: 'a', status: 'running', transcript: 'x', prs: [], summary: '' }]));
  const agent = new ScribeAgent({ dataDir: dir, token: 't' });
  assert.equal(agent.runs[0].status, 'failed');
});

test('the agent prompt carries the transcript, the login and the worktree folder', () => {
  const p = agentPrompt({ run: { id: 's1', transcript: 'build a lava lamp' }, login: 'ada', repo: 'o/r', repoDir: '/d/repo', workDir: '/d/work', recent: '' });
  assert.match(p, /build a lava lamp/);
  assert.match(p, /author: ada/);
  assert.match(p, /git worktree add \/d\/work\//);
  assert.match(p, /at most 2 subagents/);
});
