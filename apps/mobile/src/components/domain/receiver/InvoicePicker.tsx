import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import type { LocalFile } from '@/api';
import { Icon } from '@/components/icons';
import { Button, Sheet, Txt } from '@/components/ui';
import { toast } from '@/store/ui';
import { colors, radii } from '@/theme';

/**
 * DistClaim's dashed "Attach invoice (PDF or photo)" button (build spec §9.5 #49). Opens a small
 * choice sheet (document picker for PDF/images, or the photo library); once picked, shows a
 * file chip (icon, name, size) with remove (×). The chip has no HTML reference; it reuses the
 * field styling (white, 1.5 fieldBorder, radius 16).
 */
export function InvoicePicker({
  value,
  onChange,
  hint,
}: {
  value: LocalFile | null;
  onChange: (f: LocalFile | null) => void;
  /** Shown under the button while nothing is attached (invoice requirement, §10.3). */
  hint?: string;
}) {
  const { t } = useTranslation('receiver');
  const [choosing, setChoosing] = useState(false);

  const pick = (kind: 'document' | 'photo') => {
    setChoosing(false);
    // Let the sheet's modal close before the system picker opens (iOS won't present over it).
    setTimeout(() => {
      void (kind === 'document' ? pickDocument() : pickPhoto())
        .then((f) => {
          if (f) onChange(f);
        })
        .catch(() => toast(t('claim.pickFailed')));
    }, 350);
  };

  if (value) {
    const isImage = value.mimeType.startsWith('image/');
    const sz = sizeParts(value.size);
    const size = sz ? t(sz.key, { n: sz.n }) : null;
    return (
      <View style={styles.chip}>
        <View style={styles.chipIcon}>
          <Icon name={isImage ? 'camera' : 'document'} size={22} color={colors.ink} />
        </View>
        <View style={styles.chipText}>
          <Txt s={15} w={700} numberOfLines={1}>
            {value.name}
          </Txt>
          {size ? (
            <Txt s={13} c={colors.ink2}>
              {size}
            </Txt>
          ) : null}
        </View>
        <Pressable
          onPress={() => onChange(null)}
          hitSlop={6}
          style={styles.remove}
          accessibilityRole="button"
          accessibilityLabel={t('claim.removeFile', { name: value.name })}
        >
          <Icon name="close" size={20} color={colors.ink2} />
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => setChoosing(true)}
        accessibilityRole="button"
        style={({ pressed }) => [styles.dashed, pressed && styles.pressed]}
      >
        <Icon name="document" size={22} color={colors.ink} strokeWidth={2} />
        <Txt s={16} w={700}>
          {t('claim.attach')}
        </Txt>
      </Pressable>
      {hint ? (
        <Txt s={13} lh={1.4} c={colors.ink2}>
          {hint}
        </Txt>
      ) : null}
      <Sheet visible={choosing} onClose={() => setChoosing(false)} title={t('claim.attachTitle')}>
        <View style={styles.choices}>
          <Button variant="secondary" icon="document" label={t('claim.choosePdf')} onPress={() => pick('document')} />
          <Button variant="secondary" icon="camera" label={t('claim.photo')} onPress={() => pick('photo')} />
        </View>
      </Sheet>
    </View>
  );
}

async function pickDocument(): Promise<LocalFile | null> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ['application/pdf', 'image/*'],
    copyToCacheDirectory: true,
  });
  if (res.canceled || !res.assets?.length) return null;
  const a = res.assets[0];
  return {
    uri: a.uri,
    name: a.name,
    mimeType: a.mimeType ?? (a.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
    size: a.size,
  };
}

async function pickPhoto(): Promise<LocalFile | null> {
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
  if (res.canceled || !res.assets?.length) return null;
  const a = res.assets[0];
  return {
    uri: a.uri,
    name: a.fileName || a.uri.split('/').pop() || 'invoice.jpg',
    mimeType: a.mimeType ?? 'image/jpeg',
    size: a.fileSize,
  };
}

/** 245760 → { key: 'claim.sizeKb', n: '240' } ("240 KB"). */
function sizeParts(bytes: number | undefined) {
  if (!bytes) return null;
  if (bytes < 1024 * 1024) return { key: 'claim.sizeKb', n: String(Math.max(1, Math.round(bytes / 1024))) };
  return { key: 'claim.sizeMb', n: (bytes / (1024 * 1024)).toFixed(1) };
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  // DistClaim.html: height 56, radius 16, 1.5 dashed #B8B0A7, transparent, 16/700, gap 10.
  dashed: {
    height: 56,
    borderRadius: radii.lg,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#B8B0A7',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  pressed: { opacity: 0.7 },
  choices: { gap: 10, marginTop: 6 },
  chip: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 12,
    paddingRight: 4,
    paddingVertical: 10,
    borderRadius: radii.lg,
    borderWidth: 1.5,
    borderColor: colors.fieldBorder,
    backgroundColor: colors.white,
  },
  chipIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.mute,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: { flex: 1, minWidth: 0, gap: 2 },
  remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
