import './Customise.css';

import { useState } from 'react';

import { useAction, useData } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { AdminBrochure, PdfFile, ProductKind, SaveBrochureArgs } from '@/api/types';
import { date, fileSize, num } from '@/lib/format';
import { KIND_OPTIONS, kindLabel } from '@/lib/kinds';
import { type CheckedPdf, checkPdf, forgetAndDelete, paths, uploadAndSave } from '@/lib/uploads';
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
  Loading,
  Notice,
  PageHeader,
  Select,
  Table,
  type Tone,
} from '@/ui';

import { StorageMeter, storageLeft, useStorageUsage } from './StorageMeter';

/**
 * PDFs and brochures (ADR-0012 §2): each product group's catalogue, the "All products" catalogue,
 * and brochures. A PDF is uploaded straight to the public `catalogue` bucket, then saved with its
 * page count and size. The app downloads a file once, on first tap, keeps it, and opens it in the
 * phone's PDF viewer; it downloads again only when a new version is uploaded. Without an upload the
 * app keeps its built-in sample.
 */

const MAX_PAGES = 2000;
const TITLE_MAX = 80;
const CATEGORY_MAX = 40;

/** A catalogue row: a group, or the "All products" catalogue (groupId 'all'). */
type Catalogue = { groupId: string; name: string; docId: string | null; file: PdfFile | null };

type Done = { text: string; tone: Tone };

function FileCell({ file, sample }: { file: PdfFile | null; sample?: { pages: number; sizeMb: number } }) {
  if (file) {
    return (
      <>
        <a className="cu-open" href={file.fileUrl} target="_blank" rel="noopener noreferrer">
          Open PDF <Icon name="external" />
        </a>
        <div className="muted">
          {num(file.pages)} {file.pages === 1 ? 'page' : 'pages'} · {file.sizeMb} MB
        </div>
      </>
    );
  }
  return sample ? (
    <span className="muted">
      Sample: {num(sample.pages)} pages · {sample.sizeMb} MB
    </span>
  ) : (
    <span className="muted">—</span>
  );
}

function Updated({ file }: { file: PdfFile | null }) {
  if (!file) return <span className="muted">—</span>;
  return (
    <>
      <div>{date(file.updatedAt)}</div>
      {file.updatedBy ? <div className="muted">by {file.updatedBy}</div> : null}
    </>
  );
}

function InApp({ file, sample }: { file: PdfFile | null; sample: boolean }) {
  if (file) return <Badge tone="green">Uploaded PDF</Badge>;
  return sample ? <Badge tone="neutral">Built-in sample</Badge> : <Badge tone="amber">No PDF</Badge>;
}

