// Short display names for funds. The pipeline stores the result as shortName, and the web and Telegram
// headings use it. Plan and option suffixes are dropped; very long names are compacted in steps until they
// fit, so a heading stays under 40 characters.

const MAX = 40;

export function compactName(name: string | null | undefined, max: number = MAX): string {
  let s = (name || '')
    .replace(/\s*-\s*(direct|regular)\s+plan.*$/i, '')
    .replace(/\s*-\s*growth.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length <= max) return s;
  s = s.replace(/\bFund of Funds\b/i, 'FoF');
  if (s.length <= max) return s;
  s = s
    .replace(/\b(Equity|Active|Passive|Scheme|Option)\b\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  const at = cut.lastIndexOf(' ');
  return (at > 0 ? cut.slice(0, at) : s.slice(0, max)).trim();
}

export const MAX_HEADING = MAX;
