import './Customise.css';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { useAction, useData } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { AdminBanner, BannerLink, BannerLinkType, PdfList, Role, SaveBannerArgs } from '@/api/types';
import { date, fileSize } from '@/lib/format';
import { BANNER_HEIGHT, BANNER_WIDTH, type CheckedImage, checkImage, forgetAndDelete, paths, uploadAndSave } from '@/lib/uploads';
import {
  Badge,
  Button,
  Card,
  Dialog,
  ErrorBanner,
  Field,
  FilePick,
  Icon,
  Loading,
  Notice,
  OrderButtons,
  PageHeader,
  reordered,
  Select,
  Toggle,
  ToggleField,
  type Tone,
  useToast,
} from '@/ui';

import { StorageMeter, storageLeft, useStorageUsage } from './StorageMeter';

/**
 * Home banners (ADR-0012 §1): picture banners for the app's Home carousel. Each picture is uploaded
 * straight to the public `banners` bucket, then saved with admin_save_banner. When none is showing,
 * the app falls back to its built-in banners, so Home is never empty. The Offers tab's hero stays
 * the built-in designed banner. Each banner shows only to the roles ticked for it (ADR-0020); the
 * server does the filtering, and the fallback is per person.
 */

const LABEL_MAX = 80;
const IST = '+05:30';
const DAY_MS = 86_400_000;

// ------------------------------------------------------------------ dates (India time, whole days)

/** "2026-12-05": the India-time calendar day of a moment, for a date box. */
function istDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

/** A banner's end is the midnight after its last day; the last day is the day before. */
function lastDayIso(endsAt: string): string {
  return new Date(Date.parse(endsAt) - 1).toISOString();
}

/** Midnight India time at the start of `day`. */
function startOfDay(day: string): string {
  return new Date(`${day}T00:00:00${IST}`).toISOString();
}

