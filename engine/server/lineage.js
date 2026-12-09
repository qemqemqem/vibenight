// Lineage: the family tree of pieces. A piece the forge built carries
// library/<slug>/lineage.json (its parent, the wish, who wished it, its
// generation); every other piece is a root. Each piece's warmth is how many
// different people it brought together (warmth.js); a family's reach is everyone
// its whole branch gathered, so credit flows back to the wish that started it.
// The room still shapes what plays (the shuffle favours loved pieces), but what
// people see is who gathered and what grew, never a ranking or a loser.
import fs from 'node:fs';
import path from 'node:path';

export const LINEAGE_FILE = 'lineage.json';

export function readLineage(libraryDir, slug) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(libraryDir, slug, LINEAGE_FILE), 'utf8'));
    return {
      parent: typeof raw.parent === 'string' ? raw.parent : null,
      wish: String(raw.wish ?? '').slice(0, 200),
      wishedBy: String(raw.wishedBy ?? '').slice(0, 40),
      generation: Number.isFinite(raw.generation) ? raw.generation : 1,
      builtAt: Number(raw.builtAt) || null,
    };
  } catch { return null; }
}

export function writeLineage(pieceDir, info) {
  fs.writeFileSync(path.join(pieceDir, LINEAGE_FILE), JSON.stringify(info, null, 2) + '\n');
}

// Every piece as a node: its parent (null for originals), its warmth and its reach.
export function lineageGraph(libraryDir, summary, warmth = null) {
  const nodes = summary.filter(p => p.valid).map(p => {
    const l = readLineage(libraryDir, p.slug);
    return {
      slug: p.slug, title: p.title, author: p.author, kind: p.kind, thumb: p.thumb, version: p.version,
      hidden: p.hidden, parent: l?.parent ?? null, wish: l?.wish ?? null, wishedBy: l?.wishedBy ?? null,
      generation: l?.generation ?? 0, builtAt: l?.builtAt ?? p.updatedAt ?? null,
      plays: p.stats?.plays ?? 0,
      ...(warmth ? warmth.get(p.slug) : { people: 0, names: [], laughs: 0, lingers: 0 }),
    };
  });
  const bySlug = new Map(nodes.map(n => [n.slug, n]));
  for (const n of nodes) if (n.parent && !bySlug.has(n.parent)) n.parent = null;   // parent deleted: a new root
  // reach: everyone a piece and everything that grew from it brought together, counted once
  const kids = new Map();
  for (const n of nodes) if (n.parent) (kids.get(n.parent) ?? kids.set(n.parent, []).get(n.parent)).push(n.slug);
  const branch = slug => [slug, ...(kids.get(slug) ?? []).flatMap(branch)];
  for (const n of nodes) {
    const b = branch(n.slug);
    n.descendants = b.length - 1;
    n.reach = warmth ? warmth.reach(b) : n.people;
  }
  return { nodes };
}
