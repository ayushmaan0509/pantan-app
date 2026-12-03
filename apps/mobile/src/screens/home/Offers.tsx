import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import type { NewProductCard, OfferCardItem, OffersFeed, UpdateItem } from '@/api';
import { go, openLink, roleRoute } from '@/app/navigation/nav';
import { ContentError, PausedCard } from '@/components/domain/content/ContentStates';
import { BannerCard, useNow } from '@/components/domain/home';
import { Icon } from '@/components/icons';
import { ProductIcon } from '@/components/illustrations';
import { TopBar } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import { ProgressBar, Skeleton, Txt } from '@/components/ui';
import { useFeature, useIsGuest, useOffers, useWallet } from '@/hooks/api';
import { colors, shadows } from '@/theme';
import { countdownParts, groupIN } from '@/utils/format';

type Filter = 'all' | 'offers' | 'products' | 'updates';

/** Offers & Updates (BS §9.6 #60). Role-aware; lives in the Home tab stack. */
export function Offers() {
  const { t } = useTranslation('home');
  // The `offers` switch pauses this screen (ADR-0012 §4); then nothing is fetched.
  const on = useFeature('offers');
  if (!on) {
    return (
      <Screen header={<TopBar title={t('offers.title')} />} inTabs contentStyle={styles.content}>
        <PausedCard area="offers" />
      </Screen>
    );
  }
  return <OffersScreen />;
}

function OffersScreen() {
  const { t } = useTranslation('home');
  const [filter, setFilter] = useState<Filter>('all');
  const q = useOffers();
  // A guest (an electrician waiting for his dealer, ADR-0013) has no points to show yet.
  const guest = useIsGuest();

  const header = (
    <>
      <TopBar title={t('offers.title')} right={guest ? undefined : <BalancePill />} />
      <FilterChips value={filter} onChange={setFilter} />
    </>
  );

  return (
    <Screen header={header} inTabs contentStyle={styles.content}>
      {q.isPending ? (
        <OffersSkeleton />
      ) : q.isError || !q.data ? (
        <ContentError error={q.error} onRetry={() => void q.refetch()} area="offers" />
      ) : (
        <OffersBody feed={q.data} filter={filter} setFilter={setFilter} />
      )}
    </Screen>
  );
}

/** Gold "★ {live balance} pts" pill → the role's Rewards. */
function BalancePill() {
  const { t } = useTranslation('home');
  const w = useWallet();
  if (w.isPending || !w.data) {
    return <Skeleton width={84} height={30} radius={15} style={styles.pillSkel} />;
  }
  return (
    <Pressable
      onPress={() => go(roleRoute('rewards'))}
      accessibilityRole="link"
      hitSlop={8}
      style={({ pressed }) => [styles.balance, pressed && styles.pressed]}
    >
      <Icon name="star" size={14} color={colors.amberStar} strokeWidth={2.4} />
      <Txt s={13} w={800} c={colors.amberText}>
        {t('offers.pts', { points: groupIN(w.data.available) })}
      </Txt>
    </Pressable>
  );
}

