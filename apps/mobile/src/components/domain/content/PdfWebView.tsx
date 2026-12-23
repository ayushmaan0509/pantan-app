import { Asset } from 'expo-asset';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { ShouldStartLoadRequest, WebViewMessageEvent } from 'react-native-webview/lib/WebViewTypes';

import { Icon } from '@/components/icons';
import { Button, Txt } from '@/components/ui';
import { colors } from '@/theme';

import {
  loadProgress,
  parseViewerMessage,
  type PdfViewProblem,
  pdfViewProblem,
  type PdfViewSource,
  viewerStartScript,
} from './pdfView';

/** The viewer page: pdf.js inlined (scripts/build-pdf-viewer.mjs); metro.config.js bundles `.html`. */
const VIEWER_HTML = require('../../../../assets/pdf-viewer/viewer.html');

/** The viewer page as a file:// URI; copied out of the app once per launch, like the sample PDFs. */
let viewerUri: Promise<string> | null = null;
function loadViewer(): Promise<string> {
  viewerUri ??= Asset.fromModule(VIEWER_HTML)
    .downloadAsync()
    .then((a) => a.localUri ?? a.uri)
    .catch((e: unknown) => {
      viewerUri = null;
      throw e;
    });
  return viewerUri;
}

/** Only the viewer page itself loads; nothing navigates away or opens another app. */
const stayOnPage = (r: ShouldStartLoadRequest) => r.url.startsWith('file://') || r.url === 'about:blank';

/**
 * An uploaded PDF drawn inside the app (ADR-0017): pdf.js in a WebView streams it from its URL,
 * or reads the copy on the phone, fitted to the width with vertical scrolling and pinch zoom.
 * Viewing never saves the file. Until the first page shows there's a loading note; a failure
 * shows ADR-0017's message with Try again (`onRetry`, which may pick a newly saved copy).
 */
export function PdfWebView({
  source,
  sizeMb,
  onPages,
  onPage,
  onRetry,
}: {
  source: PdfViewSource;
  sizeMb?: number;
  /** The page count, once the PDF has loaded. */
  onPages?: (total: number) => void;
  /** The page being read, as it changes. */
  onPage?: (page: number) => void;
  onRetry: () => void;
}) {
  const { t } = useTranslation('custom');
  const [html, setHtml] = useState<string | null>(null);
  const [problem, setProblem] = useState<PdfViewProblem | null>(null);
  const [shown, setShown] = useState(false);
  const [progress, setProgress] = useState<number | undefined>(undefined);

  useEffect(() => {
    let live = true;
    loadViewer().then(
      (uri) => live && setHtml(uri),
      () => live && setProblem('broken'),
    );
    return () => {
      live = false;
    };
  }, []);

  const start = useMemo(() => viewerStartScript(source, { bg: colors.pdfCanvas, sizeMb }), [source, sizeMb]);

  const onMessage = useCallback(
    (e: WebViewMessageEvent) => {
      const m = parseViewerMessage(e.nativeEvent.data);
      if (!m) return;
      switch (m.type) {
        case 'progress':
          setProgress(loadProgress(m.loaded, m.total, sizeMb));
          break;
        case 'loaded':
          onPages?.(m.pages);
          break;
        case 'shown':
          setShown(true);
          break;
        case 'page':
          onPage?.(m.page);
          break;
        case 'error':
          setProblem(pdfViewProblem(source.kind, m));
          break;
      }
    },
    [source.kind, sizeMb, onPages, onPage],
  );

  const broke = useCallback(() => setProblem('broken'), []);

  if (problem) {
    return (
      <View style={styles.center}>
        <View style={styles.card} accessibilityRole="alert">
          <Icon name="alert" size={28} color={colors.errorText} strokeWidth={2.4} />
          <Txt s={16} w={700} lh={1.4} align="center">
            {problem === 'offline' ? t('pdf.viewOffline') : t('pdf.viewBroken')}
          </Txt>
          <Button label={t('pdf.tryAgain')} variant="secondary" onPress={onRetry} style={styles.retry} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      {html ? (
        <WebView
          source={{ uri: html }}
          style={styles.web}
          containerStyle={styles.web}
          originWhitelist={['*']}
          onShouldStartLoadWithRequest={stayOnPage}
          javaScriptEnabled
          domStorageEnabled={false}
          allowFileAccess
          allowFileAccessFromFileURLs
          mixedContentMode="never"
          setSupportMultipleWindows={false}
          setBuiltInZoomControls
          setDisplayZoomControls={false}
          textZoom={100}
          overScrollMode="never"
          injectedJavaScriptBeforeContentLoaded={start}
          // Belt and braces: where the early script isn't supported, start once the page loaded.
          injectedJavaScript={start}
          onMessage={onMessage}
          onError={broke}
          onRenderProcessGone={broke}
          webviewDebuggingEnabled={__DEV__}
        />
      ) : null}
      {shown ? null : (
        <View style={styles.loading} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.white} size="large" />
          <Txt s={14} w={700} c={colors.white}>
            {progress !== undefined && progress >= 0
              ? t('pdf.loadingPct', { percent: Math.round(progress * 100) })
              : t('pdf.loading')}
          </Txt>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  web: { flex: 1, backgroundColor: colors.pdfCanvas },
  loading: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: colors.pdfCanvas,
    pointerEvents: 'none',
  },
  center: { flex: 1, padding: 20 },
  card: {
    alignItems: 'center',
    gap: 10,
    padding: 22,
    borderRadius: 20,
    backgroundColor: colors.white,
  },
  retry: { alignSelf: 'stretch', marginTop: 4 },
});
