import type { ContentBlock } from '@/api/types';

import {
  BUNDLED_SUPPORT,
  contentBlocks,
  isTollFree,
  parseSimpleText,
  supportView,
  telUrl,
  whatsappUrl,
} from '../simpleText';

describe('parseSimpleText (ADR-0019)', () => {
  it('reads headings, paragraphs and bullet lists', () => {
    const text = [
      '# Who can join',
      'Electricians and dealers.',
      'Second line.',
      '',
      '',
      'Another paragraph.',
      '- one',
      '- two',
      'After the list.',
      '# Changes',
      '- only',
    ].join('\r\n');
    expect(parseSimpleText(text)).toEqual([
      { type: 'heading', text: 'Who can join' },
      { type: 'paragraph', text: 'Electricians and dealers.\nSecond line.' },
      { type: 'paragraph', text: 'Another paragraph.' },
      { type: 'bullets', items: ['one', 'two'] },
      { type: 'paragraph', text: 'After the list.' },
      { type: 'heading', text: 'Changes' },
      { type: 'bullets', items: ['only'] },
    ]);
  });

  it('treats "#" and "-" without a space as plain text, and ignores empty headings', () => {
    expect(parseSimpleText('#hashtag\n-5 points\n# \n')).toEqual([
      { type: 'paragraph', text: '#hashtag\n-5 points' },
    ]);
    expect(parseSimpleText('')).toEqual([]);
  });

  it('uses the admin text when there is one, otherwise the sections', () => {
    expect(contentBlocks({ body: '# A\nB', sections: [{ heading: 'X', body: 'Y' }] })).toEqual([
      { type: 'heading', text: 'A' },
      { type: 'paragraph', text: 'B' },
    ]);
    expect(contentBlocks({ sections: [{ heading: 'X', body: 'Y\n\n- z' }, { body: 'W' }] })).toEqual([
      { type: 'heading', text: 'X' },
      { type: 'paragraph', text: 'Y' },
      { type: 'bullets', items: ['z'] },
      { type: 'paragraph', text: 'W' },
    ]);
  });
});

describe('supportView (ADR-0019)', () => {
  const block = (support?: ContentBlock['support']): ContentBlock => ({
    key: 'support',
    title: 'Help & Support',
    isSample: false,
    sections: [],
    ...(support ? { support } : {}),
  });

  it('falls back to the bundled details with no block, or a block from an older server', () => {
    expect(supportView(undefined)).toEqual(BUNDLED_SUPPORT);
    expect(supportView(block())).toEqual(BUNDLED_SUPPORT);
    expect(BUNDLED_SUPPORT.phone).toBeTruthy();
  });

  it("uses the server's details, and an empty field hides that row", () => {
    expect(
      supportView(block({ phone: ' 98300 12345 ', hours: '', email: 'help@pantan.in', whatsapp: null })),
    ).toEqual({ phone: '98300 12345', hours: null, email: 'help@pantan.in', whatsapp: null, fromServer: true });
  });

  it('builds links', () => {
    expect(telUrl('+91 98300-12345')).toBe('tel:+919830012345');
    expect(whatsappUrl('98300 12345')).toBe('https://wa.me/919830012345');
    expect(whatsappUrl('+44 7700 900123')).toBe('https://wa.me/447700900123');
    expect(isTollFree('1800-123-4567')).toBe(true);
    expect(isTollFree('033 4000 1234')).toBe(false);
  });
});
