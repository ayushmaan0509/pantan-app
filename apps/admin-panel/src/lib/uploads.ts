import { ApiError } from '@/api/client';
import { fileSize } from '@/lib/format';
import { pdfPageCount } from '@/lib/pdfPages';
import { supabase } from '@/lib/supabase';

/**
 * Banner pictures and PDFs (ADR-0012 §1, §2, §5). Files are checked here before they're sent, then
 * uploaded straight to Storage with the admin's own session (only admins may write to these
 * buckets), and only then saved through an admin operation.
 *
 * Storage paths (supabase/CONTRACT-0012-0013.md): every new version gets a new path, because the app
 * caches by URL and re-downloads only when the URL changes. The file it replaces is deleted once the
 * new one is saved.
 *   banners    home/<label>-<time>.<jpg|png|webp>
 *   catalogue  groups/<group id>-<time>.pdf, all/catalogue-<time>.pdf, brochures/<title>-<time>.pdf
 */

type Bucket = 'banners' | 'catalogue';

/** The buckets' own limits: pictures 300 KB, PDFs 8 MB. */
const IMAGE_MAX_BYTES = 300 * 1024;
const PDF_MAX_BYTES = 8 * 1024 * 1024;
/** The banner card's size in the app; pictures fill it. */
export const BANNER_WIDTH = 1080;
export const BANNER_HEIGHT = 600;

type ImageType = { mime: 'image/jpeg' | 'image/png' | 'image/webp'; ext: 'jpg' | 'png' | 'webp' };

export type CheckedImage = ImageType & { file: File; width: number; height: number; dataUrl: string };
export type CheckedPdf = { file: File; sizeMb: number; pages: number | null };

/** The picture's real type, from its first bytes rather than its name. */
function imageType(head: Uint8Array): ImageType | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...head.subarray(from, to));
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (head[0] === 0x89 && ascii(1, 4) === 'PNG') return { mime: 'image/png', ext: 'png' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  return null;
}

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(file);
  });
}

function imageSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('decode failed'));
    img.src = src;
  });
}

/** A banner picture: JPG, PNG or WebP, at most 300 KB, with its real size in pixels. Throws a ready-to-show message. */
export async function checkImage(file: File): Promise<CheckedImage> {
  const type = imageType(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (!type) throw new Error(`"${file.name}" isn't a JPG, PNG or WebP picture. Choose one of those.`);
  if (file.size > IMAGE_MAX_BYTES) {
    throw new Error(
      `This picture is ${fileSize(file.size)}; banners can be at most 300 KB. Save it smaller, e.g. as WebP or a JPG at lower quality, and choose it again.`,
    );
  }
  try {
    const dataUrl = await readDataUrl(file);
    return { ...type, file, dataUrl, ...(await imageSize(dataUrl)) };
  } catch {
    throw new Error(`"${file.name}" couldn't be opened. It may be damaged; try saving it again.`);
  }
}

/** A PDF of at most 8 MB, with its size in MB and, if it can be read, its page count. Throws a ready-to-show message. */
export async function checkPdf(file: File): Promise<CheckedPdf> {
  if (file.size > PDF_MAX_BYTES) {
    throw new Error(`This PDF is ${fileSize(file.size)}; PDFs can be at most 8 MB. Make it smaller (e.g. "Reduce file size" when exporting) and choose it again.`);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  if (bytes.length === 0 || !head.includes('%PDF-')) throw new Error(`"${file.name}" isn't a PDF. Choose a PDF file.`);
  let pages: number | null = null;
  try {
    pages = await pdfPageCount(bytes);
  } catch {
    // Unreadable structure: the admin types the page count.
  }
  return { file, sizeMb: Math.max(0.01, Math.round((file.size / 1048576) * 100) / 100), pages };
}

// ------------------------------------------------------------------ paths

/** "Diwali Offer 2026!" → "diwali-offer-2026". */
function slug(text: string, fallback: string): string {
  const s = text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return s || fallback;
}

/** "20261201-064530-k3x": UTC time plus a little randomness, so two uploads never share a path. */
function stamp(): string {
  const t = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return `${t}-${Math.random().toString(36).slice(2, 5)}`;
}

export const paths = {
  banner: (label: string, ext: string) => `home/${slug(label, 'banner')}-${stamp()}.${ext}`,
  /** groupId 'all' is the "All products" catalogue. */
  groupPdf: (groupId: string) => (groupId === 'all' ? `all/catalogue-${stamp()}.pdf` : `groups/${slug(groupId, 'group')}-${stamp()}.pdf`),
  brochure: (title: string) => `brochures/${slug(title, 'brochure')}-${stamp()}.pdf`,
};

// ------------------------------------------------------------------ upload, save, tidy up

async function upload(bucket: Bucket, path: string, file: File, contentType: string): Promise<void> {
  // A path is used once, so the file can be cached for a long time.
  const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType, cacheControl: '31536000', upsert: false });
  if (error) throw new Error(`The file couldn't be uploaded: ${error.message}`);
}

/** Deletes a file; returns why it couldn't, or null. Never throws: the change it follows is already saved. */
async function remove(bucket: Bucket, path: string): Promise<string | null> {
  try {
    const { error } = await supabase.storage.from(bucket).remove([path]);
    return error ? error.message : null;
  } catch (e) {
    return e instanceof Error ? e.message : 'unknown error';
  }
}

function leftover(path: string, why: string): string {
  return `Saved, but the old file ${path} couldn't be deleted from storage (${why}). It still counts towards the 500 MB.`;
}

/**
 * Uploads a file and saves it with `save(path)`. If the server refuses the save, the new upload is
 * deleted again so no stray file is left. Once saved, the file it replaces is deleted. Returns a
 * warning when that last clean-up failed.
 *
 * A network failure during the save is different: the server may have saved it before the
 * connection dropped. The new file is then kept, because deleting it could leave a saved banner or
 * PDF pointing at a missing file; at worst it's an unused file in storage.
 */
export async function uploadAndSave<R>(
  bucket: Bucket,
  next: { path: string; file: File; contentType: string },
  save: (path: string) => Promise<R>,
  replaces?: string | null,
): Promise<{ result: R; warning: string | null }> {
  await upload(bucket, next.path, next.file, next.contentType);
  let result: R;
  try {
    result = await save(next.path);
  } catch (e) {
    if (e instanceof ApiError && e.code !== 'NETWORK') await remove(bucket, next.path);
    throw e;
  }
  const why = replaces && replaces !== next.path ? await remove(bucket, replaces) : null;
  return { result, warning: why && replaces ? leftover(replaces, why) : null };
}

/** Runs `forget` (the admin operation), then deletes the file it pointed to. Returns a warning when that failed. */
export async function forgetAndDelete(bucket: Bucket, path: string | null | undefined, forget: () => Promise<unknown>): Promise<string | null> {
  await forget();
  if (!path) return null;
  const why = await remove(bucket, path);
  return why ? `Done, but the file ${path} couldn't be deleted from storage (${why}). It still counts towards the 500 MB.` : null;
}
