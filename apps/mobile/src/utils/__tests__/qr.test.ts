import { ids } from '../ids';
import { normaliseCode, parseQr } from '../qr';

describe('electrician IDs (ADR-0021)', () => {
  test('new IDs are EL-1xxxx', () => {
    for (let i = 0; i < 20; i++) expect(ids.electrician()).toMatch(/^EL-1\d{4}$/);
  });

  test('EL- and old PAN- electrician IDs read as EL-', () => {
    for (const raw of ['EL-10245', 'el10245', ' el-10245 ', 'PAN-10245', 'pan10245', 'PAN 10245']) {
      expect(normaliseCode(raw)).toBe('EL-10245');
    }
  });

  test('product codes, dealers and distributors are unchanged', () => {
    expect(normaliseCode('pan7100000zzah0')).toBe('PAN-7100-000Z-ZAH0');
    expect(normaliseCode('PAN-1234-5678-9ABC')).toBe('PAN-1234-5678-9ABC');
    expect(normaliseCode('dl2231')).toBe('DL-2231');
    expect(normaliseCode('DS-0417')).toBe('DS-0417');
    expect(normaliseCode('PAN-1024')).toBe('PAN-1024');
    expect(parseQr('PAN-7100-000Z-ZAH0')).toEqual({ kind: 'PRODUCT', id: 'PAN-7100-000Z-ZAH0' });
  });

  test('an electrician ID is never a QR anyone scans', () => {
    expect(parseQr('EL-10245')).toEqual({ kind: 'INVALID' });
    expect(parseQr('PAN-10245')).toEqual({ kind: 'INVALID' });
  });
});

describe('code prefixes (ADR-0026)', () => {
  test('any 2–4 letter prefix reads as a code, dashes optional, I/L/O as 1/1/0 after the prefix', () => {
    expect(normaliseCode('ptn7100000zzah0')).toBe('PTN-7100-000Z-ZAH0');
    expect(normaliseCode(' pt-71oo-ooOZ-ZAHl ')).toBe('PT-7100-000Z-ZAH1');
    expect(normaliseCode('ABCD 7100 000Z ZAH0')).toBe('ABCD-7100-000Z-ZAH0');
    expect(normaliseCode('OIL-7100-000Z-ZAH0')).toBe('OIL-7100-000Z-ZAH0');
    expect(parseQr('PTN-7100-000Z-ZAH0')).toEqual({ kind: 'PRODUCT', id: 'PTN-7100-000Z-ZAH0' });
    expect(parseQr('PANTAN:P:ptn7100000zzah0')).toEqual({ kind: 'PRODUCT', id: 'PTN-7100-000Z-ZAH0' });
  });

  test('a code still has exactly 12 characters after a 2–4 letter prefix', () => {
    expect(parseQr('ABCDE-7100-000Z-ZAH0')).toEqual({ kind: 'INVALID' });
    expect(parseQr('P-7100-000Z-ZAH0')).toEqual({ kind: 'INVALID' });
    expect(parseQr('PTN-7100-000Z-ZAH')).toEqual({ kind: 'INVALID' });
    expect(parseQr('PT1-7100-000Z-ZAH0')).toEqual({ kind: 'INVALID' });
  });

  test('IDs never read as codes: electrician 5 digits, dealer and distributor 4', () => {
    expect(normaliseCode('pan10245')).toBe('EL-10245');
    expect(parseQr('DL-2231')).toEqual({ kind: 'DEALER', id: 'DL-2231' });
    expect(parseQr('ds0417')).toEqual({ kind: 'DISTRIBUTOR', id: 'DS-0417' });
    expect(parseQr('PANTAN:D:DL-2231')).toEqual({ kind: 'DEALER', id: 'DL-2231' });
    expect(parseQr('EL-10245')).toEqual({ kind: 'INVALID' });
  });
});
