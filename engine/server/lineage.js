// Lineage: the family tree of pieces. A piece the forge built carries
// library/<slug>/lineage.json (its parent, the wish, who wished it, its
// generation); every other piece is a root. Fitness is how the room treated a
// piece per play, the same score the rotation's shuffle weight uses, so the
// party itself is the selection pressure.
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

// Per-play score from the room: 😍 counts double, lingers help, 👎 and skips hurt.
export function fitness(stats) {
  if (!stats || !stats.plays) return null;
  const emoji = Object.values(stats.emoji ?? {}).reduce((a, b) => a + b, 0);
  return Math.round(((2 * stats.fire + stats.up + 0.5 * stats.lingers - 1.5 * stats.down - stats.skips) / stats.plays + 0.02 * emoji / stats.plays) * 100) / 100;
}

// Every piece as a node, with its parent (null for originals) and its fitness.
export function lineageGraph(libraryDir, summary) {
  const nodes = summary.filter(p => p.valid).map(p => {
    const l = readLineage(libraryDir, p.slug);
    return {
      slug: p.slug, title: p.title, author: p.author, kind: p.kind, thumb: p.thumb, version: p.version,
      hidden: p.hidden, parent: l?.parent ?? null, wish: l?.wish ?? null, wishedBy: l?.wishedBy ?? null,
      generation: l?.generation ?? 0, builtAt: l?.builtAt ?? p.updatedAt ?? null,
      plays: p.stats?.plays ?? 0, fitness: fitness(p.stats),
    };
  });
  const bySlug = new Map(nodes.map(n => [n.slug, n]));
  for (const n of nodes) if (n.parent && !bySlug.has(n.parent)) n.parent = null;   // parent deleted: a new root
  return { nodes };
}
