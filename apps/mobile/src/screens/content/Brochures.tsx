import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import type { Brochure } from '@/api';
import { go } from '@/app/navigation/nav';
import { ContentError, PausedCard } from '@/components/domain/content/ContentStates';
import { sizeMb } from '@/components/domain/content/format';
import {
  openUploadedPdf,
  progressLabel,
  uploadedPdf,
  useUploadedPdf,
} from '@/components/domain/content/pdfFiles';
import { Icon } from '@/components/icons';
import { ProductIcon } from '@/components/illustrations';
import { TopBar } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import { Skeleton, Txt } from '@/components/ui';
import { useBrochures, useFeature } from '@/hooks/api';
import { colors } from '@/theme';

const ALL = '__all__';

/** Product brochures with category filter chips (build spec §9.6 #58). Reached from Downloads. */
export function Brochures() {
  const { t } = useTranslation('content');
  // The `catalogue` switch pauses the PDFs too (ADR-0012 §4); then nothing is fetched.
  const on = useFeature('catalogue');
  if (!on) {
    return (
      <Screen inTabs header={<TopBar title={t('brochures.title')} />}>
        <PausedCard area="catalogue" />
      </Screen>
    );
  }
  return <BrochuresBody />;
}

function BrochuresBody() {
  const { t } = useTranslation('content');
  const q = useBrochures();
  const [filter, setFilter] = useState(ALL);

  const chips = useMemo(
    () => [
      { value: ALL, label: t('brochures.all') },
      ...[...new Set((q.data ?? []).map((b) => b.category))].map((c) => ({ value: c, label: c })),
    ],
    [q.data, t],
  );
  const shown = (q.data ?? []).filter((b) => filter === ALL || b.category === filter);
  const firstId = q.data?.[0]?.id;

  return (
    <Screen
      inTabs
      header={
        <>
          <TopBar title={t('brochures.title')} />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipsScroll}
            contentContainerStyle={styles.chips}
            accessibilityRole="tablist"
            accessibilityLabel={t('brochures.filter')}
          >
            {q.isPending
              ? [56, 100, 76, 72].map((w, i) => <Skeleton key={i} width={w} height={44} radius={22} />)
              : chips.map((c) => {
                  const on = c.value === filter;
                  return (
                    <Pressable
                      key={c.value}
                      onPress={() => setFilter(c.value)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      style={[styles.chip, on && styles.chipOn]}
                    >
                      <Txt s={15} w={700} c={on ? colors.white : colors.ink}>
                        {c.label}
                      </Txt>
                    </Pressable>
                  );
                })}
          </ScrollView>
        </>
      }
      contentStyle={styles.content}
    >
      <View style={styles.list}>
        {q.isPending ? (
          Array.from({ length: 4 }, (_, i) => (
            <View key={i} style={styles.card}>
              <Skeleton width={76} height={100} radius={10} />
              <View style={styles.text}>
                <Skeleton width={70} height={13} radius={5} />
                <Skeleton width="85%" height={18} radius={5} />
                <Skeleton width="60%" height={13} radius={5} />
              </View>
            </View>
          ))
        ) : q.isError ? (
          <ContentError error={q.error} onRetry={() => void q.refetch()} area="catalogue" />
        ) : (
          shown.map((b) => (
            <View key={b.id} style={styles.card}>
              <View style={styles.cover}>
                <View style={[styles.coverStrip, { backgroundColor: b.id === firstId ? colors.red : colors.ink }]}>
                  <Txt s={10} w={800} c={colors.white}>
                    {t('brochures.coverBrand')}
                  </Txt>
                </View>
                <View style={styles.coverBody}>
                  <ProductIcon kind={b.kind} size={56} />
                </View>
              </View>
              <View style={styles.text}>
                <Txt s={13} w={700} c={colors.ink2}>
                  {b.category}
                </Txt>
                <Txt s={17} w={700} lh={1.25}>
                  {b.title}
                </Txt>
                <Txt s={13} c={colors.ink2}>
                  {t('brochures.meta', { pages: b.pages, size: sizeMb(b.sizeMb) })}
                </Txt>
                <ViewLink brochure={b} />
              </View>
            </View>
          ))
        )}
      </View>
    </Screen>
  );
}

/**
 * "View Brochure". An uploaded brochure (ADR-0012 §2) downloads once, with its progress shown
 * here, and opens in the phone's PDF app; without an upload, the in-app viewer opens as before.
 */
function ViewLink({ brochure: b }: { brochure: Brochure }) {
  const { t } = useTranslation('content');
  const upload = uploadedPdf(b.docId, b);
  const pdf = useUploadedPdf(upload);
  const [opening, setOpening] = useState(false);
  const busy = opening || pdf.downloading;
  const view = async () => {
    if (!upload) return go('PdfViewer', { id: b.docId });
    if (busy) return;
    setOpening(true);
    try {
      await openUploadedPdf(upload, b.title);
    } finally {
      setOpening(false);
    }
  };
  return (
    <Pressable
      onPress={() => void view()}
      disabled={busy}
      accessibilityRole="link"
      accessibilityLabel={`${t('brochures.view')}, ${b.title}`}
      accessibilityState={{ busy }}
      style={({ pressed }) => [styles.view, pressed && styles.pressed]}
    >
      <Txt s={15} w={800} c={colors.red} accessibilityLiveRegion="polite">
        {pdf.downloading ? progressLabel(pdf.progress) : t('brochures.view')}
      </Txt>
      {busy ? (
        <ActivityIndicator size="small" color={colors.red} />
      ) : (
        <Icon name="arrowRight" size={18} color={colors.red} strokeWidth={2.4} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 0, paddingTop: 0, gap: 0, paddingBottom: 20 },
  pressed: { opacity: 0.7 },
  chipsScroll: { flexGrow: 0 },
  chips: { gap: 8, paddingTop: 14, paddingBottom: 12, paddingHorizontal: 20 },
  chip: {
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  list: { paddingHorizontal: 20, gap: 10 },
  card: {
    flexDirection: 'row',
    gap: 14,
    padding: 12,
    borderRadius: 20,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  cover: {
    width: 76,
    height: 100,
    borderRadius: 10,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: 'hidden',
  },
  coverStrip: { height: 26, justifyContent: 'center', paddingHorizontal: 8 },
  coverBody: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0, gap: 3 },
  view: { marginTop: 'auto', alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 40 },
});
