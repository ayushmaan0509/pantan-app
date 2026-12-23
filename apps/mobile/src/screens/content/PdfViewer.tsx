import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  LayoutAnimation,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { PdfDocument } from '@/api';
import { goHome } from '@/app/navigation/nav';
import type { AppParamList } from '@/app/navigation/routes';
import { ddMonYyyy, sizeMb } from '@/components/domain/content/format';
import {
  ContentError,
  GoneCard,
  isFeatureOff,
  isGone,
  PausedCard,
} from '@/components/domain/content/ContentStates';
import { docFields, findHits, PdfPages, type ViewRef } from '@/components/domain/content/PdfPages';
import {
  downloadPdf,
  downloadUploadedPdf,
  progressLabel,
  sharePdf,
  shareUploadedPdf,
  uploadedPdf,
  useBusy,
  useIsDownloaded,
  useUploadedPdf,
} from '@/components/domain/content/pdfFiles';
import { type PdfViewSource, pdfViewSource } from '@/components/domain/content/pdfView';
import { PdfWebView } from '@/components/domain/content/PdfWebView';
import { Icon, type IconName } from '@/components/icons';
import { Screen } from '@/components/layout/Screen';
import { Skeleton, Txt } from '@/components/ui';
import { useDocument, useFeature } from '@/hooks/api';
import { toast } from '@/store/ui';
import { colors, fontFamily } from '@/theme';

type Props = NativeStackScreenProps<AppParamList, 'PdfViewer'>;

const ZOOMS = [0.75, 1, 1.25, 1.5, 2, 2.5];
const MIN_ZOOM = ZOOMS[0];
const MAX_ZOOM = ZOOMS[ZOOMS.length - 1];
const PAD = 20;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
const touchDistance = (t: readonly { pageX: number; pageY: number }[]) =>
  Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY);

/**
 * Two-finger pinch on a PanResponder (no gesture-handler): scales `live` while pinching and
 * reports the final ratio on release. Single-finger touches fall through to the ScrollViews.
 */
function createPinchResponder(live: Animated.Value, onCommit: (ratio: number) => void) {
  let start = 0;
  let ratio = 1;
  const reset = () => {
    live.setValue(1);
    start = 0;
    ratio = 1;
  };
  const isPinch = (n: number) => n === 2;
  return PanResponder.create({
    onStartShouldSetPanResponderCapture: (e) => isPinch(e.nativeEvent.touches.length),
    onMoveShouldSetPanResponderCapture: (e) => isPinch(e.nativeEvent.touches.length),
    onPanResponderGrant: (e) => {
      const tt = e.nativeEvent.touches;
      start = tt.length === 2 ? touchDistance(tt) : 0;
    },
    onPanResponderMove: (e) => {
      const tt = e.nativeEvent.touches;
      if (tt.length !== 2) return;
      if (!start) start = touchDistance(tt);
      ratio = Math.min(MAX_ZOOM / MIN_ZOOM, Math.max(MIN_ZOOM / MAX_ZOOM, touchDistance(tt) / start));
      live.setValue(ratio);
    },
    onPanResponderRelease: () => {
      const r = ratio;
      reset();
      if (Math.abs(r - 1) > 0.02) onCommit(r);
    },
    onPanResponderTerminate: reset,
    onPanResponderTerminationRequest: () => false,
  });
}

/**
 * PDF viewer (build spec §9.6 #55, #59): CatalogueBrochure, Pdf{Category} and BrochureViewer in
 * the HTML. Dark header with search and download, slide-in search bar, meta strip, native mock
 * pages on the #3A3734 canvas with pinch / button zoom, and the role-agnostic bottom bar.
 * A PDF Pantan uploaded is drawn right here too (ADR-0017), with the same header Download, and
 * Share and Download below it. Download stays on offer until the user taps it (pdfPaths'
 * isUploadDownloaded), even when a copy is already on the phone from Share or an older app.
 */
