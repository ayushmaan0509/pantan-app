import { useIsFocused, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState, type ReactNode } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackHeader, HeaderIconButton } from '../../components/BackHeader';
import { DownloadIcon, ShareIcon, ZoomInIcon, ZoomOutIcon } from '../../components/icons';
import { ScreenContainer } from '../../components/ScreenContainer';
import { color, font } from '../../theme/tokens';
import { BrochurePage, PAGE_HEIGHT, PAGE_WIDTH } from './BrochurePage';
import { getBrochure } from './mockCatalogue';
import { NotFoundState } from './NotFoundState';

const ZOOM_STEPS = [0.75, 1, 1.25, 1.5, 2];
const DEFAULT_ZOOM = 1;
const PAD = 20;
const PAGE_GAP = 16;

/**
 * Brochure viewer (spec/ui/screens.yaml electrician.BrochureViewer). Real PDF rendering is
 * unbuilt: ADR-0001 marks this the highest-risk RN screen and requires a spike first (see also
 * brochure.schema.json pageCount). Until then this renders the prototype's reader UI over
 * placeholder artwork for every page, with working page tracking and zoom.
 */
export function BrochureViewerScreen({ brochureId }: { brochureId: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Stays mounted under later screens, so only claim the light status bar while visible.
  const isFocused = useIsFocused();
  const brochure = getBrochure(brochureId);

  const [zoomIndex, setZoomIndex] = useState(ZOOM_STEPS.indexOf(DEFAULT_ZOOM));
  const [page, setPage] = useState(1);
  const [viewportWidth, setViewportWidth] = useState(0);
  const verticalRef = useRef<ScrollView>(null);
  const horizontalRef = useRef<ScrollView>(null);
  const anchorPageRef = useRef<number | null>(null);

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/catalogue/brochures'));
  const statusBar = isFocused && <StatusBar style="light" />;

  if (!brochure) {
    return (
      <ScreenContainer backgroundColor={color.surface.scannerDark}>
        {statusBar}
        <BackHeader variant="dark" title="Brochure" onBack={goBack} />
        <View style={styles.notFound}>
          <NotFoundState
            variant="dark"
            title="Brochure not found"
            message="This brochure isn’t available any more."
            actionLabel="Back to brochures"
            onAction={goBack}
          />
        </View>
      </ScreenContainer>
    );
  }

  const { pageCount, title } = brochure;
  const scale = ZOOM_STEPS[zoomIndex];
  const pitch = PAGE_HEIGHT * scale + PAGE_GAP;

  const onScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = nativeEvent;
    const atEnd = contentOffset.y + layoutMeasurement.height >= contentSize.height - 2;
    const center = contentOffset.y + layoutMeasurement.height / 2;
    const index = atEnd ? pageCount - 1 : Math.floor((center - PAD + PAGE_GAP / 2) / pitch);
    setPage(Math.min(pageCount, Math.max(1, index + 1)));
  };

  const zoom = (delta: 1 | -1) => {
    const next = zoomIndex + delta;
    if (next < 0 || next >= ZOOM_STEPS.length) return;
    anchorPageRef.current = page;
    setZoomIndex(next);
  };

  // After a zoom the content resizes; keep the page the reader was on in view and centred.
  const onVerticalContentSize = () => {
    const anchor = anchorPageRef.current;
    if (anchor === null) return;
    anchorPageRef.current = null;
    verticalRef.current?.scrollTo({ y: (anchor - 1) * pitch, animated: false });
  };

  const onHorizontalContentSize = (width: number) => {
    if (viewportWidth === 0) return;
    horizontalRef.current?.scrollTo({ x: Math.max(0, (width - viewportWidth) / 2), animated: false });
  };

  const showDownloadUnavailable = () =>
    Alert.alert(
      'Download not available yet',
      'Downloading will be available once brochures are served from the Pantan catalogue.',
    );

  const share = () => {
    Share.share({ message: `${title} — Pantan product brochure` }).catch(() => {});
  };

  const canZoomOut = zoomIndex > 0;
  const canZoomIn = zoomIndex < ZOOM_STEPS.length - 1;
  const pages = Array.from({ length: pageCount }, (_, i) => i + 1);

  return (
    <ScreenContainer backgroundColor={color.surface.scannerDark} edges={['top', 'left', 'right']}>
      {statusBar}
      <BackHeader
        variant="dark"
        onBack={goBack}
        title={
          <View style={styles.titleBlock}>
            <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
              {title}
            </Text>
            <Text style={styles.pageLabel}>
              Page {page} of {pageCount}
            </Text>
          </View>
        }
        right={
          <HeaderIconButton accessibilityLabel="Download PDF" onPress={showDownloadUnavailable}>
            <DownloadIcon size={24} color="#FFFFFF" />
          </HeaderIconButton>
        }
      />

      <ScrollView
        ref={verticalRef}
        style={styles.reader}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onContentSizeChange={onVerticalContentSize}
        onLayout={(e) => setViewportWidth(e.nativeEvent.layout.width)}
      >
        <ScrollView
          ref={horizontalRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.horizontalContent}
          onContentSizeChange={onHorizontalContentSize}
        >
          <View style={styles.pages}>
            {pages.map((n) => (
              <View key={n} style={{ width: PAGE_WIDTH * scale, height: PAGE_HEIGHT * scale }}>
                <View style={[styles.scaled, { transform: [{ scale }] }]}>
                  <BrochurePage brochure={brochure} page={n} />
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
      </ScrollView>

      <View style={[styles.toolbar, { paddingBottom: Math.max(22, insets.bottom) }]}>
        <ToolButton label="Zoom out" disabled={!canZoomOut} onPress={() => zoom(-1)}>
          <ZoomOutIcon size={24} color="#FFFFFF" />
        </ToolButton>
        <ToolButton label="Zoom in" disabled={!canZoomIn} onPress={() => zoom(1)}>
          <ZoomInIcon size={24} color="#FFFFFF" />
        </ToolButton>
        <ToolButton label="Share" onPress={share} showLabel>
          <ShareIcon size={20} color="#FFFFFF" />
        </ToolButton>
        <ToolButton label="Save" onPress={showDownloadUnavailable} showLabel primary>
          <DownloadIcon size={20} color={color.ink.primary} />
        </ToolButton>
      </View>
    </ScreenContainer>
  );
}

type ToolButtonProps = {
  label: string;
  onPress: () => void;
  children: ReactNode;
  disabled?: boolean;
  showLabel?: boolean;
  primary?: boolean;
};

function ToolButton({ label, onPress, children, disabled, showLabel, primary }: ToolButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tool,
        primary && styles.toolPrimary,
        disabled && styles.toolDisabled,
        pressed && styles.pressed,
      ]}
    >
      {children}
      {showLabel && <Text style={[styles.toolLabel, primary && styles.toolLabelPrimary]}>{label}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  notFound: {
    flex: 1,
    padding: 20,
  },
  titleBlock: {
    gap: 1,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 17,
    fontFamily: font.family.extrabold,
  },
  pageLabel: {
    color: color.surface.fillMuted,
    fontSize: 13,
    fontFamily: font.family.medium,
  },
  reader: {
    flex: 1,
    backgroundColor: '#3A3734',
  },
  horizontalContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  pages: {
    padding: PAD,
    gap: PAGE_GAP,
    alignItems: 'center',
  },
  scaled: {
    width: PAGE_WIDTH,
    height: PAGE_HEIGHT,
    transformOrigin: 'top left',
  },
  toolbar: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 12,
    paddingHorizontal: 16,
    backgroundColor: color.surface.scannerDark,
  },
  tool: {
    flex: 1,
    height: 56,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  toolPrimary: {
    backgroundColor: '#FFFFFF',
  },
  toolDisabled: {
    opacity: 0.4,
  },
  toolLabel: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: font.family.bold,
  },
  toolLabelPrimary: {
    color: color.ink.primary,
    fontFamily: font.family.extrabold,
  },
  pressed: {
    opacity: 0.7,
  },
});
