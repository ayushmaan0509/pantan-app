/**
 * The in-app PDF viewer's logic (ADR-0017), kept pure so it's testable without a WebView: which
 * file to show, what the viewer page (assets/pdf-viewer/viewer.html) says back, and which
 * problem to show when it can't draw the PDF.
 */
import type { UploadedPdf } from './pdfPaths';

/** What the viewer draws: the copy on the phone, or the upload streamed from its URL. */
export type PdfViewSource = { kind: 'local' | 'remote'; uri: string };

/**
 * The kept copy when this version is already on the phone (it works offline), else the upload's
 * URL. Viewing never saves the file; only Download does.
 */
export function pdfViewSource(
  upload: Pick<UploadedPdf, 'fileUrl'> | null,
  keptUri: string | null | undefined,
): PdfViewSource | null {
  if (!upload) return null;
  return keptUri ? { kind: 'local', uri: keptUri } : { kind: 'remote', uri: upload.fileUrl };
}

/** What viewer.html posts back (ReactNativeWebView.postMessage, JSON). */
export type ViewerMessage =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'loaded'; pages: number }
  | { type: 'shown' }
  | { type: 'page'; page: number }
  | { type: 'error'; name?: string; message?: string; status?: number; online?: boolean };

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

/** Parses a message from the viewer; anything malformed or unknown is null. */
export function parseViewerMessage(data: string): ViewerMessage | null {
  let m: unknown;
  try {
    m = JSON.parse(data);
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  switch (o.type) {
    case 'progress':
      return num(o.loaded) ? { type: 'progress', loaded: o.loaded, total: num(o.total) ? o.total : 0 } : null;
    case 'loaded':
      return num(o.pages) && o.pages > 0 ? { type: 'loaded', pages: Math.floor(o.pages) } : null;
    case 'shown':
      return { type: 'shown' };
    case 'page':
      return num(o.page) && o.page > 0 ? { type: 'page', page: Math.floor(o.page) } : null;
    case 'error':
      return {
        type: 'error',
        name: str(o.name),
        message: str(o.message),
        status: num(o.status) ? o.status : undefined,
        online: typeof o.online === 'boolean' ? o.online : undefined,
      };
    default:
      return null;
  }
}

/**
 * Load progress for the label: 0–1, or -1 when the size isn't known (as progressLabel expects).
 * The server's length, else the size Pantan's upload recorded.
 */
export function loadProgress(loaded: number, total: number, sizeMb?: number): number {
  const size = total > 0 ? total : (sizeMb ?? 0) * 1024 * 1024;
  return size > 0 ? Math.min(0.99, Math.max(0, loaded / size)) : -1;
}

/** ADR-0017's two problems: no internet for a file that isn't on the phone, or a broken file. */
export type PdfViewProblem = 'offline' | 'broken';

/** pdf.js errors that mean the file itself is bad, however it arrived. */
const BAD_FILE = new Set(['InvalidPDFException', 'FormatError', 'PasswordException']);
/** Network failures as the WebView reports them ("Failed to fetch", net::ERR_…). */
const NETWORK = /failed to fetch|network|load failed|err_(internet|name|connection|address|timed)|timed? ?out/i;

/**
 * Which problem to show for a viewer error. A copy on the phone can only be broken. For a URL,
 * a server answer (404, 500…) means the file can't be opened; no answer at all, or the phone
 * being offline, means there's no internet.
 */
export function pdfViewProblem(
  kind: PdfViewSource['kind'],
  e: { name?: string; message?: string; status?: number; online?: boolean },
): PdfViewProblem {
  if (kind === 'local') return 'broken';
  if (e.name && BAD_FILE.has(e.name)) return 'broken';
  if (e.online === false) return 'offline';
  if (e.status !== undefined) return e.status === 0 ? 'offline' : 'broken';
  return e.message && NETWORK.test(e.message) ? 'offline' : 'broken';
}

/** Hands the source to viewer.html; safe to run more than once (it starts only once). */
export function viewerStartScript(source: PdfViewSource, opts: { bg: string; sizeMb?: number }): string {
  const cfg = JSON.stringify({ url: source.uri, bg: opts.bg, size: (opts.sizeMb ?? 0) * 1024 * 1024 })
    // JSON is valid JS, but keep the line separators out of the script text anyway.
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return `window.__PANTAN_PDF__ = ${cfg}; if (window.__pantanStart) window.__pantanStart(window.__PANTAN_PDF__); true;`;
}
