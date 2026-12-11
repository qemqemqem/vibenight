// Every emoji a phone can send is a reaction and a vote. Its value is what the
// vote is worth to the piece's rotation weight: a phone's vote on a play is the
// value of the last emoji it sent that has one (0 = a reaction only, no vote).
export const VALUES = {
  '😍': 2,
  '🔥': 1, '❤️': 1, '👍': 1, '👏': 1, '🎉': 1, '😂': 1, '🤯': 1,
  '😱': 0, '💀': 0,
  '👎': -1.5,
};
export const REACTIONS = Object.keys(VALUES);

// A piece's all-time emoji counts as one short line: the most-sent first,
// e.g. "🔥 212 · 😂 40 · 😍 31". Empty when it has had none.
export function emojiLine(counts, max = 6) {
  return Object.entries(counts ?? {})
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([e, n]) => `${e} ${shortCount(n)}`)
    .join(' · ');
}

// 999 → "999", 1234 → "1.2k", 12345 → "12k", 1234567 → "1.2M" (rounded down, so never "1000k")
export function shortCount(n) {
  if (n < 1000) return String(n);
  if (n < 10_000) return `${Math.floor(n / 100) / 10}k`;
  if (n < 1_000_000) return `${Math.floor(n / 1000)}k`;
  if (n < 10_000_000) return `${Math.floor(n / 100_000) / 10}M`;
  return `${Math.floor(n / 1_000_000)}M`;
}
