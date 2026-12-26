import './Customise.css';

import { useState } from 'react';

import { useAction } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { CreateProductArgs, GroupRow, ProductRow, UpdateProductArgs } from '@/api/types';
import { num } from '@/lib/format';
import { earns, MAX_MRP, MAX_POINTS, parseWhole, pointsText } from '@/lib/points';
import { Button, Dialog, ErrorBanner, Field, Icon, Notice, Select, ToggleField } from '@/ui';

/**
 * Create a product (a new model number) or edit one (ADR-0012 §3, ADR-0013). The model number and
 * the QR number never change once saved, because printed codes depend on them; products are never
 * deleted, only switched off. Only the fields that changed are sent.
 *
 * ADR-0026: "units per carton" (1 to 2,000) sets how many dealer carton codes a new batch gets,
 * ⌈boxes ÷ units⌉. Batches already made keep the ratio they were made with. The picture is set from
 * the Picture column of the products list.
 */

const NAME_MAX = 80;
const FULL_NAME_MAX = 200;
const SERIES_MAX = 40;
const DESCRIPTION_MAX = 2000;
const SPECS_MAX = 30;
const SPEC_LABEL_MAX = 60;
const SPEC_VALUE_MAX = 200;
const MODEL = /^P-\d{3,4}[A-Z]?$/;
/** app.arg_units_per_carton's limit (ADR-0026 §1). */
const MAX_UNITS = 2000;

type Spec = { key: number; label: string; value: string };
type Specs = { label: string; value: string }[];

let nextKey = 1;
const withKeys = (specs: Specs): Spec[] => specs.map((s) => ({ ...s, key: nextKey++ }));

/** The rows to save: trimmed, blank rows dropped. Undefined if a row has a value but no label. */
function cleanSpecs(rows: Spec[]): Specs | undefined {
  const out: Specs = [];
  for (const r of rows) {
    const label = r.label.trim();
    const value = r.value.trim();
    if (!label && !value) continue;
    if (!label) return undefined;
    out.push({ label, value });
  }
  return out;
}

function sameSpecs(a: Specs, b: Specs): boolean {
  return a.length === b.length && a.every((s, i) => s.label === b[i].label && s.value === b[i].value);
}

/** What one scan credits, in words, by the same rule as app.sku_points and qr.check. */
function earning(who: 'Electricians' | 'Dealers', code: string, points: number | null, own: boolean): string {
  if (points === null) return `${who}: the ${code} earns nothing, because neither the product nor its group has points set.`;
  if (points === 0) return `${who}: the ${code} credits 0 points, so it earns nothing.`;
  return `${who}: ${num(points)} points per ${code}${own ? '' : " (the group's default)"}.`;
}

