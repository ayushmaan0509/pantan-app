import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import type { DownloadDoc } from '@/api';
import { go } from '@/app/navigation/nav';
import { ContentError, isFeatureOff, isGone, PausedCard } from '@/components/domain/content/ContentStates';
import { ddMon, sizeMb } from '@/components/domain/content/format';
import {
  downloadPdf,
  downloadUploadedPdf,
  progressLabel,
  sharePdf,
  shareUploadedPdf,
  uploadedPdf,
  type UploadedPdf,
  useBusy,
  useIsDownloaded,
  useUploadedPdf,
} from '@/components/domain/content/pdfFiles';
import { Icon } from '@/components/icons';
import { TopBar } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import { Skeleton, Txt } from '@/components/ui';
import { fetchDocument, refreshAppConfig, useCachedDocument, useDownloads, useFeature } from '@/hooks/api';
import { toast } from '@/store/ui';
import { colors } from '@/theme';

/** Documents shared by Pantan (build spec §9.6 #71). Download state persists in prefs. */
export function Downloads() {
  const { t } = useTranslation('content');
  // The `catalogue` switch pauses the PDFs (ADR-0012 §4); then nothing is fetched.
  const on = useFeature('catalogue');
  if (!on) {
    return (
      <Screen inTabs header={<TopBar title={t('downloads.title')} />} contentStyle={styles.content}>
        <PausedCard area="catalogue" />
      </Screen>
    );
  }
  return <DownloadsBody />;
}

function DownloadsBody() {
  const { t } = useTranslation('content');
  const q = useDownloads();

  return (
    <Screen
      inTabs
      header={
        <TopBar
          title={t('downloads.title')}
          right={
            <Pressable
              onPress={() => go('Brochures')}
              accessibilityRole="link"
              style={({ pressed }) => [styles.headerLink, pressed && styles.pressed]}
            >
              <Txt s={15} w={700} c={colors.white}>
                {t('downloads.allBrochures')}
              </Txt>
            </Pressable>
          }
        />
      }
      contentStyle={styles.content}
    >
      <Txt s={15} lh={1.5} c={colors.ink2}>
        {t('downloads.intro')}
      </Txt>
      {q.isPending ? (
        Array.from({ length: 4 }, (_, i) => (
          <View key={i} style={styles.card}>
            <View style={styles.top}>
              <Skeleton width={48} height={56} radius={10} />
              <View style={styles.text}>
                <Skeleton width="80%" height={17} radius={5} />
                <Skeleton width="45%" height={13} radius={5} />
              </View>
            </View>
            <Skeleton height={44} radius={12} />
          </View>
        ))
      ) : q.isError ? (
        <ContentError error={q.error} onRetry={() => void q.refetch()} area="catalogue" />
      ) : (
        q.data.map((d) => <DownloadCard key={d.id} doc={d} />)
      )}
    </Screen>
  );
}

