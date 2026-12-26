import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import { Pressable, Share, StyleSheet, View } from 'react-native';

import { go } from '@/app/navigation/nav';
import type { AppParamList } from '@/app/navigation/routes';
import { ContentError } from '@/components/domain/content/ContentStates';
import { ProductPicture } from '@/components/domain/content/ProductPicture';
import { Icon } from '@/components/icons';
import { TopBar, TopBarButton } from '@/components/layout/Bars';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, Skeleton, Txt } from '@/components/ui';
import { useProduct } from '@/hooks/api';
import { colors } from '@/theme';

type Props = NativeStackScreenProps<AppParamList, 'ProductDetail'>;

const pairs = <T,>(items: T[]) =>
  Array.from({ length: Math.ceil(items.length / 2) }, (_, i) => items.slice(i * 2, i * 2 + 2));

/** Product details (build spec §9.6 #57). Reached from CategoryProducts and the ScanResult card. */
export function ProductDetail({ route }: Props) {
  const { t } = useTranslation('content');
  const q = useProduct(route.params.id);
  const p = q.data;

  const brochureId = p?.brochureDocId;
  const openBrochure = () => brochureId && go('PdfViewer', { id: brochureId });
  const share = () =>
    p &&
    void Share.share({
      message: t('product.shareMessage', { name: p.fullName, description: p.description }),
    });

  return (
    <Screen
      header={
        <TopBar
          title={t('product.title')}
          right={p ? <TopBarButton icon="share" label={t('product.share')} onPress={share} /> : undefined}
        />
      }
      contentStyle={styles.content}
      footer={
        brochureId ? (
          <ActionBar>
            <Button icon="document" label={t('product.viewBrochure')} onPress={openBrochure} />
          </ActionBar>
        ) : undefined
      }
    >
      {q.isPending ? (
        <>
          <Skeleton height={250} radius={24} />
          <Skeleton width={80} height={26} radius={8} />
          <Skeleton width="85%" height={28} radius={8} />
          <Skeleton width="70%" height={32} radius={16} />
          <Skeleton height={76} radius={10} />
        </>
      ) : q.isError || !p ? (
        <ContentError error={q.error} onRetry={() => void q.refetch()} area="catalogue" gone="product" />
      ) : (
        <>
          <View style={styles.imageCard}>
            <ProductPicture product={p} size={180} />
            <View
              style={styles.dots}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <View style={[styles.dot, styles.dotOn]} />
              <View style={styles.dot} />
              <View style={styles.dot} />
            </View>
          </View>

          <View style={styles.titleBlock}>
            <Pressable
              onPress={() => go('CategoryProducts', { category: p.category })}
              accessibilityRole="link"
              style={({ pressed }) => [styles.catChip, pressed && styles.pressed]}
            >
              <Txt s={13} w={700} c={colors.ink2}>
                {p.categoryName}
              </Txt>
            </Pressable>
            <Txt s={24} w={800} lh={1.2} accessibilityRole="header">
              {p.fullName}
            </Txt>
            {p.earnsPoints ? (
              <View style={styles.earn}>
                <Icon name="star" size={16} color={colors.amberStar} strokeWidth={2.4} />
                <Txt s={14} w={800} c={colors.amberText}>
                  {t('product.earn')}
                </Txt>
              </View>
            ) : null}
          </View>

          {p.description ? (
            <Txt s={16} lh={1.6} c="#3F3B37">
              {p.description}
            </Txt>
          ) : null}

          <View style={styles.sectionHead}>
            <Txt s={18} w={800} accessibilityRole="header">
              {t('product.specifications')}
            </Txt>
          </View>
          <View style={styles.specs}>
            {pairs(p.specs).map((pair) => (
              <View key={pair[0].label} style={styles.specRow}>
                {pair.map((s) => (
                  <View key={s.label} style={styles.spec}>
                    <Txt s={13} c={colors.ink2}>
                      {s.label}
                    </Txt>
                    <Txt s={16} w={700}>
                      {s.value}
                    </Txt>
                  </View>
                ))}
                {pair.length === 1 ? <View style={styles.specSpacer} /> : null}
              </View>
            ))}
          </View>

          {brochureId ? (
            <>
              <View style={styles.sectionHead}>
                <Txt s={18} w={800} accessibilityRole="header">
                  {t('product.brochure')}
                </Txt>
              </View>
              <Pressable
                onPress={openBrochure}
                accessibilityRole="button"
                style={({ pressed }) => [styles.brochure, pressed && styles.pressed]}
              >
                <View style={styles.docTile}>
                  <Icon name="document" size={24} color={colors.red} />
                </View>
                <View style={styles.flex}>
                  <Txt s={16} w={700}>
                    {p.brochureTitle}
                  </Txt>
                  <Txt s={14} c={colors.ink2}>
                    {t('product.brochureMeta', { pages: p.brochurePages })}
                  </Txt>
                </View>
                <Icon name="chevronRight" size={22} color={colors.ink2} />
              </Pressable>
            </>
          ) : null}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 8, gap: 14 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  pressed: { opacity: 0.85 },
  imageCard: {
    height: 250,
    borderRadius: 24,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 99, backgroundColor: colors.dotInactive },
  dotOn: { width: 18, backgroundColor: colors.ink },
  titleBlock: { gap: 8 },
  catChip: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: colors.mute,
  },
  earn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: colors.amberTint,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', minHeight: 32 },
  specs: { gap: 8 },
  specRow: { flexDirection: 'row', gap: 8 },
  spec: { flex: 1, padding: 12, borderRadius: 14, backgroundColor: colors.bg, gap: 3 },
  specSpacer: { flex: 1 },
  brochure: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 18,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  docTile: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.redTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