export function ProductDialog({
  product,
  groups,
  groupId: startGroup,
  onClose,
  onDone,
}: {
  /** Null = a new product. */
  product: ProductRow | null;
  groups: GroupRow[];
  /** The group a new product starts in. */
  groupId: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const p = product;
  const [idText, setIdText] = useState('');
  const [groupId, setGroupId] = useState(p?.groupId ?? startGroup);
  const [name, setName] = useState(p?.name ?? '');
  const [fullName, setFullName] = useState(p?.fullName ?? '');
  const [series, setSeries] = useState(p?.series ?? '');
  const [description, setDescription] = useState(p?.description ?? '');
  const [specs, setSpecs] = useState<Spec[]>(() => withKeys(p?.specs ?? []));
  const [pointsInput, setPointsInput] = useState(p ? pointsText(p.points) : '');
  const [dealerInput, setDealerInput] = useState(p ? pointsText(p.dealerPoints) : '');
  const [mrpInput, setMrpInput] = useState(p ? pointsText(p.mrp) : '');
  const [unitsInput, setUnitsInput] = useState(String(p?.unitsPerCarton ?? 1));
  const [earnsPoints, setEarnsPoints] = useState(p?.earnsPoints ?? true);
  const [active, setActive] = useState(p?.active ?? true);

  const create = useAction(adminApi.createProduct, (row) =>
    onDone(`Created ${row.id} ${row.name} (QR number ${row.qrNo}). Generate its labels on the QR batches page.`),
  );
  const update = useAction(adminApi.updateProduct, () => onDone(`Saved ${p?.id} ${name.trim()}.`));
  const busy = create.isPending || update.isPending;

  const id = idText.trim().toUpperCase();
  const points = parseWhole(pointsInput, MAX_POINTS);
  const dealerPoints = parseWhole(dealerInput, MAX_POINTS);
  const mrp = parseWhole(mrpInput, MAX_MRP);
  const unitsParsed = parseWhole(unitsInput, MAX_UNITS);
  const units = typeof unitsParsed === 'number' && unitsParsed >= 1 ? unitsParsed : undefined;
  const cleaned = cleanSpecs(specs);
  const group = groups.find((g) => g.id === groupId);
  const moved = p !== null && groupId !== p.groupId;

  const problem = (() => {
    if (!p && !MODEL.test(id)) return 'Enter a model number like P-1107.';
    if (!group) return 'Choose a group.';
    if (!name.trim()) return 'Enter a name.';
    if (p && !fullName.trim()) return 'Enter a full name.';
    if (points === undefined || dealerPoints === undefined) return `Points are whole numbers from 0 to ${num(MAX_POINTS)}, or empty.`;
    if (mrp === undefined) return 'MRP is whole rupees, or empty.';
    if (units === undefined) return `Units per carton is a whole number from 1 to ${num(MAX_UNITS)}.`;
    if (cleaned === undefined) return 'Each specification row with a value needs a label.';
    return null;
  })();

  // Only the fields that changed are sent.
  // Dealer codes already printed (in batches that are on): dealer points apply to the unscanned ones too.
  const hasDealerCodes = !!p && p.boxCodesIssued > 0;
  const changes: UpdateProductArgs = { productId: p?.id ?? '' };
  if (p && !problem && cleaned !== undefined) {
    if (name.trim() !== p.name) changes.name = name.trim();
    if (fullName.trim() !== p.fullName) changes.fullName = fullName.trim();
    if (series.trim() !== (p.series ?? '')) changes.series = series.trim() || null;
    if (description.trim() !== p.description) changes.description = description.trim();
    if (!sameSpecs(cleaned, p.specs)) changes.specs = cleaned;
    if (moved) changes.groupId = groupId;
    if (points !== undefined && points !== p.points) changes.points = points;
    if (dealerPoints !== undefined && dealerPoints !== p.dealerPoints) changes.dealerPoints = dealerPoints;
    if (mrp !== undefined && mrp !== p.mrp) changes.mrp = mrp;
    if (units !== undefined && units !== p.unitsPerCarton) changes.unitsPerCarton = units;
    if (earnsPoints !== p.earnsPoints) changes.earnsPoints = earnsPoints;
    if (active !== p.active) changes.active = active;
  }
  const changed = !p || Object.keys(changes).length > 1;

  const submit = () => {
    if (problem || points === undefined || dealerPoints === undefined || mrp === undefined || units === undefined || cleaned === undefined) return;
    if (p) {
      update.mutate(changes);
      return;
    }
    const args: CreateProductArgs = { id, groupId, name: name.trim(), earnsPoints, active };
    if (fullName.trim()) args.fullName = fullName.trim();
    if (series.trim()) args.series = series.trim();
    if (description.trim()) args.description = description.trim();
    if (cleaned.length) args.specs = cleaned;
    if (points !== null) args.points = points;
    if (dealerPoints !== null) args.dealerPoints = dealerPoints;
    if (mrp !== null) args.mrp = mrp;
    if (units !== 1) args.unitsPerCarton = units;
    create.mutate(args);
  };

  // What scans earn once saved, with the chosen group's defaults.
  const elAfter = points === undefined ? null : (points ?? group?.defaultPoints ?? null);
  const dlAfter = dealerPoints === undefined ? null : (dealerPoints ?? group?.dealerDefaultPoints ?? null);
  const code = p?.id ?? (id || 'this product');
  let outcome: string[];
  if (!active) outcome = [`${code} is hidden from the app, and none of its codes earn.`];
  else if (!earnsPoints) outcome = [`${code}'s codes earn nothing, for electricians or dealers.`];
  else outcome = [earning('Electricians', 'product code (inside the box)', elAfter, points !== null), earning('Dealers', 'carton code (on top)', dlAfter, dealerPoints !== null)];
  const earnsAny = active && earnsPoints && (earns(elAfter) || earns(dlAfter));

  const setSpec = (key: number, patch: Partial<Spec>) => setSpecs((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  return (
    <Dialog
      open
      wide
      title={p ? `Edit ${p.id} · ${p.name}` : 'New product'}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        <>
          {problem && !busy ? <span className="muted cu-foot-note">{problem}</span> : null}
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" disabled={problem !== null || !changed} loading={busy} onClick={submit}>
            {p ? 'Save changes' : 'Create product'}
          </Button>
        </>
      }
    >
      {p ? (
        <div className="cu-locked">
          <Icon name="lock" />
          <span>
            Model number <strong className="mono">{p.id}</strong> · QR number <strong className="mono">{p.qrNo}</strong>
          </span>
          <span className="muted">These never change: printed codes depend on them.</span>
        </div>
      ) : (
        <Field
          label="Model number"
          value={idText}
          onChange={setIdText}
          maxLength={8}
          required
          autoFocus
          placeholder="e.g. P-1107"
          hint="P-, then 3 or 4 digits, and maybe one letter. The next free QR number is given automatically. Neither can be changed later, and products can't be deleted."
          error={idText.trim() !== '' && !MODEL.test(id) ? 'Use a model number like P-1107 or P-206A.' : undefined}
        />
      )}

      <h3 className="cu-section">Shown in the app</h3>
      <div className="cu-two">
        <Field label="Name" value={name} onChange={setName} maxLength={NAME_MAX} required hint="Short, e.g. 6A 1-Way Switch." />
        <Field
          label="Full name"
          value={fullName}
          onChange={setFullName}
          maxLength={FULL_NAME_MAX}
          required={p !== null}
          hint={p ? 'Shown on the product page.' : 'Optional; the name is used if empty.'}
        />
        <Field label="Series" value={series} onChange={setSeries} maxLength={SERIES_MAX} hint="Optional, e.g. Elegance. Groups the products in the app." />
        <Select
          label="Group"
          value={groupId}
          onChange={setGroupId}
          options={[...(group ? [] : [{ value: '', label: 'Choose a group…' }]), ...groups.map((g) => ({ value: g.id, label: g.visible ? g.name : `${g.name} (hidden)` }))]}
        />
      </div>
      {moved ? <Notice tone="blue">It moves to the end of {group?.name} in the app, and uses that group's default points.</Notice> : null}
      <Field
        label="Description"
        value={description}
        onChange={setDescription}
        maxLength={DESCRIPTION_MAX}
        multiline
        hint={`Optional. ${description.length}/${DESCRIPTION_MAX}`}
      />

      <div className="field">
        <span className="field-label">Specifications</span>
        {specs.length ? (
          <div className="cu-specs">
            {specs.map((s) => (
              <div key={s.key} className="cu-spec">
                <input aria-label="Specification" placeholder="e.g. Rating" value={s.label} maxLength={SPEC_LABEL_MAX} onChange={(e) => setSpec(s.key, { label: e.target.value })} />
                <input aria-label="Value" placeholder="e.g. 6A, 240V" value={s.value} maxLength={SPEC_VALUE_MAX} onChange={(e) => setSpec(s.key, { value: e.target.value })} />
                <button type="button" className="icon-btn" aria-label="Remove this row" title="Remove this row" onClick={() => setSpecs((rows) => rows.filter((r) => r.key !== s.key))}>
                  <Icon name="trash" />
                </button>
              </div>
            ))}
          </div>
        ) : null}
        <span className="row gap">
          <Button small onClick={() => setSpecs((rows) => [...rows, { key: nextKey++, label: '', value: '' }])} disabled={specs.length >= SPECS_MAX}>
            <Icon name="plus" /> Add a row
          </Button>
          <span className="field-hint">Up to {SPECS_MAX} rows, shown as a table on the product page.</span>
        </span>
      </div>

      <h3 className="cu-section">Points and price</h3>
      <div className="cu-two">
        <Field
          label="Electrician points per scan"
          type="number"
          value={pointsInput}
          onChange={setPointsInput}
          placeholder={group?.defaultPoints == null ? 'Group default: not set' : `Group default: ${num(group.defaultPoints)}`}
          hint={`For the product code inside the box. Empty = the group's default (${group?.defaultPoints == null ? 'not set' : num(group.defaultPoints)}).`}
          error={points === undefined ? `A whole number from 0 to ${num(MAX_POINTS)}, or empty.` : undefined}
        />
        <Field
          label="Dealer points per carton"
          type="number"
          value={dealerInput}
          onChange={setDealerInput}
          placeholder={group?.dealerDefaultPoints == null ? 'Group default: not set' : `Group default: ${num(group.dealerDefaultPoints)}`}
          hint={`For the carton code on top, one per carton. Empty = the group's default (${group?.dealerDefaultPoints == null ? 'not set' : num(group.dealerDefaultPoints)}).`}
          error={dealerPoints === undefined ? `A whole number from 0 to ${num(MAX_POINTS)}, or empty.` : undefined}
        />
        <Field
          label="QR ratio: electrician QRs per 1 dealer QR"
          type="number"
          value={unitsInput}
          onChange={setUnitsInput}
          hint={
            units === undefined
              ? 'How many boxes one dealer carton code stands for.'
              : units === 1
                ? 'One dealer code per box (as before). For new batches only.'
                : `New batches: ${num(200)} electrician codes → ${num(Math.ceil(200 / units))} dealer carton codes. For new batches only.`
          }
          error={units === undefined ? `A whole number from 1 to ${num(MAX_UNITS)}.` : undefined}
        />
        <Field
          label="MRP (₹)"
          type="number"
          value={mrpInput}
          onChange={setMrpInput}
          hint="Whole rupees. Empty if not known."
          error={mrp === undefined ? 'Whole rupees, or empty.' : undefined}
        />
      </div>
      <div className="cu-two">
        <ToggleField label="Earns points" checked={earnsPoints} onChange={setEarnsPoints} on="On: scans credit points" off="Off: scans credit nothing" />
        <ToggleField label="Active" checked={active} onChange={setActive} on="On: shown in the app" off="Off: hidden, and its codes don't earn" />
      </div>

      {p && (changes.unitsPerCarton !== undefined || (changes.dealerPoints !== undefined && hasDealerCodes)) ? (
        <Notice tone={hasDealerCodes ? 'amber' : 'blue'}>
          <span>
            {changes.unitsPerCarton !== undefined ? (
              <span className="cu-line">
                New batches of {p.id} get one dealer carton code per {num(changes.unitsPerCarton)} {changes.unitsPerCarton === 1 ? 'box' : 'boxes'}. Batches
                already generated keep the ratio they were made with, and every printed code keeps working.
              </span>
            ) : null}
            {hasDealerCodes ? (
              <span className="cu-line">
                Dealer points are set per product, not per batch: they also apply to every dealer code of {p.id} not scanned yet, older
                batches included.
              </span>
            ) : null}
          </span>
        </Notice>
      ) : null}
      <Notice tone={earnsAny ? 'blue' : 'amber'}>
        <span>
          {outcome.map((line) => (
            <span key={line} className="cu-line">
              {line}
            </span>
          ))}
          <span className="cu-line muted">Changes apply from the next scan; points already credited don't change.</span>
        </span>
      </Notice>
      <ErrorBanner error={create.error ?? update.error} />
    </Dialog>
  );
}