/** Midnight India time after `day`, so the banner shows all of its last day. */
function endOfDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00${IST}`) + DAY_MS).toISOString();
}

function whenShown({ startsAt, endsAt }: AdminBanner): string {
  if (startsAt && endsAt) return `${date(startsAt)} to ${date(lastDayIso(endsAt))}`;
  if (startsAt) return `From ${date(startsAt)}`;
  if (endsAt) return `Until ${date(lastDayIso(endsAt))}`;
  return 'Every day';
}

function bannerState(b: AdminBanner, now: number): { text: string; tone: Tone } {
  if (!b.active) return { text: 'Off', tone: 'neutral' };
  if (b.showing) return { text: 'Showing now', tone: 'green' };
  if (b.startsAt && Date.parse(b.startsAt) > now) return { text: `Starts ${date(b.startsAt)}`, tone: 'blue' };
  if (b.endsAt && Date.parse(b.endsAt) <= now) return { text: 'Ended', tone: 'neutral' };
  return { text: 'Not showing', tone: 'neutral' };
}

// ------------------------------------------------------------------ who sees it (ADR-0020)

const ROLE_OPTIONS: { role: Role; label: string }[] = [
  { role: 'ELECTRICIAN', label: 'Electricians' },
  { role: 'DEALER', label: 'Dealers' },
  { role: 'DISTRIBUTOR', label: 'Distributors' },
];
const ALL_ROLES: Role[] = ROLE_OPTIONS.map((o) => o.role);

/** The roles in the server's fixed order, once each. */
function sortedRoles(roles: Role[]): Role[] {
  return ALL_ROLES.filter((r) => roles.includes(r));
}

function rolesText(roles: Role[]): string {
  if (ALL_ROLES.every((r) => roles.includes(r))) return 'Everyone';
  return ROLE_OPTIONS.filter((o) => roles.includes(o.role))
    .map((o) => o.label)
    .join(', ');
}

function sameRoles(a: Role[], b: Role[]): boolean {
  const x = sortedRoles(a);
  const y = sortedRoles(b);
  return x.length === y.length && x.every((r, i) => r === y[i]);
}

// ------------------------------------------------------------------ links

const LINK_OPTIONS: { value: BannerLinkType; label: string }[] = [
  { value: 'NONE', label: "Nothing: the banner can't be tapped" },
  { value: 'GROUP', label: 'A product group' },
  { value: 'PRODUCT', label: 'A product' },
  { value: 'DOCUMENT', label: 'A PDF: catalogue or brochure' },
  { value: 'SCAN', label: 'The Scan screen' },
];

/** The PDFs a banner can open, by document id. */
function documents(pdfs: PdfList | undefined): { value: string; label: string }[] {
  if (!pdfs) return [];
  const all = [
    { value: 'catalogue', label: 'All products catalogue' },
    ...pdfs.groups.flatMap((g) => (g.docId ? [{ value: g.docId, label: `${g.name} catalogue` }] : [])),
    ...pdfs.brochures.map((b) => ({ value: b.docId, label: `${b.title} (brochure)` })),
  ];
  return all.filter((d, i) => all.findIndex((x) => x.value === d.value) === i);
}

function linkText(link: BannerLink, pdfs: PdfList | undefined): string {
  switch (link.type) {
    case 'NONE':
      return 'Opens nothing';
    case 'SCAN':
      return 'Opens the Scan screen';
    case 'GROUP':
      return `Opens the ${pdfs?.groups.find((g) => g.groupId === link.id)?.name ?? link.id} group`;
    case 'PRODUCT':
      return `Opens product ${link.id}`;
    case 'DOCUMENT':
      return `Opens the ${documents(pdfs).find((d) => d.value === link.id)?.label ?? `PDF ${link.id}`}`;
  }
}

function sameLink(a: BannerLink, b: BannerLink): boolean {
  return a.type === b.type && (a.id ?? '') === (b.id ?? '');
}

// ------------------------------------------------------------------ page

export function BannersPage() {
  const list = useData(['admin_list_banners'], adminApi.listBanners);
  // Group and PDF names, for what each banner opens.
  const pdfs = useData(['admin_list_pdfs'], adminApi.listPdfs);
  const storage = useStorageUsage();
  const [editing, setEditing] = useState<AdminBanner | 'new' | null>(null);
  const [deleting, setDeleting] = useState<AdminBanner | null>(null);
  const toast = useToast();
  const reorder = useAction(adminApi.reorderBanners, () => toast.success('New order saved', 'The app shows the banners in this order.'));
  const flip = useAction(adminApi.saveBanner, (b) =>
    toast.success(b.active ? `"${b.label}" is on` : `"${b.label}" is off`, b.active ? (b.showing ? 'It shows in the app now.' : 'It shows in the app when its dates come round.') : "It's hidden from the app."),
  );

  const banners = list.data ?? [];
  const showing = banners.filter((b) => b.showing).length;
  const now = Date.now();
  const finish = (text: string, warning: string | null) => {
    setEditing(null);
    setDeleting(null);
    if (warning) toast.warning(text, warning);
    else toast.success(text);
  };

  return (
    <>
      <PageHeader
        eyebrow="App customisation"
        title="Home banners"
        subtitle="Pictures for the Home carousel in the app, in this order. Each can open a product group, a product, a PDF or the Scan screen."
        actions={
          <Button variant="primary" onClick={() => setEditing('new')}>
            <Icon name="plus" /> Add banner
          </Button>
        }
      />
      <StorageMeter q={storage} />
      <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
      <ErrorBanner error={reorder.error ?? flip.error} />

      {list.isPending ? (
        <Loading />
      ) : list.data ? (
        <>
          <Notice tone={banners.length > 0 && showing === 0 ? 'amber' : 'blue'}>
            <span>
              {banners.length > 0 && showing === 0 ? <strong>No banner here is showing right now. </strong> : null}
              When none of these banners is showing for someone, the app shows them its built-in banners instead, so the Home screen is
              never empty. Each banner shows only to the roles ticked for it, so give every role at least one. The Offers tab's main
              banner always stays the built-in one.
            </span>
          </Notice>
          {banners.length === 0 ? (
            <Card>
              <div className="cu-empty">
                <span className="cu-tile cu-tile-red cu-tile-lg">
                  <Icon name="image" />
                </span>
                <h2>No picture banners yet</h2>
                <p className="muted">The app is showing its built-in banners. Add a picture banner to show your own instead.</p>
                <Button variant="primary" onClick={() => setEditing('new')}>
                  <Icon name="plus" /> Add banner
                </Button>
              </div>
            </Card>
          ) : (
            <Card
              title="Banners"
              actions={
                <span className="muted">
                  {showing} of {banners.length} showing now
                </span>
              }
            >
              <ol className="cu-banners">
                {banners.map((b, i) => {
                  const state = bannerState(b, now);
                  const flipping = flip.isPending && flip.variables?.id === b.id;
                  return (
                    <li key={b.id} className={b.showing ? 'cu-banner' : 'cu-banner cu-banner-idle'}>
                      <span className="cu-banner-order">
                        <span className="cu-banner-pos">{i + 1}</span>
                        <OrderButtons
                          name={b.label}
                          first={i === 0}
                          last={i === banners.length - 1}
                          busy={reorder.isPending}
                          onMove={(by) => reorder.mutate({ ids: reordered(banners.map((x) => x.id), i, by) })}
                        />
                      </span>
                      <img className="cu-banner-thumb" src={b.imageUrl} alt={b.label} loading="lazy" />
                      <div className="cu-banner-main">
                        <div className="cu-banner-title">
                          <strong>{b.label}</strong>
                          <Badge tone={state.tone}>{state.text}</Badge>
                        </div>
                        <div className="cu-banner-meta">{linkText(b.link, pdfs.data)}</div>
                        <div className="cu-banner-meta">Shown to: {rolesText(b.roles ?? ALL_ROLES)}</div>
                        <div className="cu-banner-meta">Shown: {whenShown(b)}</div>
                      </div>
                      <div className="cu-banner-actions">
                        <label className="cu-inline-toggle">
                          <Toggle
                            checked={b.active}
                            disabled={flipping}
                            label={b.active ? `Switch off "${b.label}"` : `Switch on "${b.label}"`}
                            onChange={(active) => flip.mutate({ id: b.id, active })}
                          />
                          <span>{b.active ? 'On' : 'Off'}</span>
                        </label>
                        <Button small onClick={() => setEditing(b)}>
                          <Icon name="edit" /> Edit
                        </Button>
                        <Button small variant="danger" onClick={() => setDeleting(b)} title="Delete this banner">
                          <Icon name="trash" />
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </Card>
          )}
        </>
      ) : null}

      {editing ? (
        <BannerDialog
          banner={editing === 'new' ? null : editing}
          pdfs={pdfs.data}
          room={storageLeft(storage.data)}
          onClose={() => setEditing(null)}
          onDone={(text, warning) => finish(text, warning)}
        />
      ) : null}
      {deleting ? <DeleteDialog banner={deleting} onClose={() => setDeleting(null)} onDone={finish} /> : null}
    </>
  );
}

// ------------------------------------------------------------------ add or edit

type Draft = { id?: string; image: CheckedImage | null; oldPath?: string; label: string; fields: SaveBannerArgs };

/** Uploads the new picture first (if any), then saves; returns a warning if the old picture couldn't be deleted. */
async function saveDraft(d: Draft): Promise<string | null> {
  const image = d.image;
  if (!image) {
    await adminApi.saveBanner({ ...d.fields, id: d.id });
    return null;
  }
  const { warning } = await uploadAndSave(
    'banners',
    { path: paths.banner(d.label, image.ext), file: image.file, contentType: image.mime },
    (imagePath) => adminApi.saveBanner({ ...d.fields, id: d.id, imagePath }),
    d.oldPath,
  );
  return warning;
}

/** Plain words about how a picture fits the 1080 × 600 card. */
function fitNotes(img: CheckedImage): { text: string; tone: Tone }[] {
  const notes: { text: string; tone: Tone }[] = [];
  const target = BANNER_WIDTH / BANNER_HEIGHT;
  const ratio = img.width / img.height;
  if (Math.abs(ratio - target) / target > 0.03) {
    notes.push({
      tone: 'amber',
      text: `This picture isn't the banner's shape (9 : 5, like 1080 × 600), so the app cuts off its ${ratio > target ? 'sides' : 'top and bottom'} to fill the card, as the preview shows.`,
    });
  }
  if (img.width < BANNER_WIDTH) {
    notes.push({ tone: 'amber', text: `It's ${img.width} px wide, less than 1080 px, so it may look soft on larger phones.` });
  }
  if (notes.length === 0) notes.push({ tone: 'green', text: 'Good fit: the picture is the banner\'s shape and big enough.' });
  return notes;
}

