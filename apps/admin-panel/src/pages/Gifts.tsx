import './Customise.css';

import { useState } from 'react';

import { useAction, useData, usePaged } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { AdminGift, AdminGiftRequest, GiftRequestStatus, GiftRole, SaveGiftArgs } from '@/api/types';
import { date, dateTime, fileSize, num } from '@/lib/format';
import { type CheckedImage, checkImage, forgetAndDelete, paths, uploadAndSave } from '@/lib/uploads';
import {
  Badge,
  Button,
  Card,
  type Column,
  Dialog,
  ErrorBanner,
  Field,
  FilePick,
  Icon,
  LoadMore,
  Loading,
  Notice,
  OrderButtons,
  PageHeader,
  reordered,
  Table,
  Tabs,
  Toggle,
  ToggleField,
  useToast,
} from '@/ui';

import { storageLeft, useStorageUsage } from './StorageMeter';

/**
 * Milestone gifts (ADR-0022): the gifts electricians and dealers can redeem with their points, and
 * their requests. Redeeming takes the points at once; here the admin marks each request delivered,
 * or rejects it, which gives the points back. Pictures go to the public `banners` bucket under
 * gifts/, as banner pictures do. Every change is in the activity log.
 */

const NAME_MAX = 40;
const POINTS_MAX = 10_000_000;
const GIFTS_MAX = 20;
const NOTE_MAX = 300;
/** ADR-0024 §4: the details the app shows when a gift card is opened. */
const DESCRIPTION_MAX = 1000;

/** As the server tidies it: one kind of line break, tabs as spaces, trimmed. */
const tidyDescription = (text: string) => text.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').trim();

const ROLE_TABS: { value: GiftRole; label: string }[] = [
  { value: 'ELECTRICIAN', label: 'Electrician' },
  { value: 'DEALER', label: 'Dealer' },
];
const WHO: Record<GiftRole, string> = { ELECTRICIAN: 'electricians', DEALER: 'dealers' };

const STATUS_TABS: { value: GiftRequestStatus; label: string }[] = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'DELIVERED', label: 'Delivered' },
  { value: 'REJECTED', label: 'Rejected' },
];
const EMPTY: Record<GiftRequestStatus, string> = {
  PENDING: 'No gift requests waiting.',
  DELIVERED: 'No gifts delivered yet.',
  REJECTED: 'No rejected requests.',
};

/** The gift's picture, or the gift icon. */
function Thumb({ url, name, size = 'md' }: { url: string | null; name: string; size?: 'sm' | 'md' | 'lg' }) {
  return url ? (
    <img className={`cu-gift-thumb cu-gift-thumb-${size}`} src={url} alt={name} loading="lazy" />
  ) : (
    <span className={`cu-gift-thumb cu-gift-thumb-${size} cu-gift-none`} aria-hidden>
      <Icon name="gift" />
    </span>
  );
}