function DownloadCard({ doc }: { doc: DownloadDoc }) {
  const { t } = useTranslation('content');
  // Pantan's uploaded PDF for this row (ADR-0012 §2), known once its document has been read.
  const cached = useCachedDocument(doc.docId).data;
  const upload = uploadedPdf(cached?.id, cached);
  const pdf = useUploadedPdf(upload);
  const sampleDownloaded = useIsDownloaded(doc.assetKey);
  const downloaded = upload ? pdf.downloaded : sampleDownloaded;
  const [busy, run] = useBusy<'download' | 'share'>();

  /**
   * The upload behind this row, if any. Reads the document only when a button is tapped, not
   * per row on opening the screen, and always through fetchDocument (cached for 5 minutes), so a
   * new version Pantan uploaded is picked up instead of the old file's link. A removed document
   * falls back to the bundled sample. When it can't be read (no network, busy), the last known
   * upload is used, else the bundled sample, as before uploads existed. Paused: the flags are
   * re-read so the screen shows it.
   */
  const resolveUpload = async (): Promise<UploadedPdf | null> => {
    if (!doc.docId) return null;
    try {
      const d = await fetchDocument(doc.docId);
      return uploadedPdf(d.id, d);
    } catch (e) {
      if (isGone(e)) {
        if (doc.assetKey) return null;
        throw e;
      }
      if (isFeatureOff(e)) {
        void refreshAppConfig();
        throw e;
      }
      if (upload) return upload;
      if (doc.assetKey) return null;
      throw e;
    }
  };

  const share = () =>
    run('share', async () => {
      let u: UploadedPdf | null;
      try {
        u = await resolveUpload();
      } catch {
        toast(t('custom:pdf.downloadFailed'));
        return;
      }
      if (u) {
        await shareUploadedPdf(u, doc.title);
        return;
      }
      try {
        if ((await sharePdf(doc.assetKey, doc.title)) === 'unavailable') toast(t('files.shareUnavailable'));
      } catch {
        toast(t('files.shareFailed'));
      }
    });
  const download = () =>
    run('download', async () => {
      try {
        const u = await resolveUpload();
        if (u) await downloadUploadedPdf(u);
        else await downloadPdf(doc.assetKey);
        toast(t('files.downloaded'));
      } catch {
        toast(t('files.downloadFailed'));
      }
    });
  // Open / tapping the row: the in-app viewer (ADR-0017), which reads the latest version and
  // draws the copy on the phone when there is one; without a document, the share sheet.
  const view = () => (doc.docId ? go('PdfViewer', { id: doc.docId }) : undefined);
  const open = () => {
    if (doc.docId) view();
    else void share();
  };

  return (
    <View style={styles.card}>
      <Pressable
        onPress={view}
        disabled={!doc.docId}
        accessibilityRole="link"
        accessibilityLabel={`${t('downloads.view')}, ${doc.title}`}
        style={({ pressed }) => [styles.top, pressed && styles.pressed]}
      >
        <View style={styles.pdfTile}>
          <Icon name="document" size={22} color={colors.red} />
          <Txt s={9} w={800} ls={0.06} c={colors.red}>
            {t('downloads.pdf')}
          </Txt>
        </View>
        <View style={styles.text}>
          <Txt s={16} w={800} lh={1.3}>
            {doc.title}
          </Txt>
          <Txt s={13} c={colors.ink2}>
            {t('downloads.meta', { size: sizeMb(doc.sizeMb), date: ddMon(doc.addedAt) })}
          </Txt>
        </View>
        {doc.docId ? <Icon name="chevronRight" size={20} color={colors.ink2} /> : null}
      </Pressable>
      <View style={styles.actions}>
        {downloaded ? (
          <Pressable
            onPress={open}
            disabled={busy !== null}
            accessibilityRole="button"
            accessibilityLabel={`${t('downloads.open')}, ${doc.title}`}
            style={({ pressed }) => [styles.action, styles.openBtn, pressed && styles.pressed]}
          >
            {busy === 'download' ? (
              <ActivityIndicator color={colors.greenText} />
            ) : (
              <>
                <Icon name="check" size={18} color={colors.greenText} strokeWidth={2.6} />
                <Txt s={14} w={800} c={colors.greenText}>
                  {t('downloads.open')}
                </Txt>
              </>
            )}
          </Pressable>
        ) : (
          <Pressable
            onPress={download}
            disabled={busy !== null}
            accessibilityRole="button"
            accessibilityLabel={`${t('downloads.download')}, ${doc.title}`}
            accessibilityState={{ busy: busy === 'download' }}
            style={({ pressed }) => [styles.action, styles.downloadBtn, pressed && styles.pressed]}
          >
            {pdf.downloading ? (
              <>
                <ActivityIndicator color={colors.white} />
                <Txt s={14} w={800} c={colors.white} numberOfLines={1} accessibilityLiveRegion="polite">
                  {progressLabel(pdf.progress)}
                </Txt>
              </>
            ) : busy === 'download' ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <>
                <Icon name="download" size={18} color={colors.white} strokeWidth={2.4} />
                <Txt s={14} w={800} c={colors.white}>
                  {t('downloads.download')}
                </Txt>
              </>
            )}
          </Pressable>
        )}
        <Pressable
          onPress={share}
          disabled={busy !== null}
          accessibilityRole="button"
          accessibilityLabel={`${t('downloads.share')}, ${doc.title}`}
          style={({ pressed }) => [styles.action, styles.shareBtn, pressed && styles.pressed]}
        >
          {busy === 'share' ? (
            <ActivityIndicator color={colors.ink} />
          ) : (
            <>
              <Icon name="share" size={18} color={colors.ink} strokeWidth={2.2} />
              <Txt s={14} w={800}>
                {t('downloads.share')}
              </Txt>
            </>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 8, gap: 12 },
  pressed: { opacity: 0.8 },
  headerLink: { minHeight: 44, paddingHorizontal: 8, justifyContent: 'center' },
  card: {
    gap: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pdfTile: {
    width: 48,
    height: 56,
    borderRadius: 10,
    backgroundColor: colors.redTint,
    borderWidth: 1,
    borderColor: '#F0C6CD',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  text: { flex: 1, minWidth: 0, gap: 3 },
  actions: { flexDirection: 'row', gap: 10 },
  action: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  openBtn: { backgroundColor: colors.greenTint },
  downloadBtn: { backgroundColor: colors.ink },
  shareBtn: { backgroundColor: colors.white, borderWidth: 1.5, borderColor: colors.fieldBorder },
});
