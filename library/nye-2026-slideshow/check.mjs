// Checks slides.json: node library/nye-2026-slideshow/check.mjs
import fs from 'node:fs';

const at = f => new URL(f, import.meta.url);
const slides = JSON.parse(fs.readFileSync(at('slides.json'), 'utf8'));
const problems = [], ids = new Set(), used = new Set();
let bytes = 0;

for (const s of slides) {
  const bad = why => problems.push(`${s.id ?? '(no id)'}: ${why}`);
  for (const k of ['id', 'date', 'fact', 'source', 'photo', 'place', 'focus', 'credit']) if (!s[k]) bad(`no ${k}`);
  if (ids.has(s.id)) bad('id used twice');
  ids.add(s.id);
  if (s.fact?.length > 118) bad(`the fact is ${s.fact.length} characters; keep it to about 115`);
  if (!['tl', 'tr', 'bl', 'br'].includes(s.place)) bad('place must be tl, tr, bl or br');
  if (!(s.focus?.length === 2 && s.focus.every(n => n >= 0 && n <= 1))) bad('focus must be two numbers from 0 to 1');
  const links = [s.source].flat();
  if (links.length > 3 || !links.every(u => /^https:\/\//.test(u ?? ''))) bad('source must be a link, or a list of up to three');
  const { author, licence, licenceUrl, page } = s.credit ?? {};
  if (!author || !licence || !/^https:\/\//.test(page ?? '')) bad('credit needs author, licence and page');
  if (!/^(Public domain|CC0|CC BY(-SA)? \d\.\d)$/.test(licence ?? '')) bad(`licence "${licence}" isn't one this public repo can use`);
  if (/^CC BY/.test(licence ?? '') && !licenceUrl) bad('a CC BY photo needs licenceUrl');
  if (!s.photo || !fs.existsSync(at(s.photo))) { bad(`${s.photo} doesn't exist`); continue; }
  used.add(s.photo);
  const size = fs.statSync(at(s.photo)).size;
  bytes += size;
  if (size > 600_000) bad(`the photo is ${Math.round(size / 1000)} KB; keep it under 600`);
}
for (const f of fs.readdirSync(at('photos'))) if (!used.has(`photos/${f}`)) problems.push(`photos/${f} isn't on any slide`);

console.log(`${slides.length} slides, ${(bytes / 1e6).toFixed(1)} MB of photos`);
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log('All good');