export function PdfsPage() {
  const list = useData(['admin_list_pdfs'], adminApi.listPdfs);
  const storage = useStorageUsage();
  const [uploading, setUploading] = useState<Catalogue | null>(null);
  const [removing, setRemoving] = useState<Catalogue | null>(null);
  const [brochure, setBrochure] = useState<AdminBrochure | 'new' | null>(null);
  const [deleting, setDeleting] = useState<AdminBrochure | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const room = storageLeft(storage.data);

  const finish = (text: string, warning: string | null) => {
    setUploading(null);
    setRemoving(null);
    setBrochure(null);
    setDeleting(null);
    setDone(warning ? { text: warning, tone: 'amber' } : { text, tone: 'green' });
  };

  const d = list.data;
  const catalogues: Catalogue[] = d
    ? [{ groupId: 'all', name: 'All products', docId: 'catalogue', file: d.catalogue }, ...d.groups]
    : [];

  const catalogueColumns: Column<Catalogue>[] = [
    {
      header: 'Catalogue',
      cell: (c) => (
        <span className="cu-doc">
          <span className={`cu-tile cu-tile-sm ${c.file ? 'cu-tile-red' : 'cu-tile-ink'}`}>
            <Icon name="file" />
          </span>
          <span>
            <strong>{c.name}</strong>
            <div className="muted">{c.groupId === 'all' ? 'The complete catalogue' : 'Group catalogue'}</div>
          </span>
        </span>
      ),
    },
    { header: 'In the app', cell: (c) => <InApp file={c.file} sample={c.docId !== null} /> },
    { header: 'File', cell: (c) => <FileCell file={c.file} /> },
    { header: 'Last updated', cell: (c) => <Updated file={c.file} /> },
    {
      header: '',
      align: 'right',
      cell: (c) => (
        <div className="row gap cu-actions">
          <Button small onClick={() => setUploading(c)}>
            <Icon name="upload" /> {c.file ? 'Replace' : 'Upload'}
          </Button>
          {c.file ? (
            <Button small variant="danger" onClick={() => setRemoving(c)}>
              Remove
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const brochureColumns: Column<AdminBrochure>[] = [
    {
      header: 'Brochure',
      cell: (b) => (
        <span className="cu-doc">
          <span className={`cu-tile cu-tile-sm ${b.file ? 'cu-tile-red' : 'cu-tile-ink'}`}>
            <Icon name="file" />
          </span>
          <span>
            <strong>{b.title}</strong>
            <div className="muted">{b.category}</div>
          </span>
        </span>
      ),
    },
    { header: 'Picture', cell: (b) => kindLabel(b.kind) },
    { header: 'In the app', cell: (b) => <InApp file={b.file} sample /> },
    { header: 'File', cell: (b) => <FileCell file={b.file} sample={b} /> },
    { header: 'Last updated', cell: (b) => <Updated file={b.file} /> },
    {
      header: '',
      align: 'right',
      cell: (b) => (
        <div className="row gap cu-actions">
          <Button small onClick={() => setBrochure(b)}>
            <Icon name="edit" /> Edit
          </Button>
          <Button small variant="danger" onClick={() => setDeleting(b)} title="Delete this brochure">
            <Icon name="trash" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        eyebrow="App customisation"
        title="PDFs & brochures"
        subtitle="Catalogues and brochures that open in the phone's own PDF viewer. The app downloads a file once, on first tap, and keeps it; it downloads again only after you upload a new version."
      />
      <StorageMeter q={storage} />
      {done ? (
        <Notice tone={done.tone}>
          <span>{done.text}</span>
          <Button small variant="ghost" onClick={() => setDone(null)}>
            Dismiss
          </Button>
        </Notice>
      ) : null}
      <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
      {list.isPending ? (
        <Loading />
      ) : d ? (
        <>
          <Card title="Product catalogues" actions={<span className="muted">PDF only, at most 8 MB each</span>}>
            <p className="muted cu-card-note">
              Until you upload one, the app shows its built-in sample. A group marked "No PDF" shows no catalogue in the app.
            </p>
            <Table rows={catalogues} columns={catalogueColumns} rowKey={(c) => c.groupId} />
          </Card>
          <Card
            title="Brochures"
            actions={
              <Button small variant="primary" onClick={() => setBrochure('new')}>
                <Icon name="plus" /> Add brochure
              </Button>
            }
          >
            <Table rows={d.brochures} columns={brochureColumns} rowKey={(b) => b.id} empty="No brochures. Add one to show it in the app." />
          </Card>
        </>
      ) : null}

      {uploading ? <CataloguePdfDialog target={uploading} room={room} onClose={() => setUploading(null)} onDone={finish} /> : null}
      {removing ? <RemoveDialog target={removing} onClose={() => setRemoving(null)} onDone={finish} /> : null}
      {brochure ? (
        <BrochureDialog brochure={brochure === 'new' ? null : brochure} room={room} onClose={() => setBrochure(null)} onDone={finish} />
      ) : null}
      {deleting ? <DeleteBrochureDialog brochure={deleting} onClose={() => setDeleting(null)} onDone={finish} /> : null}
    </>
  );
}

// ------------------------------------------------------------------ choosing a PDF

/** A chosen PDF, checked in the browser, with its page count (read from the file, or typed). */
function usePdfPick(room: number | undefined) {
  const [pdf, setPdf] = useState<CheckedPdf | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [pagesText, setPagesText] = useState('');

  const pick = async (file: File) => {
    setPdf(null);
    setError(null);
    setChecking(true);
    try {
      const checked = await checkPdf(file);
      if (room !== undefined && checked.file.size > room) {
        throw new Error(`There's only ${fileSize(Math.max(room, 0))} of storage left. Remove old PDFs or banners first.`);
      }
      setPdf(checked);
      setPagesText(checked.pages ? String(checked.pages) : '');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  };

  const t = pagesText.trim();
  const pages = /^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= MAX_PAGES ? Number(t) : undefined;
  return { pdf, error, checking, pagesText, setPagesText, pages, pick };
}

function PdfPickFields({ p, label, busy }: { p: ReturnType<typeof usePdfPick>; label: string; busy: boolean }) {
  const { pdf } = p;
  return (
    <>
      <FilePick
        label={label}
        accept="application/pdf,.pdf"
        title={p.checking ? 'Reading the PDF…' : pdf ? `Chosen: ${pdf.file.name}` : 'Choose a PDF, or drop it here'}
        hint="PDF only, at most 8 MB."
        onPick={(f) => void p.pick(f)}
        disabled={busy}
      />
      {p.error ? <div className="banner banner-error">{p.error}</div> : null}
      {pdf ? (
        <>
          <p className="cu-file-facts">
            {pdf.file.name} · {pdf.sizeMb} MB
            {pdf.pages ? ` · ${num(pdf.pages)} ${pdf.pages === 1 ? 'page' : 'pages'}` : ''}
          </p>
          <Field
            label="Pages"
            type="number"
            value={p.pagesText}
            onChange={p.setPagesText}
            required
            hint={pdf.pages ? 'Read from the file. Change it if it looks wrong.' : "Couldn't read the page count from this file. Enter it."}
            error={p.pagesText.trim() !== '' && p.pages === undefined ? `Enter a whole number from 1 to ${num(MAX_PAGES)}.` : undefined}
          />
        </>
      ) : null}
    </>
  );
}

// ------------------------------------------------------------------ a group's catalogue

function CataloguePdfDialog({ target, room, onClose, onDone }: { target: Catalogue; room: number | undefined; onClose: () => void; onDone: (text: string, warning: string | null) => void }) {
  const p = usePdfPick(room);
  const save = useAction(async ({ pdf, pages }: { pdf: CheckedPdf; pages: number }) => {
    const { warning } = await uploadAndSave(
      'catalogue',
      { path: paths.groupPdf(target.groupId), file: pdf.file, contentType: 'application/pdf' },
      (path) => adminApi.setGroupPdf({ groupId: target.groupId, path, pages, sizeMb: pdf.sizeMb }),
      target.file?.path,
    );
    return warning;
  });
  const name = target.groupId === 'all' ? 'the All products catalogue' : `the ${target.name} catalogue`;
  const ready = p.pdf && p.pages !== undefined ? { pdf: p.pdf, pages: p.pages } : null;

  return (
    <Dialog
      open
      title={target.file ? `Replace ${name}` : `Upload ${name}`}
      onClose={() => {
        if (!save.isPending) onClose();
      }}
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!ready || p.checking}
            loading={save.isPending}
            onClick={() => ready && save.mutate(ready, { onSuccess: (warning) => onDone(`Uploaded ${name}.`, warning) })}
          >
            Upload and save
          </Button>
        </>
      }
    >
      {target.file ? (
        <p className="muted cu-intro">
          Now: {num(target.file.pages)} pages · {target.file.sizeMb} MB, updated {date(target.file.updatedAt)}. The new file replaces it, and phones
          download the new version the next time someone opens it.
        </p>
      ) : (
        <p className="muted cu-intro">The app shows this PDF instead of its built-in sample.</p>
      )}
      <PdfPickFields p={p} label="PDF" busy={save.isPending} />
      <ErrorBanner error={save.error} />
    </Dialog>
  );
}

function RemoveDialog({ target, onClose, onDone }: { target: Catalogue; onClose: () => void; onDone: (text: string, warning: string | null) => void }) {
  const remove = useAction((c: Catalogue) => forgetAndDelete('catalogue', c.file?.path, () => adminApi.clearGroupPdf({ groupId: c.groupId })));
  const all = target.groupId === 'all';
  return (
    <Dialog
      open
      title={`Remove the ${target.name} PDF?`}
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
            onClick={() => remove.mutate(target, { onSuccess: (warning) => onDone(`Removed the ${target.name} PDF.`, warning) })}
          >
            Remove PDF
          </Button>
        </>
      }
    >
      <p>
        {all
          ? 'The app goes back to its built-in sample catalogue.'
          : `The app goes back to its built-in sample for ${target.name}, if it has one; otherwise the group shows no catalogue.`}{' '}
        The uploaded file is deleted from storage.
      </p>
      <ErrorBanner error={remove.error} />
    </Dialog>
  );
}

// ------------------------------------------------------------------ brochures

type BrochureDraft = { brochure: AdminBrochure | null; fields: SaveBrochureArgs; pdf: CheckedPdf | null; pages: number | undefined; title: string };

async function saveBrochure(d: BrochureDraft): Promise<string | null> {
  const { pdf, pages } = d;
  if (!pdf || pages === undefined) {
    await adminApi.saveBrochure({ ...d.fields, id: d.brochure?.id });
    return null;
  }
  const { warning } = await uploadAndSave(
    'catalogue',
    { path: paths.brochure(d.title), file: pdf.file, contentType: 'application/pdf' },
    (path) => adminApi.saveBrochure({ ...d.fields, id: d.brochure?.id, path, pages, sizeMb: pdf.sizeMb }),
    d.brochure?.file?.path,
  );
  return warning;
}

function BrochureDialog({ brochure, room, onClose, onDone }: { brochure: AdminBrochure | null; room: number | undefined; onClose: () => void; onDone: (text: string, warning: string | null) => void }) {
  const [titleText, setTitleText] = useState(brochure?.title ?? '');
  const [categoryText, setCategoryText] = useState(brochure?.category ?? '');
  const [kind, setKind] = useState<ProductKind>(brochure?.kind ?? 'switch');
  const p = usePdfPick(room);
  const save = useAction(saveBrochure);

  const title = titleText.trim();
  const category = categoryText.trim();
  const fields: SaveBrochureArgs = {};
  if (!brochure || title !== brochure.title) fields.title = title;
  if (!brochure || category !== brochure.category) fields.category = category;
  if (!brochure || kind !== brochure.kind) fields.kind = kind;
  const fileOk = p.pdf ? p.pages !== undefined : brochure !== null;
  const changed = !brochure || p.pdf !== null || Object.keys(fields).length > 0;
  const missing: string | null = !title ? 'Give it a title.' : !category ? 'Give it a category.' : !fileOk ? (p.pdf ? 'Enter the page count.' : 'Choose a PDF.') : null;

  return (
    <Dialog
      open
      title={brochure ? `Edit brochure: ${brochure.title}` : 'Add a brochure'}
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
            disabled={missing !== null || !changed || p.checking}
            loading={save.isPending}
            onClick={() =>
              save.mutate(
                { brochure, fields, pdf: p.pdf, pages: p.pages, title },
                { onSuccess: (warning) => onDone(brochure ? `Saved the brochure "${title}".` : `Added the brochure "${title}".`, warning) },
              )
            }
          >
            {p.pdf ? 'Upload and save' : brochure ? 'Save changes' : 'Add brochure'}
          </Button>
        </>
      }
    >
      <Field label="Title" value={titleText} onChange={setTitleText} maxLength={TITLE_MAX} required hint={`${titleText.length}/${TITLE_MAX}`} />
      <Field
        label="Category"
        value={categoryText}
        onChange={setCategoryText}
        maxLength={CATEGORY_MAX}
        required
        placeholder="e.g. Switches"
        hint={`The small heading above the title in the app. ${categoryText.length}/${CATEGORY_MAX}`}
      />
      <Select label="Picture" value={kind} onChange={setKind} options={KIND_OPTIONS} />
      {brochure && !brochure.file ? (
        <p className="muted">The app shows a built-in sample for this brochure until you upload its PDF.</p>
      ) : null}
      <PdfPickFields p={p} label={brochure ? 'PDF (choose a new one to replace it)' : 'PDF'} busy={save.isPending} />
      <ErrorBanner error={save.error} />
    </Dialog>
  );
}

function DeleteBrochureDialog({ brochure, onClose, onDone }: { brochure: AdminBrochure; onClose: () => void; onDone: (text: string, warning: string | null) => void }) {
  const remove = useAction((b: AdminBrochure) => forgetAndDelete('catalogue', b.file?.path, () => adminApi.deleteBrochure({ id: b.id })));
  return (
    <Dialog
      open
      title={`Delete "${brochure.title}"?`}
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
            onClick={() => remove.mutate(brochure, { onSuccess: (warning) => onDone(`Deleted the brochure "${brochure.title}".`, warning) })}
          >
            Delete brochure
          </Button>
        </>
      }
    >
      <p>
        It disappears from the app's brochure list{brochure.file ? ', and its uploaded PDF is deleted from storage' : ''}.
      </p>
      <p>
        <strong>This can't be undone.</strong>
      </p>
      <ErrorBanner error={remove.error} />
    </Dialog>
  );
}
