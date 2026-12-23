/**
 * ADR-0019: the simple text format of Terms and Privacy, for the Content page's live preview.
 * The same rules as the app (apps/mobile/src/utils/simpleText.ts):
 *
 * - Blank lines separate paragraphs; single line breaks inside a paragraph are kept.
 * - A line starting with "# " is a heading.
 * - Lines starting with "- " are bullet points; a run of them is one list.
 */
export type TextBlock =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'bullets'; items: string[] };

export function parseSimpleText(text: string): TextBlock[] {
  const out: TextBlock[] = [];
  let para: string[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (para.length) out.push({ type: 'paragraph', text: para.join('\n') });
    if (bullets.length) out.push({ type: 'bullets', items: bullets });
    para = [];
    bullets = [];
  };
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    if (line.trim() === '') {
      flush();
    } else if (raw.startsWith('# ')) {
      flush();
      const heading = line.slice(2).trim();
      if (heading) out.push({ type: 'heading', text: heading });
    } else if (raw.startsWith('- ')) {
      if (para.length) flush();
      const item = line.slice(2).trim();
      if (item) bullets.push(item);
    } else {
      if (bullets.length) flush();
      para.push(line.trim());
    }
  }
  flush();
  return out;
}

/** The server's checks (supabase/CONTRACT-0019.md), so mistakes show before saving. */
export const LIMITS = {
  body: 50_000,
  hours: 60,
  question: 200,
  answer: 2_000,
  faqs: 50,
} as const;

export function phoneError(v: string): string | undefined {
  const t = v.trim();
  if (!t) return undefined;
  return /^[0-9 +-]{6,20}$/.test(t) ? undefined : 'Use 6 to 20 characters: digits, spaces, + and - only.';
}

export function emailError(v: string): string | undefined {
  const t = v.trim();
  if (!t) return undefined;
  return t.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t) ? undefined : 'Enter a valid email address.';
}

export function hoursError(v: string): string | undefined {
  return v.trim().length > LIMITS.hours ? `Use at most ${LIMITS.hours} characters.` : undefined;
}

/** Toll-free numbers in India start with 1800; the app adds "· Toll free" to those. */
export const isTollFree = (phone: string) => phone.replace(/\D/g, '').startsWith('1800');
