/**
 * Where uploaded PDFs are kept on the phone (ADR-0012 §2). Pure functions, so they're testable
 * without the file system.
 */

/**
 * A PDF Pantan uploaded from the admin panel. Without a `fileUrl` the bundled sample is used,
 * exactly as before.
 */
export type UploadedPdf = {
  /** The document id (CategoryPdf.docId, Brochure.docId, PdfDocument.id): one folder each. */
  docKey: string;
  /** Public URL of this version. A new upload always has a new URL (CONTRACT-0012-0013). */
  fileUrl: string;
  /** For the progress estimate when the server sends no length. */
  sizeMb?: number;
};

/** The upload for a document, category or brochure, or null when it has none (bundled sample). */
export function uploadedPdf(
  docKey: string | undefined,
  item: { fileUrl?: string; sizeMb?: number } | undefined,
): UploadedPdf | null {
  if (!docKey || !item?.fileUrl) return null;
  return { docKey, fileUrl: item.fileUrl, sizeMb: item.sizeMb };
}

/**
 * The prefs `downloads` key for an uploaded document. Prefixed so it never meets a bundled
 * sample's key: "switches" can be both a sample and a document id.
 */
export function uploadDownloadKey(docKey: string): string {
  return `upload:${docKey}`;
}

/**
 * Whether the user downloaded this version of an upload (ADR-0017). A copy on the phone isn't
 * enough: Share keeps one (ADR-0012 §2), and so did opening a PDF before ADR-0017. Those copies
 * still serve viewing and sharing, but Download stays on offer until the user taps it. Only the
 * copy Download recorded counts, so a new upload (a new kept file) offers Download again.
 */
export function isUploadDownloaded(
  downloads: Readonly<Record<string, string>>,
  docKey: string,
  keptUri: string | null | undefined,
): boolean {
  return Boolean(keptUri) && downloads[uploadDownloadKey(docKey)] === keptUri;
}

/** Short, stable hash (djb2, base 36). The kept file lives under the hash of its URL. */
export function urlHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Letters, digits, "_" and "-" only, so a document id is always a safe folder name. */
export function safeName(s: string): string {
  const out = s
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return out || 'document';
}

/**
 * The kept file's path under the app's documents folder:
 * pdfs/{docKey}/{hash of URL}/Pantan-{docKey}.pdf. A new upload (new URL) lands in a new folder,
 * so it downloads again; the same URL is never downloaded twice.
 */
export function uploadedPdfPath(p: Pick<UploadedPdf, 'docKey' | 'fileUrl'>): string[] {
  const key = safeName(p.docKey);
  return ['pdfs', key, urlHash(p.fileUrl), `Pantan-${key}.pdf`];
}