export function PdfViewer({ route }: Props) {
  const { t } = useTranslation('content');
  const nav = useNavigation();
  const insets = useSafeAreaInsets();
  const { width: winW } = useWindowDimensions();
  const catalogueOn = useFeature('catalogue');
  const q = useDocument(route.params.id, { enabled: catalogueOn });
  // The `catalogue` switch hides PDFs (ADR-0012 §4): show the paused card, not the document,
  // and don't ask the server, which would only refuse. A failed re-check (offline) keeps the
  // document already read, so a saved PDF still opens; gone or paused never does.
  const stale = q.isError && !isGone(q.error) && !isFeatureOff(q.error);
  const doc = catalogueOn && (!q.isError || stale) ? q.data : undefined;
  // A PDF Pantan uploaded is drawn in the app (ADR-0017); without one, the sample pages show.
  const upload = doc ? uploadedPdf(doc.id, doc) : null;
  // Nothing to show: no upload and no bundled sample (e.g. its upload was just removed).
  const empty = Boolean(doc && !upload && !doc.assetKey);

  // ------------------------------------------------------------- search
  const [searchOpen, setSearchOpen] = useState(Boolean(route.params.search));
  const [query, setQuery] = useState(route.params.search ?? '');
  const [cur, setCur] = useState(0);
  const needle = query.trim().toLowerCase();
  const fields = useMemo(() => (doc ? docFields(doc) : []), [doc]);
  const hits = useMemo(() => findHits(fields, needle), [fields, needle]);
  const current = hits.total ? Math.min(cur, hits.total - 1) : 0;

  const openSearch = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setSearchOpen(true);
  };
  const closeSearch = useCallback(() => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setSearchOpen(false);
    setQuery('');
    setCur(0);
  }, []);
  const step = (d: number) => {
    if (!hits.total) return;
    setCur((c) => (Math.min(c, hits.total - 1) + d + hits.total) % hits.total);
  };

  // Android back closes the search first (build spec §7).
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!searchOpen) return false;
        closeSearch();
        return true;
      });
      return () => sub.remove();
    }, [searchOpen, closeSearch]),
  );

  // ------------------------------------------------------------- zoom & scroll
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(zoom);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  const pageW = Math.min(330, winW - PAD * 2);
  const [colH, setColH] = useState(0);
  const [viewportH, setViewportH] = useState(0);
  const [page, setPage] = useState(1);
  const pageTops = useRef<Record<number, number>>({});
  const vScroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const hScroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const column = useRef<ViewRef>(null);
  const fieldRefs = useRef<Record<string, ViewRef | null>>({});
  const fieldRef = useCallback(
    (key: string) => (r: ViewRef | null) => {
      fieldRefs.current[key] = r;
    },
    [],
  );

  const zoomIn = () => setZoom((z) => ZOOMS.find((s) => s > z + 0.01) ?? MAX_ZOOM);
  const zoomOut = () => setZoom((z) => [...ZOOMS].reverse().find((s) => s < z - 0.01) ?? MIN_ZOOM);

  // Two-finger pinch (PanResponder): live visual scale, committed to `zoom` on release.
  const [pinchScale] = useState(() => new Animated.Value(1));
  const [pinch] = useState(() =>
    createPinchResponder(pinchScale, (ratio) => setZoom((z) => clampZoom(z * ratio))),
  );

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y + e.nativeEvent.layoutMeasurement.height * 0.4;
    let p = 1;
    for (const [n, top] of Object.entries(pageTops.current)) {
      if (PAD + top * zoomRef.current <= y) p = Math.max(p, Number(n));
    }
    setPage(p);
  };

  // Scroll the current match into view (also after zooming).
  const curField = hits.fieldOf[current];
  useEffect(() => {
    if (!curField || !searchOpen) return;
    const node = fieldRefs.current[curField];
    const col = column.current;
    if (!node || !col) return;
    const id = setTimeout(() => {
      node.measureLayout(col, (x, y, w, h) => {
        const z = zoomRef.current;
        vScroll.current?.scrollTo({ y: Math.max(0, PAD + (y + h / 2) * z - viewportH / 2), animated: true });
        if (z > 1) hScroll.current?.scrollTo({ x: Math.max(0, PAD + (x + w / 2) * z - winW / 2), animated: true });
      });
    }, 30);
    return () => clearTimeout(id);
  }, [curField, current, zoom, searchOpen, viewportH, winW]);

  // ------------------------------------------------------------- download & share
  const downloaded = useIsDownloaded(doc?.assetKey);
  const [busy, run] = useBusy<'download' | 'share'>();

  const download = (d: PdfDocument) =>
    run('download', async () => {
      try {
        await downloadPdf(d.assetKey);
        toast(t('files.downloaded'));
      } catch {
        toast(t('files.downloadFailed'));
      }
    });
  const share = (d: PdfDocument) =>
    run('share', async () => {
      try {
        if ((await sharePdf(d.assetKey, d.title)) === 'unavailable') toast(t('files.shareUnavailable'));
      } catch {
        toast(t('files.shareFailed'));
      }
    });
  const downloadOrOpen = (d: PdfDocument) => (downloaded ? share(d) : download(d));

  // Uploaded PDF (ADR-0017): drawn in the app straight away, from the copy on the phone when
  // there is one, else streamed from its URL without saving it. Download keeps it (ADR-0012 §2's
  // kept file) and records it as downloaded, which Downloads shows; Share sends the kept file.
  const up = useUploadedPdf(upload);
  const saveUpload = () =>
    run('download', async () => {
      if (!upload) return;
      try {
        await downloadUploadedPdf(upload);
        toast(t('custom:pdf.saved'));
      } catch {
        toast(t('custom:pdf.downloadFailed'));
      }
    });
  const shareUpload = (d: PdfDocument) =>
    run('share', async () => {
      if (!upload) return;
      await shareUploadedPdf(upload, d.title);
    });

  // The source is picked once per file and attempt, so saving mid-view doesn't reload the
  // pages; Try again picks again (and finds a copy saved meanwhile), as does a new upload.
  const [attempt, setAttempt] = useState(0);
  const retryView = useCallback(() => setAttempt((a) => a + 1), []);
  const viewKey = upload ? `${upload.fileUrl}#${attempt}` : '';
  const [view, setView] = useState<{ key: string; source: PdfViewSource | null }>({ key: '', source: null });
  const [upPage, setUpPage] = useState(1);
  const [upTotal, setUpTotal] = useState<number | null>(null);
  if (view.key !== viewKey) {
    setView({ key: viewKey, source: pdfViewSource(upload, up.keptUri) });
    setUpPage(1);
    setUpTotal(null);
  }
  const source = view.key === viewKey ? view.source : pdfViewSource(upload, up.keptUri);

  // ------------------------------------------------------------- render
  const back = () => (nav.canGoBack() ? nav.goBack() : goHome());
  const header = (
    <View style={styles.header}>
      <HeaderButton icon="arrowLeft" size={26} label={t('common:actions.back')} onPress={back} plain />
      <View style={styles.headerTitle}>
        {doc ? (
          <>
            <Txt s={17} w={800} c={colors.white} numberOfLines={1} accessibilityRole="header">
              {doc.title}
            </Txt>
            <Txt s={13} w={500} c={colors.dotInactive}>
              {upload
                ? t('pdf.pageOf', { page: Math.min(upPage, upTotal ?? doc.pages), total: upTotal ?? doc.pages })
                : t('pdf.pageOf', { page: Math.min(page, doc.pages), total: doc.pages })}
            </Txt>
          </>
        ) : !catalogueOn || q.isError ? null : (
          <View style={styles.headerSkel}>
            <Skeleton width={170} height={16} radius={5} style={styles.darkSkel} />
            <Skeleton width={80} height={12} radius={5} style={styles.darkSkel} />
          </View>
        )}
      </View>
      {doc && !empty ? (
        upload ? (
          // No text search in an uploaded PDF (the WebView draws it), but the header's Download
          // is there, as for the samples (build spec §9.6 #55).
          <HeaderButton
            icon={up.downloaded ? 'share' : 'download'}
            label={up.downloaded ? t('pdf.openLabel') : t('pdf.downloadLabel')}
            onPress={() => (up.downloaded ? shareUpload(doc) : saveUpload())}
            loading={busy !== null || up.downloading}
          />
        ) : (
          <>
            <HeaderButton icon="search" label={t('pdf.openSearch')} onPress={openSearch} />
            <HeaderButton
              icon={downloaded ? 'share' : 'download'}
              label={downloaded ? t('pdf.openLabel') : t('pdf.downloadLabel')}
              onPress={() => downloadOrOpen(doc)}
              loading={busy === 'download'}
            />
          </>
        )
      ) : null}
    </View>
  );

  const footer = !doc || empty ? null : upload ? (
    <View style={[styles.bottom, { paddingBottom: 22 + insets.bottom }]}>
      <BarButton
        icon="share"
        iconSize={22}
        label={t('pdf.share')}
        onPress={() => shareUpload(doc)}
        loading={busy === 'share'}
        style={styles.square}
      />
      {up.downloaded && !up.downloading ? (
        <View
          accessible
          accessibilityLabel={t('custom:pdf.savedButton')}
          style={[styles.bar, styles.redBar, styles.keptBar]}
        >
          <Icon name="check" size={22} color="#86EFAC" strokeWidth={2.6} />
          <Txt s={16} w={800} c="#86EFAC" numberOfLines={1}>
            {t('custom:pdf.savedButton')}
          </Txt>
        </View>
      ) : (
        <Pressable
          onPress={saveUpload}
          disabled={busy !== null || up.downloading}
          accessibilityRole="button"
          accessibilityState={{ busy: up.downloading || busy === 'download' }}
          style={({ pressed }) => [styles.bar, styles.redBar, pressed && styles.pressed]}
        >
          {up.downloading ? (
            <>
              <ActivityIndicator color={colors.white} />
              <Txt s={15} w={800} c={colors.white} numberOfLines={1} accessibilityLiveRegion="polite">
                {progressLabel(up.progress)}
              </Txt>
            </>
          ) : busy === 'download' ? (
            <ActivityIndicator color={colors.white} />
          ) : (
            <>
              <Icon name="download" size={22} color={colors.white} />
              <Txt s={16} w={800} c={colors.white} numberOfLines={1}>
                {t('pdf.downloadPdf')}
              </Txt>
            </>
          )}
        </Pressable>
      )}
    </View>
  ) : (
    <View style={[styles.bottom, { paddingBottom: 22 + insets.bottom }]}>
      {doc.isCatalogue ? (
        <>
          <BarButton icon="zoomIn" label={t('pdf.zoomIn')} onPress={zoomIn} style={styles.square} />
          <BarButton
            icon="share"
            iconSize={22}
            label={t('pdf.share')}
            onPress={() => share(doc)}
            loading={busy === 'share'}
            style={styles.square}
          />
          <Pressable
            onPress={() => downloadOrOpen(doc)}
            disabled={busy !== null}
            accessibilityRole="button"
            style={({ pressed }) => [styles.bar, styles.redBar, pressed && styles.pressed]}
          >
            {busy === 'download' ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <>
                <Icon name={downloaded ? 'check' : 'download'} size={22} color={colors.white} />
                <Txt s={16} w={800} c={colors.white} numberOfLines={1}>
                  {downloaded ? t('pdf.openPdf') : t('pdf.downloadPdf')}
                </Txt>
              </>
            )}
          </Pressable>
        </>
      ) : (
        <>
          <BarButton icon="zoomOut" label={t('pdf.zoomOut')} onPress={zoomOut} style={styles.quarter} />
          <BarButton icon="zoomIn" label={t('pdf.zoomIn')} onPress={zoomIn} style={styles.quarter} />
          <BarButton
            icon="share"
            iconSize={20}
            label={t('pdf.share')}
            text={t('pdf.share')}
            onPress={() => share(doc)}
            loading={busy === 'share'}
            style={styles.quarter}
          />
          <Pressable
            onPress={() => downloadOrOpen(doc)}
            disabled={busy !== null}
            accessibilityRole="button"
            style={({ pressed }) => [styles.bar, styles.quarter, styles.whiteBar, pressed && styles.pressed]}
          >
            {busy === 'download' ? (
              <ActivityIndicator color={colors.ink} />
            ) : (
              <>
                <Icon name={downloaded ? 'check' : 'download'} size={20} color={colors.ink} />
                <Txt s={12} w={800}>
                  {downloaded ? t('pdf.open') : t('pdf.download')}
                </Txt>
              </>
            )}
          </Pressable>
        </>
      )}
    </View>
  );

  return (
    <Screen
      scroll={false}
      header={header}
      footer={footer}
      topColor={colors.cameraDark}
      background={colors.cameraDark}
      statusBar="light"
    >
      {doc && searchOpen && !upload && !empty ? (
        <View style={styles.searchRow} accessibilityRole="search">
          <View style={styles.searchField}>
            <Icon name="search" size={18} color={colors.dotInactive} />
            <TextInput
              allowFontScaling={false}
              autoFocus
              value={query}
              onChangeText={(v) => {
                setQuery(v);
                setCur(0);
              }}
              onSubmitEditing={() => step(1)}
              submitBehavior="submit"
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
              placeholder={t('pdf.searchPlaceholder')}
              placeholderTextColor="rgba(255,255,255,0.45)"
              selectionColor={colors.highlightCurrent}
              style={styles.searchInput}
              accessibilityLabel={t('pdf.searchPlaceholder')}
            />
            {needle ? (
              <Txt
                s={13}
                w={700}
                c={hits.total ? colors.dotInactive : '#FCA5A5'}
                accessibilityLiveRegion="polite"
                numberOfLines={1}
              >
                {hits.total ? t('pdf.matchOf', { current: current + 1, total: hits.total }) : t('pdf.noResults')}
              </Txt>
            ) : null}
          </View>
          <SearchButton icon="chevronDown" flip label={t('pdf.prevMatch')} onPress={() => step(-1)} />
          <SearchButton icon="chevronDown" label={t('pdf.nextMatch')} onPress={() => step(1)} />
          <SearchButton icon="close" label={t('pdf.closeSearch')} onPress={closeSearch} transparent />
        </View>
      ) : null}

      {doc && !empty ? (
        <View style={styles.meta}>
          <Icon name="clock" size={16} color={colors.line} strokeWidth={2.2} />
          <Txt s={12.5} w={600} c={colors.line} style={styles.metaGrow} numberOfLines={1}>
            {t('pdf.lastUpdated')}{' '}
            <Txt s={12.5} w={800} c={colors.white}>
              {ddMonYyyy(doc.updatedAt)}
            </Txt>
          </Txt>
          <Txt s={12.5} w={600} c="#A8A098">
            {sizeMb(doc.sizeMb)}
          </Txt>
          <View style={styles.latest}>
            <Icon name="check" size={12} color="#86EFAC" strokeWidth={3} />
            <Txt s={11} w={800} c="#86EFAC">
              {t('pdf.latest')}
            </Txt>
          </View>
        </View>
      ) : null}

      <View
        style={styles.canvas}
        onLayout={(e) => setViewportH(e.nativeEvent.layout.height)}
        // An uploaded PDF zooms inside its WebView; the pinch here is for the sample pages only.
        {...(upload ? null : pinch.panHandlers)}
      >
        {!catalogueOn ? (
          <View style={styles.errorWrap}>
            <PausedCard area="catalogue" />
          </View>
        ) : !doc && q.isPending ? (
          <View style={styles.skelWrap}>
            <Skeleton width={pageW} height={466} radius={6} style={styles.pageSkel} />
          </View>
        ) : !doc ? (
          <View style={styles.errorWrap}>
            <ContentError error={q.error} onRetry={() => void q.refetch()} area="catalogue" gone="document" />
          </View>
        ) : empty ? (
          <View style={styles.errorWrap}>
            <GoneCard what="document" />
          </View>
        ) : upload && source ? (
          <PdfWebView
            key={viewKey}
            source={source}
            sizeMb={doc.sizeMb}
            onPages={setUpTotal}
            onPage={setUpPage}
            onRetry={retryView}
          />
        ) : (
          <Animated.View style={[styles.flex, { transform: [{ scale: pinchScale }] }]}>
            <ScrollView
              ref={vScroll}
              style={styles.flex}
              contentContainerStyle={styles.vContent}
              onScroll={onScroll}
              scrollEventThrottle={64}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <ScrollView
                ref={hScroll}
                horizontal
                scrollEnabled={zoom > 1}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[styles.hContent, { minWidth: winW }]}
              >
                <View style={{ width: pageW * zoom, height: colH * zoom }}>
                  <View
                    ref={column}
                    onLayout={(e) => setColH(e.nativeEvent.layout.height)}
                    style={[styles.column, { width: pageW, transform: [{ scale: zoom }] }]}
                  >
                    <PdfPages
                      doc={doc}
                      width={pageW}
                      q={searchOpen ? needle : ''}
                      cur={current}
                      hits={hits}
                      fieldRef={fieldRef}
                      onPageLayout={(n, y) => {
                        pageTops.current[n] = y;
                      }}
                    />
                  </View>
                </View>
              </ScrollView>
            </ScrollView>
          </Animated.View>
        )}
      </View>
    </Screen>
  );
}

