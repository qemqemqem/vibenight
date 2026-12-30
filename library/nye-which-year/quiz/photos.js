// Photos for the answers, shared by the quizzes and Liars' Ball. A piece's photos.json says who took each one:
// { "<question id>": { "credit": "Jane Doe, CC BY 4.0", "page": "https://…", "note": "optional" } }, and the picture
// is photos/<question id>.jpg. A question without one is fine.

/** Checks photos.json against the ids it may use. Throws one error that lists every problem. */
export function parsePhotos(raw, ids) {
  const problems = [];
  for (const [id, p] of Object.entries(raw)) {
    const bad = what => problems.push(`${id}: ${what}`);
    if (!ids.has(id)) bad('there’s no question with this id');
    for (const k of Object.keys(p)) if (!['credit', 'page', 'note'].includes(k)) bad(`"${k}" isn't a known key`);
    if (!p.credit || p.credit.length > 60) bad('needs "credit", who took it and its licence, up to 60 characters');
    if (!/^https:\/\//.test(p.page ?? '')) bad('needs "page", the address where the photo and its licence are');
    if ((p.note ?? '').length > 60) bad('"note" is over 60 characters');
  }
  if (problems.length) throw new Error(`photos.json:\n${problems.join('\n')}`);
  return raw;
}

export const loadPhotos = async ids => parsePhotos(await (await fetch('./photos.json')).json(), ids);

/** A print of this question's photo, already loading: { el, ready }, or null if it has none. `ready` turns true once it can be shown. */
export function makePrint(photos, id, answer) {
  const p = photos[id];
  if (!p) return null;
  const add = (to, tag, cls, text = '') => { const e = document.createElement(tag); e.className = cls; e.textContent = text; to.append(e); return e; };
  const el = document.createElement('figure'), print = { el, ready: false };
  el.className = 'print';
  const img = add(add(el, 'div', 'pic'), 'img', '');
  img.alt = '';
  img.src = `./photos/${id}.jpg`;
  img.decode().then(() => { print.ready = true; }, e => console.warn(`photo ${id} didn't load: ${e.message}`));
  const cap = add(el, 'figcaption', '');
  if (p.note) add(cap, 'span', 'about', p.note);
  add(cap, 'span', 'credit', `Photo: ${p.credit}`);
  if (answer) add(el, 'b', `answer${answer.length > 22 ? ' long' : answer.length > 15 ? ' mid' : ''}`, answer);
  return print;
}