function BannerDialog({
  banner,
  pdfs,
  room,
  onClose,
  onDone,
}: {
  banner: AdminBanner | null;
  pdfs: PdfList | undefined;
  room: number | undefined;
  onClose: () => void;
  onDone: (text: string, warning: string | null) => void;
}) {
  const [image, setImage] = useState<CheckedImage | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [labelText, setLabelText] = useState(banner?.label ?? '');
  const [linkType, setLinkType] = useState<BannerLinkType>(banner?.link.type ?? 'NONE');
  const [linkId, setLinkId] = useState(banner?.link.id ?? '');
  const [pickGroup, setPickGroup] = useState('');
  const [active, setActive] = useState(banner?.active ?? true);
  const [roles, setRoles] = useState<Role[]>(banner?.roles ?? ALL_ROLES);
  const [from, setFrom] = useState(banner?.startsAt ? istDay(banner.startsAt) : '');
  const [until, setUntil] = useState(banner?.endsAt ? istDay(lastDayIso(banner.endsAt)) : '');
  const save = useAction(saveDraft);

  // Only the product picker needs a group's products.
  const products = useQuery({
    queryKey: ['admin_list_products', { groupId: pickGroup }],
    queryFn: () => adminApi.listProducts({ groupId: pickGroup }),
    enabled: linkType === 'PRODUCT' && pickGroup !== '',
    placeholderData: keepPreviousData,
  });

  const pick = async (file: File) => {
    setImage(null);
    setImageError(null);
    setChecking(true);
    try {
      const checked = await checkImage(file);
      if (room !== undefined && checked.file.size > room) {
        throw new Error(`There's only ${fileSize(Math.max(room, 0))} of storage left. Delete old banners or PDFs first.`);
      }
      setImage(checked);
    } catch (e) {
      setImageError(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  };

  const label = labelText.trim();
  const needsId = linkType === 'GROUP' || linkType === 'PRODUCT' || linkType === 'DOCUMENT';
  const link: BannerLink = needsId ? { type: linkType, id: linkId } : { type: linkType };
  const startsAt = from ? startOfDay(from) : null;
  const endsAt = until ? endOfDay(until) : null;
  const datesBad = from !== '' && until !== '' && until < from;

  // Only what changed is sent when editing.
  const fields: SaveBannerArgs = {};
  if (!banner || label !== banner.label) fields.label = label;
  if (!banner || !sameLink(link, banner.link)) fields.link = link.type === 'NONE' ? null : link;
  if (!banner || active !== banner.active) fields.active = active;
  if (!banner || !sameRoles(roles, banner.roles ?? ALL_ROLES)) fields.roles = sortedRoles(roles);
  if (!banner ? startsAt !== null : (banner.startsAt ? istDay(banner.startsAt) : '') !== from) fields.startsAt = startsAt;
  if (!banner ? endsAt !== null : (banner.endsAt ? istDay(lastDayIso(banner.endsAt)) : '') !== until) fields.endsAt = endsAt;

  const missing = !label
    ? 'Write a short label.'
    : roles.length === 0
      ? 'Choose who sees the banner.'
      : needsId && !linkId ? 'Choose what the banner opens.' : !banner && !image ? 'Choose a picture.' : null;
  const changed = !banner || image !== null || Object.keys(fields).length > 0;
  const canSave = !missing && !datesBad && changed && !checking;

  const groups = pdfs?.groups ?? [];
  const preview = image?.dataUrl ?? banner?.imageUrl;
  const groupProducts = pickGroup && !products.isPlaceholderData ? (products.data?.products ?? []) : [];
  const productOptions = [
    { value: '', label: !pickGroup ? 'Choose a group first' : products.isFetching ? 'Loading products…' : 'Choose a product…' },
    // The product chosen before, while another group is listed.
    ...(linkId && !groupProducts.some((p) => p.id === linkId) ? [{ value: linkId, label: `${linkId} (chosen now)` }] : []),
    ...groupProducts.map((p) => ({ value: p.id, label: `${p.id} · ${p.name}${p.active ? '' : ' (hidden)'}` })),
  ];

  return (
    <Dialog
      open
      wide
      title={banner ? `Edit banner: ${banner.label}` : 'Add a banner'}
      onClose={() => {
        if (!save.isPending) onClose();
      }}
      footer={
        <>
          {missing && !save.isPending ? <span className="muted cu-foot-note">{missing}</span> : null}
          <Button onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!canSave}
            loading={save.isPending}
            onClick={() =>
              save.mutate(
                { id: banner?.id, image, oldPath: banner?.imagePath, label, fields },
                { onSuccess: (warning) => onDone(banner ? `Saved "${label}".` : `Added "${label}" to the Home banners.`, warning) },
              )
            }
          >
            {image ? 'Upload and save' : banner ? 'Save changes' : 'Add banner'}
          </Button>
        </>
      }
    >
      <div className="cu-split">
        <div>
          <FilePick
            label={banner ? 'Picture (choose a new one to replace it)' : 'Picture'}
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            title={checking ? 'Checking the picture…' : image ? `Chosen: ${image.file.name}` : 'Choose a picture, or drop it here'}
            hint="JPG, PNG or WebP, at most 300 KB. Best at 1080 × 600 px."
            onPick={(f) => void pick(f)}
            disabled={save.isPending}
          />
          {imageError ? <div className="banner banner-error">{imageError}</div> : null}
          <div className="cu-preview">
            {preview ? <img src={preview} alt="" /> : <span className="cu-preview-empty">The picture appears here as the app's banner card shows it.</span>}
          </div>
          {image ? (
            <>
              <p className="cu-file-facts">
                {image.width} × {image.height} px · {fileSize(image.file.size)} · {image.ext.toUpperCase()}
              </p>
              {fitNotes(image).map((n) => (
                <p key={n.text} className={`cu-fit cu-fit-${n.tone}`}>
                  {n.text}
                </p>
              ))}
            </>
          ) : banner ? (
            <p className="cu-file-facts mono">{banner.imagePath}</p>
          ) : null}
        </div>
        <div>
          <Field
            label="Label"
            value={labelText}
            onChange={setLabelText}
            maxLength={LABEL_MAX}
            required
            hint={`Read out by screen readers and shown in this list; not printed on the picture. ${labelText.length}/${LABEL_MAX}.`}
          />
          <Select
            label="When tapped, open"
            value={linkType}
            onChange={(v) => {
              setLinkType(v);
              setLinkId(banner && banner.link.type === v ? (banner.link.id ?? '') : '');
            }}
            options={LINK_OPTIONS}
          />
          {linkType === 'GROUP' ? (
            <Select
              label="Product group"
              value={linkId}
              onChange={setLinkId}
              options={[{ value: '', label: pdfs ? 'Choose a group…' : 'Loading groups…' }, ...groups.map((g) => ({ value: g.groupId, label: g.name }))]}
            />
          ) : null}
          {linkType === 'PRODUCT' ? (
            <>
              <Select
                label="Product: group"
                value={pickGroup}
                onChange={setPickGroup}
                options={[{ value: '', label: 'Choose a group…' }, ...groups.map((g) => ({ value: g.groupId, label: g.name }))]}
              />
              <Select label="Product" value={linkId} onChange={setLinkId} options={productOptions} />
              <ErrorBanner error={products.error} />
            </>
          ) : null}
          {linkType === 'DOCUMENT' ? (
            <Select
              label="PDF"
              value={linkId}
              onChange={setLinkId}
              options={[{ value: '', label: pdfs ? 'Choose a PDF…' : 'Loading PDFs…' }, ...documents(pdfs)]}
            />
          ) : null}
          <div className="cu-two">
            <Field label="First day shown" type="date" value={from} onChange={setFrom} hint="Optional. India time." />
            <Field
              label="Last day shown"
              type="date"
              value={until}
              onChange={setUntil}
              hint="Optional. Shown all that day."
              error={datesBad ? 'The last day must be on or after the first day.' : undefined}
            />
          </div>
          <fieldset className="cu-roles">
            <legend className="field-label">
              Show to<span className="req"> *</span>
            </legend>
            <div className="cu-roles-list">
              {ROLE_OPTIONS.map((o) => (
                <label key={o.role} className="cu-role">
                  <input
                    type="checkbox"
                    checked={roles.includes(o.role)}
                    onChange={(e) => setRoles((now) => sortedRoles(e.target.checked ? [...now, o.role] : now.filter((r) => r !== o.role)))}
                  />
                  <span>{o.label}</span>
                </label>
              ))}
            </div>
            <span className={roles.length === 0 ? 'field-error' : 'field-hint'}>
              {roles.length === 0 ? 'Tick at least one.' : 'Only people with these roles see this banner on their Home screen.'}
            </span>
          </fieldset>
          <ToggleField label="Show in the app" checked={active} onChange={setActive} on="On: shown between those days" off="Off: kept here, not shown" />
        </div>
      </div>
      <ErrorBanner error={save.error} />
    </Dialog>
  );
}

// ------------------------------------------------------------------ delete

function DeleteDialog({ banner, onClose, onDone }: { banner: AdminBanner; onClose: () => void; onDone: (text: string, warning: string | null) => void }) {
  const remove = useAction((b: AdminBanner) => forgetAndDelete('banners', b.imagePath, () => adminApi.deleteBanner({ id: b.id })));
  return (
    <Dialog
      open
      title={`Delete "${banner.label}"?`}
      onClose={() => {
        if (!remove.isPending) onClose();
      }}
      footer={
        <>
          <Button onClick={onClose} disabled={remove.isPending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={remove.isPending}
            onClick={() => remove.mutate(banner, { onSuccess: (warning) => onDone(`Deleted "${banner.label}".`, warning) })}
          >
            Delete banner
          </Button>
        </>
      }
    >
      <img className="cu-delete-thumb" src={banner.imageUrl} alt="" />
      <p>
        The banner leaves the Home carousel, and its picture is deleted from storage. Phones that already loaded it may show it until the
        app next refreshes. To hide it for a while instead, switch it off.
      </p>
      <p>
        <strong>This can't be undone.</strong>
      </p>
      <ErrorBanner error={remove.error} />
    </Dialog>
  );
}
