import type { ContentBlock, SupportDetails } from '@/api/types';
import { SUPPORT_HOURS, SUPPORT_PHONE } from '@/config/app';

/**
 * ADR-0019: the simple text format the admin writes Terms and Privacy in. No HTML.
 *
 * - Blank lines separate paragraphs; single line breaks inside a paragraph are kept.
 * - A line starting with "# " is a heading.
 * - Lines starting with "- " are bullet points; a run of them is one list.
 *
 * The admin panel's preview (apps/admin-panel/src/lib/simpleText.ts) uses the same rules.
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

/**
 * What a Terms or Privacy screen shows: the admin's text when there is one, otherwise the
 * sections (bundled, or saved before ADR-0019), each body read with the same rules.
 */
export function contentBlocks(c: Pick<ContentBlock, 'body' | 'sections'>): TextBlock[] {
  if (c.body != null && c.body.trim() !== '') return parseSimpleText(c.body);
  return c.sections.flatMap((s): TextBlock[] => [
    ...(s.heading ? [{ type: 'heading' as const, text: s.heading }] : []),
    ...parseSimpleText(s.body),
  ]);
}

/** Help & Support details to show, and whether they came from the server. */
export interface SupportView extends SupportDetails {
  fromServer: boolean;
}

/** The app's own placeholders (src/config/app.ts), for an old server or no connection. */
export const BUNDLED_SUPPORT: SupportView = {
  phone: SUPPORT_PHONE,
  hours: SUPPORT_HOURS,
  email: null,
  whatsapp: null,
  fromServer: false,
};

const clean = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

/**
 * The details from get_content('support'): the server's when it sends them (an empty field hides
 * that row), otherwise the bundled ones, so nothing visible disappears.
 */
export function supportView(block: ContentBlock | undefined): SupportView {
  const s = block?.support;
  if (!s || typeof s !== 'object') return BUNDLED_SUPPORT;
  return {
    phone: clean(s.phone),
    hours: clean(s.hours),
    email: clean(s.email),
    whatsapp: clean(s.whatsapp),
    fromServer: true,
  };
}

/** A tel: link: digits and a leading +. */
export const telUrl = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

/** A wa.me link: the digits, with India's 91 in front of a 10-digit number. */
export function whatsappUrl(number: string): string {
  const d = number.replace(/\D/g, '');
  return `https://wa.me/${d.length === 10 ? `91${d}` : d}`;
}

/** Toll-free numbers in India start with 1800. */
export const isTollFree = (phone: string) => phone.replace(/\D/g, '').startsWith('1800');
