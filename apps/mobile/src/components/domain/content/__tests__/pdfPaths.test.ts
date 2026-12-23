import { pictureBannerTarget } from '../../home/bannerLinks';
import {
  isUploadDownloaded,
  safeName,
  uploadDownloadKey,
  uploadedPdf,
  uploadedPdfPath,
  urlHash,
} from '../pdfPaths';

describe('uploaded PDFs (ADR-0012 §2)', () => {
  const url = 'https://p.supabase.co/storage/v1/object/public/catalogue/groups/switches-20261201.pdf';

  it('uses the bundled sample when there is no upload', () => {
    expect(uploadedPdf('switches', {})).toBeNull();
    expect(uploadedPdf('switches', undefined)).toBeNull();
    expect(uploadedPdf(undefined, { fileUrl: url })).toBeNull();
    expect(uploadedPdf('switches', { fileUrl: url, sizeMb: 2.4 })).toEqual({ docKey: 'switches', fileUrl: url, sizeMb: 2.4 });
  });

  it('keeps the same URL at the same path, and a new upload somewhere new', () => {
    const a = uploadedPdfPath({ docKey: 'switches', fileUrl: url });
    expect(a).toEqual(uploadedPdfPath({ docKey: 'switches', fileUrl: url }));
    expect(a[0]).toBe('pdfs');
    expect(a[1]).toBe('switches');
    expect(a[3]).toBe('Pantan-switches.pdf');
    const b = uploadedPdfPath({ docKey: 'switches', fileUrl: url.replace('20261201', '20261215') });
    expect(b[1]).toBe(a[1]);
    expect(b[2]).not.toBe(a[2]);
  });

  it('makes safe folder and file names', () => {
    expect(safeName('brochure-00012')).toBe('brochure-00012');
    expect(safeName('../all products/')).toBe('all-products');
    expect(safeName('')).toBe('document');
    expect(urlHash('x')).toMatch(/^[0-9a-z]+$/);
  });
});

describe('Download state of an uploaded PDF (ADR-0017)', () => {
  const kept = 'file:///data/user/0/app/files/pdfs/switches/abc/Pantan-switches.pdf';

  it('keeps upload keys apart from the bundled samples', () => {
    expect(uploadDownloadKey('switches')).not.toBe('switches');
  });

  it('offers Download while the copy on the phone came from Share or an older app', () => {
    expect(isUploadDownloaded({}, 'switches', kept)).toBe(false);
    // A bundled sample downloaded under the same id doesn't count.
    expect(isUploadDownloaded({ switches: 'file:///x/pantan-switches.pdf' }, 'switches', kept)).toBe(false);
  });

  it('is downloaded once Download recorded this copy, and offers it again for a new upload', () => {
    const downloads = { [uploadDownloadKey('switches')]: kept };
    expect(isUploadDownloaded(downloads, 'switches', kept)).toBe(true);
    expect(isUploadDownloaded(downloads, 'switches', kept.replace('/abc/', '/def/'))).toBe(false);
    // The file is gone from the phone.
    expect(isUploadDownloaded(downloads, 'switches', null)).toBe(false);
    expect(isUploadDownloaded(downloads, 'sockets', kept)).toBe(false);
  });
});

describe('picture banner links (ADR-0012 §1)', () => {
  it('sends a dealer to his own scanner and gives a distributor nothing to scan', () => {
    expect(pictureBannerTarget({ screen: 'Scan' }, 'ELECTRICIAN')).toEqual({ screen: 'Scan' });
    expect(pictureBannerTarget({ screen: 'Scan' }, 'DEALER')).toEqual({ screen: 'DealerScan' });
    expect(pictureBannerTarget({ screen: 'Scan' }, 'DISTRIBUTOR')).toBeNull();
  });

  it('passes other links through and opens nothing without one', () => {
    const group = { screen: 'CategoryProducts', params: { category: 'switches' } };
    expect(pictureBannerTarget(group, 'DEALER')).toBe(group);
    expect(pictureBannerTarget(undefined, 'ELECTRICIAN')).toBeNull();
  });
});