// ------------------------------------------------------------------ local buttons

function HeaderButton({
  icon,
  label,
  onPress,
  size = 22,
  plain,
  loading,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  size?: number;
  plain?: boolean;
  loading?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={loading}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [plain ? styles.backBtn : styles.headerBtn, pressed && styles.pressed]}
    >
      {loading ? <ActivityIndicator color={colors.white} /> : <Icon name={icon} size={size} color={colors.white} />}
    </Pressable>
  );
}

function SearchButton({
  icon,
  label,
  onPress,
  flip,
  transparent,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  flip?: boolean;
  transparent?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.searchBtn, transparent && styles.transparent, pressed && styles.pressed]}
    >
      <View style={flip ? styles.flip : undefined}>
        <Icon name={icon} size={20} color={transparent ? colors.dotInactive : colors.white} strokeWidth={2.4} />
      </View>
    </Pressable>
  );
}

function BarButton({
  icon,
  label,
  text,
  onPress,
  iconSize = 24,
  loading,
  style,
}: {
  icon: IconName;
  label: string;
  text?: string;
  onPress: () => void;
  iconSize?: number;
  loading?: boolean;
  style?: object;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={loading}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.bar, styles.darkBar, style, pressed && styles.pressed]}
    >
      {loading ? (
        <ActivityIndicator color={colors.white} />
      ) : (
        <>
          <Icon name={icon} size={iconSize} color={colors.white} />
          {text ? (
            <Txt s={12} w={700} c={colors.white}>
              {text}
            </Txt>
          ) : null}
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.8 },
  header: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    backgroundColor: colors.cameraDark,
  },
  backBtn: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  headerBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { flex: 1, minWidth: 0, gap: 1 },
  headerSkel: { gap: 6 },
  darkSkel: { backgroundColor: 'rgba(255,255,255,0.14)' },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingBottom: 10,
    backgroundColor: colors.cameraDark,
  },
  searchField: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 42,
    paddingLeft: 12,
    paddingRight: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    padding: 0,
    color: colors.white,
    fontSize: 15,
    fontFamily: fontFamily[600],
    includeFontPadding: false,
  },
  searchBtn: {
    width: 40,
    height: 42,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  transparent: { backgroundColor: 'transparent' },
  flip: { transform: [{ rotate: '180deg' }] },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 10,
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: colors.cameraDark,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  metaGrow: { flex: 1 },
  latest: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(74,222,128,0.16)',
  },
  canvas: { flex: 1, backgroundColor: colors.pdfCanvas, overflow: 'hidden' },
  vContent: { paddingVertical: PAD },
  hContent: { justifyContent: 'center', paddingHorizontal: PAD },
  column: { gap: 16, alignItems: 'center', transformOrigin: 'top left' },
  skelWrap: { padding: PAD, alignItems: 'center' },
  pageSkel: { backgroundColor: 'rgba(255,255,255,0.12)' },
  errorWrap: { padding: PAD },
  bottom: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 12,
    paddingHorizontal: 16,
    backgroundColor: colors.cameraDark,
  },
  bar: { height: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  darkBar: { backgroundColor: 'rgba(255,255,255,0.1)', gap: 2 },
  quarter: { flex: 1 },
  square: { width: 56 },
  whiteBar: { backgroundColor: colors.white, gap: 2 },
  redBar: { flex: 1, flexDirection: 'row', gap: 8, backgroundColor: colors.red, paddingHorizontal: 12 },
  keptBar: { backgroundColor: 'rgba(74,222,128,0.16)' },
});