/** The HTML's chip row: 38 tall, selected red filled 14/800, others white bordered 14/700. */
function FilterChips({ value, onChange }: { value: Filter; onChange: (f: Filter) => void }) {
  const { t } = useTranslation('home');
  const chips: { key: Filter; label: string }[] = [
    { key: 'all', label: t('offers.all') },
    { key: 'offers', label: t('offers.offers') },
    { key: 'products', label: t('offers.newProducts') },
    { key: 'updates', label: t('offers.updates') },
  ];
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.chipsBar}
      contentContainerStyle={styles.chips}
      accessibilityRole="radiogroup"
      accessibilityLabel={t('offers.filter')}
    >
      {chips.map((c) => {
        const on = c.key === value;
        return (
          <Pressable
            key={c.key}
            onPress={() => onChange(c.key)}
            hitSlop={{ top: 3, bottom: 3 }}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={[styles.chip, on ? styles.chipOn : styles.chipOff]}
          >
            <Txt s={14} w={on ? 800 : 700} c={on ? colors.white : colors.ink}>
              {c.label}
            </Txt>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

function OffersBody({ feed, filter, setFilter }: { feed: OffersFeed; filter: Filter; setFilter: (f: Filter) => void }) {
  const { t } = useTranslation('home');
  const showHero = filter === 'all' || filter === 'offers';
  const showOffers = showHero && feed.offers.length > 0;
  const showProducts = (filter === 'all' || filter === 'products') && feed.newProducts.length > 0;
  const showUpdates = (filter === 'all' || filter === 'updates') && feed.updates.length > 0;
  const empty = !feed.hero && !feed.offers.length && !feed.newProducts.length && !feed.updates.length;
  if (empty) {
    return (
      <Txt s={15} c={colors.ink2} align="center" style={styles.none}>
        {t('offers.none')}
      </Txt>
    );
  }
  return (
    <>
      {showHero && feed.hero ? <Hero hero={feed.hero} /> : null}
      {showOffers ? (
        <Section title={t('offers.forYou')} action={t('offers.seeAll')} onAction={() => setFilter('offers')}>
          {feed.offers.map((o) => (
            <OfferCard key={o.id} item={o} />
          ))}
        </Section>
      ) : null}
      {showProducts ? (
        <Section title={t('offers.newProductsTitle')} action={t('offers.seeAll')} onAction={() => setFilter('products')}>
          {feed.newProducts.map((p) => (
            <ProductCard key={p.id} item={p} />
          ))}
        </Section>
      ) : null}
      {showUpdates ? (
        <Section title={t('offers.updatesTitle')}>
          <View style={styles.updates}>
            {feed.updates.map((u, i) => (
              <UpdateRow key={u.id} item={u} last={i === feed.updates.length - 1} />
            ))}
          </View>
        </Section>
      ) : null}
    </>
  );
}

// ------------------------------------------------------------------ hero

function Hero({ hero }: { hero: NonNullable<OffersFeed['hero']> }) {
  const { t } = useTranslation('home');
  const clock = useNow(60_000);
  const c = countdownParts(hero.endsAt, clock);
  // `index` is the hero's 0-based slide position; shown 1-based as "1/3".
  const active = Math.max(0, Math.min(hero.total - 1, hero.index));
  return (
    <View style={styles.heroWrap}>
      <BannerCard
        pill={hero.pill}
        right={
          <Txt s={12} w={800} c={colors.white} style={styles.o85}>
            {t('offers.position', { index: active + 1, total: hero.total })}
          </Txt>
        }
        eyebrow={hero.eyebrow}
        title={hero.title}
        subtitle={hero.subtitle}
        coinBig={hero.coinBig}
        coinSmall={hero.coinSmall}
        ctaLabel={hero.cta.label}
        onCta={() => openLink(hero.cta.link)}
      >
        <View style={styles.countdown}>
          <Txt s={11} w={800} ls={0.12} c={colors.white} style={styles.o85}>
            {t('offers.schemeEndsIn')}
          </Txt>
          <View style={styles.boxes}>
            <CountBox value={c.days} unit={t('offers.days')} />
            <Colon />
            <CountBox value={c.hrs} unit={t('offers.hrs')} />
            <Colon />
            <CountBox value={c.min} unit={t('offers.min')} />
          </View>
        </View>
      </BannerCard>
      <View style={styles.heroDots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {Array.from({ length: hero.total }, (_, i) => (
          <View key={i} style={i === active ? styles.heroDotOn : styles.heroDotOff} />
        ))}
      </View>
    </View>
  );
}

function CountBox({ value, unit }: { value: string; unit: string }) {
  return (
    <View style={styles.box}>
      <Txt s={20} w={800} lh={1} c={colors.white}>
        {value}
      </Txt>
      <Txt s={9} w={800} ls={0.1} c={colors.white} style={styles.o80}>
        {unit}
      </Txt>
    </View>
  );
}

function Colon() {
  return (
    <Txt s={18} w={800} c={colors.white} style={styles.o70}>
      :
    </Txt>
  );
}

// ------------------------------------------------------------------ sections & cards

function Section({
  title,
  action,
  onAction,
  children,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Txt s={18} w={800} accessibilityRole="header">
          {title}
        </Txt>
        {action ? (
          <Pressable onPress={onAction} hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }} accessibilityRole="button" style={styles.seeAll}>
            <Txt s={13.5} w={800} c={colors.red}>
              {action}
            </Txt>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function Tag({ label, bg, fg }: { label: string; bg: string; fg: string }) {
  return (
    <View style={[styles.tag, { backgroundColor: bg }]}>
      <Txt s={11.5} w={800} c={fg}>
        {label}
      </Txt>
    </View>
  );
}

function CardShell({ onPress, children }: { onPress?: () => void; children: React.ReactNode }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

function OfferCard({ item }: { item: OfferCardItem }) {
  const { t } = useTranslation('home');
  const offer = item.kind === 'OFFER';
  const link = item.linkLabel ?? t('offers.knowMore');
  const p = item.progress;
  return (
    <CardShell onPress={item.link ? () => openLink(item.link!) : undefined}>
      <View style={[styles.cardTile, { backgroundColor: offer ? colors.red : colors.livePill }]}>
        <Icon name={offer ? 'tag' : 'award'} size={22} color={offer ? colors.white : colors.amber} strokeWidth={2.2} />
      </View>
      <View style={styles.cardBody}>
        <View style={styles.cardTop}>
          {offer ? (
            <Tag label={item.tag} bg={colors.redTint} fg={colors.red} />
          ) : (
            <Tag label={item.tag} bg="#FEF3C7" fg="#92400E" />
          )}
          <Txt s={12} c={colors.ink2}>
            {item.date}
          </Txt>
        </View>
        <Txt s={16} w={800} lh={1.25}>
          {item.title}
        </Txt>
        <Txt s={13} lh={1.4} c={colors.ink2}>
          {item.body}
        </Txt>
        {p ? (
          <View style={styles.progressRow}>
            <View style={styles.flex}>
              <ProgressBar value={p.goal > 0 ? p.current / p.goal : 0} height={6} />
            </View>
            <Txt s={12} w={800} numberOfLines={1}>
              {p.label}
            </Txt>
            <Txt s={13} w={800} c={colors.red} numberOfLines={1}>
              {link}
            </Txt>
          </View>
        ) : (
          <Txt s={13} w={800} c={colors.red} style={styles.linkGap}>
            {link}
          </Txt>
        )}
      </View>
    </CardShell>
  );
}

/** `body` isn't in the NewProductCard contract yet; shown when the API sends it. */
type NewProductWithBody = NewProductCard & { body?: string };

function ProductCard({ item }: { item: NewProductWithBody }) {
  const { t } = useTranslation('home');
  return (
    <CardShell onPress={() => openLink(item.link)}>
      <View style={[styles.cardTile, { backgroundColor: colors.mute }]}>
        <ProductIcon kind={item.kind} size={34} />
      </View>
      <View style={styles.cardBody}>
        <View style={styles.cardTop}>
          <Tag label={t('offers.newProductTag')} bg={colors.greenTint} fg={colors.greenText} />
          <Txt s={12} c={colors.ink2}>
            {item.date}
          </Txt>
        </View>
        <Txt s={16} w={800} lh={1.25}>
          {item.title}
        </Txt>
        {item.body ? (
          <Txt s={13} lh={1.4} c={colors.ink2}>
            {item.body}
          </Txt>
        ) : null}
        <Txt s={13} w={800} c={colors.red} style={styles.linkGap}>
          {item.linkLabel}
        </Txt>
      </View>
    </CardShell>
  );
}

function UpdateRow({ item, last }: { item: UpdateItem; last: boolean }) {
  return (
    <Pressable
      onPress={item.link ? () => openLink(item.link!) : undefined}
      disabled={!item.link}
      accessibilityRole={item.link ? 'button' : undefined}
      style={({ pressed }) => [styles.update, !last && styles.updateDivider, pressed && styles.pressed]}
    >
      <View style={[styles.updateDot, { backgroundColor: item.isNew ? colors.red : colors.dotInactive }]} />
      <Txt s={14.5} w={600} lh={1.4} style={styles.flex}>
        {item.title}
      </Txt>
      <Txt s={12} c={colors.ink2}>
        {item.date}
      </Txt>
    </Pressable>
  );
}

function OffersSkeleton() {
  return (
    <>
      <Skeleton height={330} radius={24} />
      <Skeleton width={180} height={24} radius={8} style={styles.skelHead} />
      <Skeleton height={124} radius={18} />
      <Skeleton height={104} radius={18} />
    </>
  );
}

const styles = StyleSheet.create({
  none: { paddingVertical: 40 },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.88 },
  o70: { opacity: 0.7 },
  o80: { opacity: 0.8 },
  o85: { opacity: 0.85 },
  content: { paddingTop: 8, gap: 14 },
  pillSkel: { marginRight: 4 },
  balance: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 30,
    paddingHorizontal: 11,
    borderRadius: 999,
    backgroundColor: colors.livePill,
  },
  chipsBar: { flexGrow: 0, backgroundColor: colors.bg },
  chips: { flexDirection: 'row', gap: 8, paddingTop: 14, paddingBottom: 6, paddingHorizontal: 20 },
  chip: { height: 38, paddingHorizontal: 16, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: colors.red },
  chipOff: { backgroundColor: colors.white, borderWidth: 1, borderColor: '#E2DCD5' },
  heroWrap: { gap: 6 },
  countdown: { gap: 6 },
  boxes: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  box: {
    width: 54,
    height: 54,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  heroDots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, height: 18 },
  heroDotOn: { width: 22, height: 6, borderRadius: 99, backgroundColor: colors.red },
  heroDotOff: { width: 6, height: 6, borderRadius: 99, backgroundColor: colors.dotInactive },
  section: { gap: 10 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 32,
    marginTop: 4,
  },
  seeAll: { height: 32, justifyContent: 'center' },
  card: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadows.soft,
  },
  cardTile: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cardBody: { flex: 1, minWidth: 0, gap: 4 },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  tag: { height: 22, paddingHorizontal: 8, borderRadius: 999, justifyContent: 'center' },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  linkGap: { marginTop: 2 },
  updates: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 20,
    paddingVertical: 2,
    paddingHorizontal: 16,
  },
  update: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 12 },
  updateDivider: { borderBottomWidth: 1, borderBottomColor: colors.line },
  updateDot: { width: 8, height: 8, marginTop: 6, borderRadius: 4 },
  skelHead: { marginTop: 4 },
});
