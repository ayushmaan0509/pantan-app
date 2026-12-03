import './Customise.css';

import { useData } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { StorageUsage } from '@/api/types';
import { fileSize, num } from '@/lib/format';
import { ErrorBanner, Icon } from '@/ui';

/**
 * How much of the 500 MB for banner pictures and PDFs is used (ADR-0012 §5). Read once when a
 * customisation page opens, and again after an upload or delete.
 */
export function useStorageUsage() {
  return useData(['admin_storage_usage'], adminApi.storageUsage);
}

/** Bytes left before the cap, or undefined while unknown. */
export function storageLeft(usage: StorageUsage | undefined): number | undefined {
  return usage ? usage.capBytes - usage.customisationBytes : undefined;
}

/** The two buckets, in the meter's order. Colours are in Customise.css (.cu-seg-*). */
const BUCKETS: { id: 'banners' | 'catalogue'; name: string }[] = [
  { id: 'banners', name: 'Banner pictures' },
  { id: 'catalogue', name: 'PDFs' },
];

function share(bytes: number, cap: number): string {
  if (cap <= 0) return '0%';
  const pct = (bytes / cap) * 100;
  return bytes > 0 && pct < 1 ? '<1%' : `${Math.round(pct)}%`;
}

export function StorageMeter({ q }: { q: ReturnType<typeof useStorageUsage> }) {
  const u = q.data;
  if (!u) {
    return q.error ? (
      <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />
    ) : (
      <section className="cu-storage" aria-busy="true">
        <span className="cu-tile cu-tile-ink">
          <Icon name="storage" />
        </span>
        <div className="cu-storage-main">
          <div className="cu-storage-head">
            <strong>Storage for pictures and PDFs</strong>
          </div>
          <div className="cu-meter" />
        </div>
      </section>
    );
  }
  const cap = u.capBytes;
  const used = u.customisationBytes;
  const pct = cap > 0 ? used / cap : 0;
  const rows = BUCKETS.map((b) => {
    const bucket = u.buckets.find((x) => x.id === b.id);
    const bytes = bucket?.bytes ?? 0;
    const files = bucket?.files ?? 0;
    return { ...b, bytes, files, tip: `${b.name}: ${num(files)} ${files === 1 ? 'file' : 'files'}, ${fileSize(bytes)} (${share(bytes, cap)} of ${fileSize(cap)})` };
  });
  const state = pct >= 0.9 ? { text: 'Almost full', tone: 'red' } : pct >= 0.75 ? { text: 'Getting full', tone: 'amber' } : null;

  return (
    <section className="cu-storage">
      <span className="cu-tile cu-tile-ink">
        <Icon name="storage" />
      </span>
      <div className="cu-storage-main">
        <div className="cu-storage-head">
          <strong>Storage for pictures and PDFs</strong>
          {state ? <span className={`cu-pill cu-pill-${state.tone}`}>{state.text}</span> : null}
          <span className="cu-storage-total">
            {fileSize(used)} of {fileSize(cap)} used · {share(used, cap)}
          </span>
        </div>
        <div
          className="cu-meter"
          role="meter"
          aria-valuemin={0}
          aria-valuemax={cap}
          aria-valuenow={used}
          aria-valuetext={`${fileSize(used)} of ${fileSize(cap)} used. ${rows.map((r) => r.tip).join('. ')}.`}
        >
          {rows.map((r) =>
            r.bytes > 0 ? (
              <span key={r.id} className={`cu-seg cu-seg-${r.id}`} style={{ width: `${Math.max((r.bytes / cap) * 100, 0.6)}%` }} title={r.tip} />
            ) : null,
          )}
        </div>
        <ul className="cu-storage-legend">
          {rows.map((r) => (
            <li key={r.id} title={r.tip}>
              <span className={`cu-swatch cu-seg-${r.id}`} />
              {r.name} · {num(r.files)} {r.files === 1 ? 'file' : 'files'} · {fileSize(r.bytes)}
            </li>
          ))}
          <li>{fileSize(Math.max(cap - used, 0))} free</li>
        </ul>
      </div>
    </section>
  );
}
