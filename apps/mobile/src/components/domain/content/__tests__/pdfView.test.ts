import {
  loadProgress,
  parseViewerMessage,
  pdfViewProblem,
  pdfViewSource,
  viewerStartScript,
} from '../pdfView';

const url = 'https://p.supabase.co/storage/v1/object/public/catalogue/groups/switches-20261201.pdf';
const kept = 'file:///data/user/0/com.pantan.rewards/files/pdfs/switches/abc/Pantan-switches.pdf';

describe('in-app PDF viewing (ADR-0017)', () => {
  it('draws the copy on the phone when there is one, else streams the URL', () => {
    expect(pdfViewSource(null, kept)).toBeNull();
    expect(pdfViewSource({ fileUrl: url }, null)).toEqual({ kind: 'remote', uri: url });
    expect(pdfViewSource({ fileUrl: url }, undefined)).toEqual({ kind: 'remote', uri: url });
    expect(pdfViewSource({ fileUrl: url }, kept)).toEqual({ kind: 'local', uri: kept });
  });

  it('reads what the viewer page says and ignores anything else', () => {
    expect(parseViewerMessage('{"type":"progress","loaded":10,"total":100}')).toEqual({
      type: 'progress',
      loaded: 10,
      total: 100,
    });
    expect(parseViewerMessage('{"type":"progress","loaded":10}')).toEqual({ type: 'progress', loaded: 10, total: 0 });
    expect(parseViewerMessage('{"type":"loaded","pages":12}')).toEqual({ type: 'loaded', pages: 12 });
    expect(parseViewerMessage('{"type":"shown"}')).toEqual({ type: 'shown' });
    expect(parseViewerMessage('{"type":"page","page":3}')).toEqual({ type: 'page', page: 3 });
    expect(
      parseViewerMessage('{"type":"error","name":"ResponseException","message":"x","status":404,"online":true}'),
    ).toEqual({ type: 'error', name: 'ResponseException', message: 'x', status: 404, online: true });
    expect(parseViewerMessage('{"type":"error","status":"404"}')).toEqual({
      type: 'error',
      name: undefined,
      message: undefined,
      status: undefined,
      online: undefined,
    });

    expect(parseViewerMessage('not json')).toBeNull();
    expect(parseViewerMessage('null')).toBeNull();
    expect(parseViewerMessage('"shown"')).toBeNull();
    expect(parseViewerMessage('{"type":"page","page":0}')).toBeNull();
    expect(parseViewerMessage('{"type":"loaded","pages":"3"}')).toBeNull();
    expect(parseViewerMessage('{"type":"navigate","url":"https://evil.example"}')).toBeNull();
  });

  it('shows load progress from the server length, else the recorded size', () => {
    expect(loadProgress(50, 100)).toBe(0.5);
    expect(loadProgress(100, 100)).toBe(0.99);
    expect(loadProgress(512 * 1024, 0, 1)).toBe(0.5);
    expect(loadProgress(10, 0)).toBe(-1);
    expect(loadProgress(10, 0, 0)).toBe(-1);
  });

  it('says "connect to the internet" only when a streamed file had no answer', () => {
    // As pdf.js reports them in the WebView.
    const offline = { name: 'UnknownErrorException', message: 'Failed to fetch', online: true };
    const xhrOffline = { name: 'ResponseException', message: 'Unexpected server response (0)', status: 0 };
    const missing = { name: 'ResponseException', message: 'Unexpected server response (404)', status: 404 };
    const broken = { name: 'InvalidPDFException', message: 'Invalid PDF structure.', online: false };

    expect(pdfViewProblem('remote', offline)).toBe('offline');
    expect(pdfViewProblem('remote', xhrOffline)).toBe('offline');
    expect(pdfViewProblem('remote', { name: 'Error', message: 'whatever', online: false })).toBe('offline');
    expect(pdfViewProblem('remote', { message: 'net::ERR_INTERNET_DISCONNECTED' })).toBe('offline');

    expect(pdfViewProblem('remote', missing)).toBe('broken');
    expect(pdfViewProblem('remote', { ...missing, status: 500 })).toBe('broken');
    expect(pdfViewProblem('remote', broken)).toBe('broken');
    expect(pdfViewProblem('remote', { name: 'PasswordException', message: 'No password given' })).toBe('broken');
    expect(pdfViewProblem('remote', { name: 'ViewerError', message: 'pdf.js did not load' })).toBe('broken');
    expect(pdfViewProblem('remote', {})).toBe('broken');

    // The copy on the phone needs no internet: any failure means the file is broken.
    expect(pdfViewProblem('local', offline)).toBe('broken');
    expect(pdfViewProblem('local', xhrOffline)).toBe('broken');
  });

  it('hands the source to the viewer page as data, safely', () => {
    const tricky = `${url}?a='b"c</script>\u2028`;
    const script = viewerStartScript({ kind: 'remote', uri: tricky }, { bg: '#3A3734', sizeMb: 2 });
    expect(script).not.toContain('\u2028');
    expect(script.endsWith('true;')).toBe(true);

    const w: { __PANTAN_PDF__?: { url: string; bg: string; size: number }; __pantanStart?: (c: unknown) => void } = {};
    const started: unknown[] = [];
    w.__pantanStart = (c) => started.push(c);
    new Function('window', script)(w);
    expect(w.__PANTAN_PDF__).toEqual({ url: tricky, bg: '#3A3734', size: 2 * 1024 * 1024 });
    expect(started).toEqual([w.__PANTAN_PDF__]);
  });
});
