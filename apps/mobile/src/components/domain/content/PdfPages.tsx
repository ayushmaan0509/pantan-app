import { type ComponentRef, Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { type LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';

import type { PdfDocument, ProductKind } from '@/api';
import { ProductIcon } from '@/components/illustrations';
import { Txt } from '@/components/ui';
import { colors } from '@/theme';

/*
 * The mock PDF pages, rendered as native views that match the HTML (build spec §9.6 #55, §13.7),
 * plus the in-document text search: highlight every match (yellow), the current one orange.
 * Phase 2 swaps these views for react-native-pdf and searches its text layer instead.
 */

export type ViewRef = ComponentRef<typeof View>;

/** Searchable text runs in reading order: cover title, features, table cells. */
export type Field = { key: string; text: string };

export function docFields(doc: PdfDocument): Field[] {
  return [
    { key: 'title', text: doc.coverTitle },
    ...doc.features.map((f, i) => ({ key: `f${i}`, text: f })),
    ...doc.rows.flatMap((r, i) => [
      { key: `r${i}a`, text: r.product },
      { key: `r${i}b`, text: r.rating },
      { key: `r${i}c`, text: r.code },
    ]),
  ];
}

function countIn(text: string, q: string) {
  if (!q) return 0;
  const low = text.toLowerCase();
  let n = 0;
  for (let i = low.indexOf(q); i >= 0; i = low.indexOf(q, i + q.length)) n += 1;
  return n;
}

export type Hits = {
  total: number;
  /** Global index of each field's first match. */
  first: Record<string, number>;
  /** Field key of every match, by global index. */
  fieldOf: string[];
};

/** Case-insensitive search over the fields (the HTML's algorithm, non-overlapping). */
export function findHits(fields: Field[], q: string): Hits {
  const first: Record<string, number> = {};
  const fieldOf: string[] = [];
  for (const f of fields) {
    first[f.key] = fieldOf.length;
    const n = countIn(f.text, q);
    for (let k = 0; k < n; k += 1) fieldOf.push(f.key);
  }
  return { total: fieldOf.length, first, fieldOf };
}

/** Text with highlighted matches; `start` is this field's first global match index. */
function Hl({ text, q, start, cur }: { text: string; q: string; start: number; cur: number }) {
  if (!q) return <>{text}</>;
  const low = text.toLowerCase();
  const parts: ReactNode[] = [];
  let i = 0;
  let n = start;
  for (let j = low.indexOf(q); j >= 0; j = low.indexOf(q, i)) {
    if (j > i) parts.push(text.slice(i, j));
    const isCur = n === cur;
    parts.push(
      <Text key={j} style={isCur ? styles.hitCur : styles.hit}>
        {text.slice(j, j + q.length)}
      </Text>,
    );
    n += 1;
    i = j + q.length;
  }
  if (i < text.length) parts.push(text.slice(i));
  return (
    <>
      {parts.map((p, k) => (
        <Fragment key={k}>{p}</Fragment>
      ))}
    </>
  );
}

const THUMBS_CATALOGUE: ProductKind[] = ['switch', 'mcb', 'fan'];

type Props = {
  doc: PdfDocument;
  width: number;
  /** Lower-cased, trimmed query ('' = no search). */
  q: string;
  cur: number;
  hits: Hits;
  /** Ref callback per searchable field, for scrolling the current match into view. */
  fieldRef: (key: string) => (r: ViewRef | null) => void;
  onPageLayout: (page: number, y: number) => void;
};

export function PdfPages({ doc, width, q, cur, hits, fieldRef, onPageLayout }: Props) {
  const { t } = useTranslation('content');
  const thumbs = doc.isCatalogue ? THUMBS_CATALOGUE : [doc.kind, doc.kind, doc.kind];
  const hl = (key: string, text: string) => <Hl text={text} q={q} start={hits.first[key] ?? 0} cur={cur} />;
  const layout = (page: number) => (e: LayoutChangeEvent) => onPageLayout(page, e.nativeEvent.layout.y);

  return (
    <>
      <View
        style={[styles.page, styles.page1, { width }]}
        onLayout={layout(1)}
        accessibilityLabel={t('pdf.pageLabel', { page: 1 })}
      >
        <View style={styles.cover}>
          <Txt s={15} w={800} ls={0.02} c={colors.white}>
            {t('pdf.brand')}
          </Txt>
          <View style={styles.coverTitle}>
            <Txt s={11} w={700} ls={0.12} c={colors.white} style={styles.eyebrow}>
              {doc.eyebrow}
            </Txt>
            <View ref={fieldRef('title')} style={styles.coverTitleText}>
              <Txt s={24} w={800} lh={1.1} c={colors.white}>
                {hl('title', doc.coverTitle)}
              </Txt>
            </View>
          </View>
          <View style={styles.productTile}>
            <ProductIcon kind={doc.kind} size={96} />
          </View>
        </View>
        <View style={styles.body}>
          <Txt s={13} w={800}>
            {t('pdf.keyFeatures')}
          </Txt>
          <View style={styles.features}>
            {doc.features.map((f, i) => (
              <View key={i} ref={fieldRef(`f${i}`)}>
                <Txt s={12} lh={1.4} c={PDF_TEXT}>
                  {'• '}
                  {hl(`f${i}`, f)}
                </Txt>
              </View>
            ))}
          </View>
          <View style={styles.thumbs}>
            {thumbs.map((k, i) => (
              <View key={i} style={styles.thumb}>
                <ProductIcon kind={k} size={50} />
              </View>
            ))}
          </View>
        </View>
      </View>

      <View
        style={[styles.page, styles.page2, { width }]}
        onLayout={layout(2)}
        accessibilityLabel={t('pdf.pageLabel', { page: 2 })}
      >
        <Txt s={13} w={800}>
          {t('pdf.rangeCodes')}
        </Txt>
        <View style={[styles.tr, styles.th]}>
          {[t('pdf.colProduct'), t('pdf.colRating'), t('pdf.colCode')].map((h, i) => (
            <Txt key={h} s={10} w={800} ls={0.06} c={colors.ink2} style={i === 0 ? styles.c1 : styles.c2}>
              {h}
            </Txt>
          ))}
        </View>
        {doc.rows.map((r, i) => (
          <View key={i} style={[styles.tr, styles.td]}>
            <View ref={fieldRef(`r${i}a`)} style={styles.c1}>
              <Txt s={11} w={700}>
                {hl(`r${i}a`, r.product)}
              </Txt>
            </View>
            <View ref={fieldRef(`r${i}b`)} style={styles.c2}>
              <Txt s={11} c={PDF_TEXT}>
                {hl(`r${i}b`, r.rating)}
              </Txt>
            </View>
            <View ref={fieldRef(`r${i}c`)} style={styles.c2}>
              <Txt s={11} c={PDF_TEXT}>
                {hl(`r${i}c`, r.code)}
              </Txt>
            </View>
          </View>
        ))}
        <Txt s={10} c={colors.ink2} style={styles.pageNo}>
          {t('pdf.pageOf', { page: 2, total: doc.pages })}
        </Txt>
      </View>
    </>
  );
}

const PDF_TEXT = '#3F3B37';
const PAGE_SHADOW = '0 10px 30px rgba(0,0,0,0.35)';

const styles = StyleSheet.create({
  page: { backgroundColor: colors.white, borderRadius: 6, boxShadow: PAGE_SHADOW },
  page1: { height: 466, overflow: 'hidden' },
  page2: { padding: 18, gap: 6 },
  cover: { height: 150, backgroundColor: colors.red, padding: 18, justifyContent: 'space-between', zIndex: 1 },
  coverTitle: { gap: 2 },
  eyebrow: { opacity: 0.9 },
  coverTitleText: { maxWidth: 190 },
  productTile: {
    position: 'absolute',
    right: 12,
    bottom: -40,
    width: 110,
    height: 110,
    borderRadius: 20,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 6px 18px rgba(0,0,0,0.18)',
  },
  body: { paddingTop: 52, paddingHorizontal: 18, paddingBottom: 18, gap: 10 },
  features: { gap: 6 },
  thumbs: { flexDirection: 'row', gap: 6, marginTop: 6 },
  thumb: {
    flex: 1,
    height: 64,
    borderRadius: 8,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tr: { flexDirection: 'row', gap: 6 },
  th: { paddingVertical: 6, borderBottomWidth: 1.5, borderBottomColor: colors.ink },
  td: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#EEE9E3' },
  c1: { flex: 1.6, minWidth: 0 },
  c2: { flex: 1, minWidth: 0 },
  pageNo: { marginTop: 8, alignSelf: 'flex-end' },
  hit: { backgroundColor: colors.highlight },
  hitCur: { backgroundColor: colors.highlightCurrent, color: colors.ink },
});
