/**
 * A best-effort page count for a PDF, read from its bytes in the browser, so the admin doesn't have
 * to count pages by hand. It returns null when it can't tell; the panel then asks for the number,
 * and the admin can always correct it.
 *
 * How: every object's dictionary is read, including objects packed in compressed object streams
 * (PDF 1.5+, unpacked with the browser's DecompressionStream). The page tree's root is the
 * `/Type /Pages` node with the largest `/Count`; failing that, the `/Type /Page` leaves are counted.
 * No PDF library is needed for this.
 */

/** Object streams unpacked at most, so a huge or odd file can't keep the tab busy. */
const MAX_OBJECT_STREAMS = 400;

const OBJ_HEADER = /(\d+)\s+\d+\s+obj\b/g;
const STREAM_KEYWORD = /stream(\r\n|\n|\r)/g;
const PAGES_NODE = /\/Type\s*\/Pages(?![A-Za-z0-9])/;
const PAGE_LEAF = /\/Type\s*\/Page(?![A-Za-z0-9])/;

type ObjectStream = { dict: string; start: number; end: number };

export async function pdfPageCount(bytes: Uint8Array<ArrayBuffer>): Promise<number | null> {
  // windows-1252 is one character per byte, so string offsets are byte offsets.
  const text = new TextDecoder('latin1').decode(bytes);
  const dicts = new Map<string, string>();
  const packed: ObjectStream[] = [];

  OBJ_HEADER.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = OBJ_HEADER.exec(text))) {
    const start = m.index + m[0].length;
    let end = text.indexOf('endobj', start);
    if (end < 0) break;
    STREAM_KEYWORD.lastIndex = start;
    const s = STREAM_KEYWORD.exec(text);
    let dict = text.slice(start, end);
    if (s && s.index < end) {
      dict = text.slice(start, s.index);
      const dataStart = s.index + s[0].length;
      const length = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict);
      let dataEnd = length ? dataStart + Number(length[1]) : -1;
      if (dataEnd < 0 || dataEnd > bytes.length || !text.startsWith('endstream', skipSpace(text, dataEnd))) {
        dataEnd = text.indexOf('endstream', dataStart);
        while (dataEnd > dataStart && (text[dataEnd - 1] === '\n' || text[dataEnd - 1] === '\r')) dataEnd--;
      }
      if (dataEnd < dataStart) break;
      if (/\/Type\s*\/ObjStm\b/.test(dict) && packed.length < MAX_OBJECT_STREAMS) {
        packed.push({ dict, start: dataStart, end: dataEnd });
      }
      // The object ends after its stream; binary data never counts as an object.
      end = text.indexOf('endobj', dataEnd);
      if (end < 0) break;
    }
    dicts.set(m[1], dict);
    OBJ_HEADER.lastIndex = end + 6;
  }

  for (const stream of packed) {
    if (!/\/FlateDecode\b/.test(stream.dict)) continue;
    const data = await inflate(bytes.subarray(stream.start, stream.end));
    if (!data) continue;
    for (const [num, dict] of unpack(stream.dict, new TextDecoder('latin1').decode(data))) {
      if (!dicts.has(num)) dicts.set(num, dict);
    }
  }

  let root = 0;
  let leaves = 0;
  for (const dict of dicts.values()) {
    if (PAGES_NODE.test(dict)) {
      const count = /\/Count\s+(\d+)/.exec(dict);
      if (count) root = Math.max(root, Number(count[1]));
    } else if (PAGE_LEAF.test(dict)) {
      leaves++;
    }
  }
  const pages = root || leaves;
  return pages > 0 ? pages : null;
}

function skipSpace(text: string, i: number): number {
  while (i < text.length && /\s/.test(text[i])) i++;
  return i;
}

/** The objects in one object stream: a header of "number offset" pairs, then the objects from /First. */
function unpack(dict: string, body: string): [string, string][] {
  const n = /\/N\s+(\d+)/.exec(dict);
  const first = /\/First\s+(\d+)/.exec(dict);
  if (!n || !first) return [];
  const from = Number(first[1]);
  const header = body.slice(0, from).trim().split(/\s+/).map(Number);
  const out: [string, string][] = [];
  for (let i = 0; i < Number(n[1]) && 2 * i + 1 < header.length; i++) {
    const at = from + header[2 * i + 1];
    const next = 2 * i + 3 < header.length ? from + header[2 * i + 3] : body.length;
    if (Number.isFinite(at) && Number.isFinite(next)) out.push([String(header[2 * i]), body.slice(at, next)]);
  }
  return out;
}

/** zlib (FlateDecode) data, or null if the browser can't unpack it. Keeps what came out before any error. */
async function inflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer> | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  const stream = new DecompressionStream('deflate');
  const writer = stream.writable.getWriter();
  writer.write(data).catch(() => undefined);
  writer.close().catch(() => undefined);
  const reader = stream.readable.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
  } catch {
    // Trailing bytes after the compressed data, or damage further on: use what was unpacked.
  }
  if (total === 0) return null;
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
