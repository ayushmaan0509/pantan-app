import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import type { PdfDocument } from '@/api';
import { Icon } from '@/components/icons';
import { ProductIcon } from '@/components/illustrations';
import { ProgressBar, Txt } from '@/components/ui';
import { colors } from '@/theme';

import { sizeMb } from './format';
import { progressLabel } from './pdfFiles';

/**
 * What the PDF viewer shows for a PDF Pantan uploaded (ADR-0012 §2): it opens in the phone's
 * own PDF app, so instead of sample pages this card says what the file is, whether it's already
 * on the phone, the download progress, and any problem. The buttons are in the viewer's footer.
 */
export function UploadedPdfPanel({
  doc,
  kept,
  progress,
  error,
}: {
  doc: PdfDocument;
  kept: boolean;
  /** 0–1, -1 = unknown size, undefined = not downloading. */
  progress: number | undefined;
  error: string | null;
}) {
  const { t } = useTranslation('custom');
  const tc = useTranslation('content').t;
  const downloading = progress !== undefined;
  const pages = doc.pages === 1 ? t('pdf.pagesOne') : t('pdf.pages', { count: doc.pages });

  return (
    <View style={styles.card}>
      <View style={styles.cover}>
        <View style={styles.coverStrip}>
          <Txt s={10} w={800} c={colors.white}>
            {tc('brochures.coverBrand')}
          </Txt>
        </View>
        <View style={styles.coverBody}>
          <ProductIcon kind={doc.kind} size={56} />
        </View>
      </View>
      <Txt s={18} w={800} align="center" lh={1.25}>
        {doc.title}
      </Txt>
      <Txt s={13.5} w={600} c={colors.ink2} align="center">
        {t('pdf.meta', { pages, size: sizeMb(doc.sizeMb) })}
      </Txt>

      {downloading ? (
        <View style={styles.progress} accessibilityLiveRegion="polite">
          <ProgressBar value={progress !== undefined && progress >= 0 ? progress : 0.08} />
          <Txt s={13} w={700} c={colors.ink2} align="center">
            {progressLabel(progress)}
          </Txt>
        </View>
      ) : error ? (
        <View style={styles.status} accessibilityRole="alert">
          <Icon name="alert" size={18} color={colors.errorText} strokeWidth={2.4} />
          <Txt s={13.5} lh={1.4} c={colors.errorText} style={styles.flex}>
            {error}
          </Txt>
        </View>
      ) : (
        <View style={styles.status}>
          <Icon
            name={kept ? 'check' : 'download'}
            size={18}
            color={kept ? colors.greenText : colors.ink2}
            strokeWidth={2.4}
          />
          <Txt s={13.5} lh={1.4} c={kept ? colors.greenText : colors.ink2} style={styles.flex}>
            {kept ? t('pdf.saved') : t('pdf.notSaved', { size: sizeMb(doc.sizeMb) })} {t('pdf.opensIn')}
          </Txt>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    alignItems: 'center',
    gap: 8,
    padding: 20,
    borderRadius: 20,
    backgroundColor: colors.white,
  },
  cover: {
    width: 96,
    height: 126,
    borderRadius: 10,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: 'hidden',
    marginBottom: 6,
  },
  coverStrip: { height: 28, justifyContent: 'center', paddingHorizontal: 8, backgroundColor: colors.red },
  coverBody: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  progress: { alignSelf: 'stretch', gap: 8, marginTop: 8 },
  status: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.bg,
  },
});