export function GiftsPage() {
  const list = useData(['admin_list_gifts'], adminApi.listGifts);
  const [role, setRole] = useState<GiftRole>('ELECTRICIAN');
  const [editing, setEditing] = useState<AdminGift | 'new' | null>(null);
  const [deleting, setDeleting] = useState<AdminGift | null>(null);
  const storage = useStorageUsage();
  const toast = useToast();
  const reorder = useAction(adminApi.reorderGifts, () => toast.success('New order saved', 'The app lists the gifts in this order.'));
  const flip = useAction(adminApi.saveGift, (g) =>
    toast.success(g.active ? `"${g.name}" is on` : `"${g.name}" is off`, g.active ? 'It shows in the app now.' : "It's hidden from the app."),
  );

  const all = list.data?.gifts ?? [];
  const gifts = all.filter((g) => g.role === role);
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
        title="Gifts"
        subtitle="Gifts electricians and dealers can redeem with their points, such as a bicycle at 500 points. Redeeming takes the points at once and sends a request here: mark it delivered once they have the gift, or reject it to give the points back."
        actions={
          <Button onClick={() => void list.refetch()} loading={list.isRefetching}>
            Refresh
          </Button>
        }
      />

      <Requests pending={list.data?.pendingRequests} />

      <Card
        title="Gifts"
        actions={
          <Button variant="primary" onClick={() => setEditing('new')} disabled={!list.data || gifts.length >= GIFTS_MAX}>
            <Icon name="plus" /> Add gift
          </Button>
        }
      >
        <Tabs value={role} onChange={setRole} tabs={ROLE_TABS.map((t) => ({ ...t, label: `${t.label} (${all.filter((g) => g.role === t.value).length})` }))} />
        <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
        <ErrorBanner error={reorder.error ?? flip.error} />
        {list.isPending ? (
          <Loading />
        ) : gifts.length === 0 ? (
          <div className="cu-empty">
            <span className="cu-tile cu-tile-red cu-tile-lg">
              <Icon name="gift" />
            </span>
            <h2>No gifts for {WHO[role]} yet</h2>
            <p className="muted">Their Home screen shows no gift card until you add one.</p>
            <Button variant="primary" onClick={() => setEditing('new')}>
              <Icon name="plus" /> Add gift
            </Button>
          </div>
        ) : (
          <>
            <p className="muted cu-card-note">
              The app lists them in this order. At most {GIFTS_MAX} for {WHO[role]}; switched-off gifts are hidden from the app.
            </p>
            <ol className="cu-gifts">
              {gifts.map((g, i) => {
                const flipping = flip.isPending && flip.variables?.id === g.id;
                return (
                  <li key={g.id} className={g.active ? 'cu-gift' : 'cu-gift cu-gift-idle'}>
                    <span className="cu-banner-order">
                      <span className="cu-banner-pos">{i + 1}</span>
                      <OrderButtons
                        name={g.name}
                        first={i === 0}
                        last={i === gifts.length - 1}
                        busy={reorder.isPending}
                        onMove={(by) => reorder.mutate({ role, ids: reordered(gifts.map((x) => x.id), i, by) })}
                      />
                    </span>
                    <Thumb url={g.imageUrl} name={g.name} />
                    <div className="cu-banner-main">
                      <div className="cu-banner-title">
                        <strong>{g.name}</strong>
                        <Badge tone={g.active ? 'green' : 'neutral'}>{g.active ? 'On' : 'Off'}</Badge>
                      </div>
                      <div className="cu-gift-points">{num(g.points)} points</div>
                      {g.description ? (
                        <div className="muted cu-gift-desc" title={g.description}>
                          {g.description}
                        </div>
                      ) : null}
                      <div className="cu-banner-meta">
                        {g.pending ? <strong>{num(g.pending)} waiting</strong> : 'None waiting'} · {num(g.delivered)} delivered
                      </div>
                    </div>
                    <div className="cu-banner-actions">
                      <label className="cu-inline-toggle">
                        <Toggle
                          checked={g.active}
                          disabled={flipping}
                          label={g.active ? `Switch off "${g.name}"` : `Switch on "${g.name}"`}
                          onChange={(active) => flip.mutate({ id: g.id, active })}
                        />
                        <span>{g.active ? 'On' : 'Off'}</span>
                      </label>
                      <Button small onClick={() => setEditing(g)}>
                        <Icon name="edit" /> Edit
                      </Button>
                      <Button small variant="danger" onClick={() => setDeleting(g)} title="Delete this gift">
                        <Icon name="trash" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </Card>

      {editing ? (
        <GiftDialog
          gift={editing === 'new' ? null : editing}
          role={role}
          room={storageLeft(storage.data)}
          onClose={() => setEditing(null)}
          onDone={finish}
        />
      ) : null}
      {deleting ? <DeleteDialog gift={deleting} onClose={() => setDeleting(null)} onDone={finish} /> : null}
    </>
  );
}

// ------------------------------------------------------------------ requests

function Person({ r }: { r: AdminGiftRequest }) {
  const u = r.user;
  return (
    <>
      <div>
        <strong>{u.name}</strong>
        {u.businessName ? <span className="muted"> ({u.businessName})</span> : null}
      </div>
      <div className="muted">
        <span className="mono">{u.publicId}</span> · {u.mobile} · {r.role === 'ELECTRICIAN' ? 'Electrician' : 'Dealer'}
      </div>
    </>
  );
}

function Requests({ pending }: { pending: number | undefined }) {
  const [status, setStatus] = useState<GiftRequestStatus>('PENDING');
  const [acting, setActing] = useState<{ request: AdminGiftRequest; action: 'deliver' | 'reject' } | null>(null);
  const toast = useToast();
  const list = usePaged(['admin_list_gift_requests', { status }], (cursor) => adminApi.listGiftRequests({ status, cursor }));

  const columns: Column<AdminGiftRequest>[] = [
    { header: 'Requested', cell: (r) => <span className="nowrap">{dateTime(r.createdAt)}</span> },
    { header: 'Person', cell: (r) => <Person r={r} /> },
    {
      header: 'Gift',
      cell: (r) => (
        <span className="cu-gift-cell">
          <Thumb url={r.imageUrl} name={r.name} size="sm" />
          <span>
            <strong>{r.name}</strong>
            <span className="muted mono"> {r.id}</span>
          </span>
        </span>
      ),
    },
    { header: 'Points', align: 'right', cell: (r) => <strong>{num(r.points)}</strong> },
  ];
  if (status === 'PENDING') {
    columns.push({
      header: '',
      align: 'right',
      cell: (r) => (
        <span className="row gap cu-actions">
          <Button small variant="primary" onClick={() => setActing({ request: r, action: 'deliver' })}>
            <Icon name="check" /> Mark delivered
          </Button>
          <Button small onClick={() => setActing({ request: r, action: 'reject' })}>
            Reject
          </Button>
        </span>
      ),
    });
  } else {
    columns.push(
      { header: status === 'DELIVERED' ? 'Delivered' : 'Rejected', cell: (r) => <span className="nowrap">{date(r.decidedAt)}</span> },
      {
        header: status === 'DELIVERED' ? 'Note' : 'Reason',
        cell: (r) => (
          <>
            <div>{r.note ?? <span className="muted">—</span>}</div>
            {r.decidedBy ? <div className="muted">by {r.decidedBy}</div> : null}
          </>
        ),
      },
    );
  }

  return (
    <Card title="Gift requests">
      <Tabs value={status} onChange={setStatus} tabs={STATUS_TABS.map((t) => (t.value === 'PENDING' ? { ...t, count: pending } : t))} />
      <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
      {list.data ? (
        <>
          <Table rows={list.items} columns={columns} rowKey={(r) => r.id} empty={EMPTY[status]} />
          <LoadMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} />
        </>
      ) : list.isPending ? (
        <Loading />
      ) : null}
      {acting ? (
        <DecideDialog
          request={acting.request}
          action={acting.action}
          onClose={() => setActing(null)}
          onDone={(title, detail) => {
            setActing(null);
            toast.success(title, detail);
          }}
        />
      ) : null}
    </Card>
  );
}

function DecideDialog({
  request,
  action,
  onClose,
  onDone,
}: {
  request: AdminGiftRequest;
  action: 'deliver' | 'reject';
  onClose: () => void;
  onDone: (title: string, detail?: string) => void;
}) {
  const [text, setText] = useState('');
  const deliver = action === 'deliver';
  const run = useAction((t: string) =>
    deliver
      ? adminApi.deliverGiftRequest({ id: request.id, note: t.trim() || undefined })
      : adminApi.rejectGiftRequest({ id: request.id, reason: t.trim() }),
  );
  const who = request.user.name;
  const pts = `${num(request.points)} points`;
  const canRun = deliver || text.trim().length > 0;

  return (
    <Dialog
      open
      danger={!deliver}
      title={deliver ? `Mark ${request.name} delivered?` : `Reject ${who}'s ${request.name} request?`}
      onClose={() => {
        if (!run.isPending) onClose();
      }}
      footer={
        <>
          <Button onClick={onClose} disabled={run.isPending}>
            Cancel
          </Button>
          <Button
            variant={deliver ? 'primary' : 'danger'}
            disabled={!canRun}
            loading={run.isPending}
            onClick={() =>
              run.mutate(text, {
                onSuccess: () =>
                  onDone(
                    deliver ? `${request.name} marked delivered` : `${who}'s request rejected`,
                    deliver ? `${who} gets a "Gift Delivered" notification.` : `${pts} are back in ${who}'s balance.`,
                  ),
              })
            }
          >
            {deliver ? 'Mark delivered' : 'Reject and return points'}
          </Button>
        </>
      }
    >
      <div className="cu-gift-cell cu-gift-decide">
        <Thumb url={request.imageUrl} name={request.name} />
        <div>
          <strong>{request.name}</strong> · {pts}
          <div className="muted">
            {who} · <span className="mono">{request.user.publicId}</span> · {request.user.mobile} · requested {dateTime(request.createdAt)}
          </div>
        </div>
      </div>
      {deliver ? (
        <>
          <p>Mark this only once {who} has the gift. No points move: they left the balance when the gift was redeemed.</p>
          <Field label="Note (optional)" value={text} onChange={setText} maxLength={NOTE_MAX} multiline hint={`Shown to ${who} in the app. ${text.length}/${NOTE_MAX}.`} />
        </>
      ) : (
        <>
          <p>
            The {pts} go back to {who}'s available balance, and they get a "Gift Rejected" notification with your reason. This can't be undone.
          </p>
          <Field label="Reason" value={text} onChange={setText} maxLength={NOTE_MAX} multiline required autoFocus hint={`Shown to ${who} in the app. ${text.length}/${NOTE_MAX}.`} />
        </>
      )}
      <ErrorBanner error={run.error} />
    </Dialog>
  );
}

// ------------------------------------------------------------------ add or edit a gift

type Draft = { gift: AdminGift | null; image: CheckedImage | null; fields: SaveGiftArgs; name: string };

/** Uploads the new picture first (if any), then saves; returns a warning if the old picture couldn't be deleted. */
async function saveDraft(d: Draft): Promise<string | null> {
  const save = (extra: SaveGiftArgs = {}) => adminApi.saveGift({ ...d.fields, ...extra, id: d.gift?.id });
  if (!d.image) {
    if (d.fields.imagePath === null && d.gift?.imagePath) {
      return forgetAndDelete('banners', d.gift.imagePath, () => save());
    }
    await save();
    return null;
  }
  const image = d.image;
  const { warning } = await uploadAndSave(
    'banners',
    { path: paths.gift(d.name, image.ext), file: image.file, contentType: image.mime },
    (imagePath) => save({ imagePath }),
    d.gift?.imagePath,
  );
  return warning;
}

function GiftDialog({
  gift,
  role,
  room,
  onClose,
  onDone,
}: {
  gift: AdminGift | null;
  role: GiftRole;
  room: number | undefined;
  onClose: () => void;
  onDone: (text: string, warning: string | null) => void;
}) {
  const forRole = gift?.role ?? role;
  const [name, setName] = useState(gift?.name ?? '');
  const [points, setPoints] = useState(gift ? String(gift.points) : '');
  const [active, setActive] = useState(gift?.active ?? true);
  const [description, setDescription] = useState(gift?.description ?? '');
  const [image, setImage] = useState<CheckedImage | null>(null);
  const [removePicture, setRemovePicture] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const save = useAction(saveDraft);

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
      setRemovePicture(false);
    } catch (e) {
      setImageError(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  };

  const trimmed = name.trim().replace(/\s+/g, ' ');
  const n = Number(points.trim());
  const pointsOk = /^\d+$/.test(points.trim()) && n >= 1 && n <= POINTS_MAX;
  const nameError = trimmed.length > NAME_MAX ? `Use at most ${NAME_MAX} characters.` : undefined;
  const pointsError = points.trim() && !pointsOk ? `A whole number from 1 to ${num(POINTS_MAX)}.` : undefined;
  const details = tidyDescription(description);
  const detailsError = details.length > DESCRIPTION_MAX ? `Use at most ${num(DESCRIPTION_MAX)} characters.` : undefined;

  // Only what changed is sent when editing.
  const fields: SaveGiftArgs = {};
  if (!gift) fields.role = forRole;
  if (!gift || trimmed !== gift.name) fields.name = trimmed;
  if (pointsOk && (!gift || n !== gift.points)) fields.points = n;
  if (!gift || active !== gift.active) fields.active = active;
  if (gift && removePicture && !image) fields.imagePath = null;
  if (gift ? details !== (gift.description ?? '') : details) fields.description = details;

  const missing = !trimmed ? 'Enter a name.' : !pointsOk ? 'Enter the points needed.' : null;
  const changed = !gift || image !== null || Object.keys(fields).length > 0;
  const canSave = !missing && !nameError && !detailsError && changed && !checking;
  const preview = image?.dataUrl ?? (removePicture ? null : (gift?.imageUrl ?? null));

  return (
    <Dialog
      open
      wide
      title={gift ? `Edit gift: ${gift.name}` : `Add a gift for ${WHO[forRole]}`}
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
                { gift, image, fields, name: trimmed },
                { onSuccess: (warning) => onDone(gift ? `Saved "${trimmed}".` : `Added "${trimmed}" for ${WHO[forRole]}.`, warning) },
              )
            }
          >
            {image ? 'Upload and save' : gift ? 'Save changes' : 'Add gift'}
          </Button>
        </>
      }
    >
      <div className="cu-split">
        <div>
          <FilePick
            label={gift?.imagePath ? 'Picture (choose a new one to replace it)' : 'Picture (optional)'}
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            title={checking ? 'Checking the picture…' : image ? `Chosen: ${image.file.name}` : 'Choose a picture, or drop it here'}
            hint="JPG, PNG or WebP, at most 300 KB. Square works best, about 400 × 400 px: the app shows it at most 120 px wide."
            onPick={(f) => void pick(f)}
            disabled={save.isPending}
          />
          {imageError ? <div className="banner banner-error">{imageError}</div> : null}
          <div className="cu-gift-preview">
            <Thumb url={preview} name={trimmed || 'Gift'} size="lg" />
            <div>
              <strong>{trimmed || 'Gift name'}</strong>
              <div className="muted">{pointsOk ? `${num(n)} points` : 'Points'}</div>
              <span className="muted">{preview ? 'As the app shows it.' : 'No picture: the app shows a gift icon.'}</span>
            </div>
          </div>
          {image ? (
            <p className="cu-file-facts">
              {image.width} × {image.height} px · {fileSize(image.file.size)} · {image.ext.toUpperCase()}
            </p>
          ) : null}
          {gift?.imagePath && !image ? (
            <Button small variant="ghost" onClick={() => setRemovePicture(!removePicture)} disabled={save.isPending}>
              {removePicture ? 'Keep the picture' : 'Remove the picture'}
            </Button>
          ) : null}
        </div>
        <div>
          <Field label="Name" value={name} onChange={setName} maxLength={NAME_MAX + 10} required autoFocus error={nameError} hint={`e.g. Bicycle. ${trimmed.length}/${NAME_MAX}.`} />
          <Field
            label="Points needed"
            value={points}
            onChange={setPoints}
            required
            placeholder="e.g. 500"
            error={pointsError}
            hint="Redeeming takes this many points from the user's available balance."
          />
          <Field
            label="Description (optional)"
            value={description}
            onChange={setDescription}
            maxLength={DESCRIPTION_MAX + 200}
            multiline
            rows={5}
            placeholder="e.g. Goa, 3 days and 2 nights for two. Hotel and breakfast included."
            error={detailsError}
            hint={`Shown under "Details" when the user opens the gift in the app. Line breaks are kept. ${num(details.length)}/${num(DESCRIPTION_MAX)}.`}
          />
          <ToggleField label="Show in the app" checked={active} onChange={setActive} on="On: users can see and redeem it" off="Off: kept here, hidden from the app" />
          {gift && (gift.pending > 0 || gift.delivered > 0) ? (
            <Notice tone="blue">Requests already made keep the name and points they were made with.</Notice>
          ) : null}
        </div>
      </div>
      <ErrorBanner error={save.error} />
    </Dialog>
  );
}

// ------------------------------------------------------------------ delete

function DeleteDialog({ gift, onClose, onDone }: { gift: AdminGift; onClose: () => void; onDone: (text: string, warning: string | null) => void }) {
  const remove = useAction((g: AdminGift) => forgetAndDelete('banners', g.imagePath, () => adminApi.deleteGift({ id: g.id })));
  return (
    <Dialog
      open
      danger
      title={`Delete "${gift.name}"?`}
      onClose={() => {
        if (!remove.isPending) onClose();
      }}
      footer={
        <>
          <Button onClick={onClose} disabled={remove.isPending}>
            Cancel
          </Button>
          <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate(gift, { onSuccess: (warning) => onDone(`Deleted "${gift.name}".`, warning) })}>
            Delete gift
          </Button>
        </>
      }
    >
      <div className="cu-gift-cell cu-gift-decide">
        <Thumb url={gift.imageUrl} name={gift.name} />
        <div>
          <strong>{gift.name}</strong> · {num(gift.points)} points
        </div>
      </div>
      <p>
        The gift leaves the app{gift.imagePath ? ' and its picture is deleted from storage' : ''}. Requests already made for it stay on this page
        with their name and points{gift.pending ? `, including the ${num(gift.pending)} still waiting` : ''}. To hide it for a while instead, switch it
        off.
      </p>
      <p>
        <strong>This can't be undone.</strong>
      </p>
      <ErrorBanner error={remove.error} />
    </Dialog>
  );
}
