// A table in the style of the switch: heading lines, a line of dashes, then the rows.
export const table = (heads, rows) => {
  const w = heads[0].map((_, i) => Math.max(...[...heads, ...rows].map(r => String(r[i]).length)));
  const line = r => r.map((c, i) => String(c).padEnd(w[i])).join('  ').trimEnd();
  return [...heads.map(line), w.map(n => '-'.repeat(n)).join('  '), ...rows.map(line)].join('\n');
};
