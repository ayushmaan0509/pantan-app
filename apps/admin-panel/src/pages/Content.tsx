import './Customise.css';
import './Content.css';

import { type ReactNode, useEffect, useMemo, useState } from 'react';

import { ApiError } from '@/api/client';
import { useAction, useData } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { FaqItem, LegalKey, LegalText, SupportDetails } from '@/api/types';
import { num } from '@/lib/format';
import { emailError, hoursError, isTollFree, LIMITS, parseSimpleText, phoneError, type TextBlock } from '@/lib/simpleText';
import { Badge, Button, ErrorBanner, Icon, Loading, Notice, OrderButtons, PageHeader, Tabs, useToast } from '@/ui';

/**
 * Content (ADR-0019): the text Pantan can change without a new app: Terms & Conditions, the
 * Privacy Policy, and the Help & Support screen's contact details and FAQs. Users see a change the
 * next time they open that screen. Every save is in the activity log.
 */

type Tab = LegalKey | 'support';
const NAME: Record<LegalKey, string> = { terms: 'Terms & Conditions', privacy: 'Privacy Policy' };

/** The text as the server stores it: \n line breaks, trimmed. */
const normal = (s: string) => s.replace(/\r\n?/g, '\n').trim();

export function ContentPage() {
  const content = useData(['admin_get_content'], adminApi.getContent);
  const faqs = useData(['admin_list_faqs'], adminApi.listFaqs);
  const [tab, setTab] = useState<Tab>('terms');
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  // One stable callback per part, so the editors' effects don't re-run on every render.
  const mark = useMemo(() => {
    const cache: Record<string, (d: boolean) => void> = {};
    return (part: string) =>
      (cache[part] ??= (d: boolean) => setDirty((x) => (x[part] === d ? x : { ...x, [part]: d })));
  }, []);
  const anyDirty = Object.values(dirty).some(Boolean);

  // Leaving the page with unsaved text asks first.
  useEffect(() => {
    if (!anyDirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [anyDirty]);

  const label = (text: string, ...parts: string[]) => (parts.some((p) => dirty[p]) ? `${text} •` : text);

  return (
    <>
      <PageHeader
        eyebrow="App customisation"
        title="Content"
        subtitle="Terms & Conditions, the Privacy Policy and the Help & Support screen. Users see a change the next time they open that screen; no app update needed. Every save is in the activity log."
        actions={
          <Button
            onClick={() => {
              void content.refetch();
              void faqs.refetch();
            }}
            loading={content.isRefetching || faqs.isRefetching}
          >
            Refresh
          </Button>
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'terms', label: label('Terms & Conditions', 'terms') },
          { value: 'privacy', label: label('Privacy Policy', 'privacy') },
          { value: 'support', label: label('Help & Support', 'support', 'faqs') },
        ]}
      />
      <ErrorBanner error={content.error} onRetry={() => void content.refetch()} />
      {content.isPending ? (
        <Loading />
      ) : content.data ? (
        <>
          {/* Every editor stays mounted, so switching tabs keeps unsaved text. */}
          <div hidden={tab !== 'terms'}>
            <LegalEditor kind="terms" saved={content.data.terms} onDirty={mark('terms')} />
          </div>
          <div hidden={tab !== 'privacy'}>
            <LegalEditor kind="privacy" saved={content.data.privacy} onDirty={mark('privacy')} />
          </div>
          <div hidden={tab !== 'support'}>
            <HelpEditors saved={content.data.support} faqs={faqs.data} faqsError={faqs.error} retryFaqs={() => void faqs.refetch()} onDirty={mark} />
          </div>
        </>
      ) : null}
    </>
  );
}

// ------------------------------------------------------------------ Terms & Privacy

function LegalEditor({ kind, saved, onDirty }: { kind: LegalKey; saved: LegalText; onDirty: (d: boolean) => void }) {
  const toast = useToast();
  const [body, setBody] = useState(saved.body);
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  // A fresh copy from the server (after a save or Refresh) resets the form.
  useEffect(() => {
    setBody(saved.body);
    setTried(false);
    setServerError(null);
  }, [saved.body, saved.updatedAt]);

  const text = normal(body);
  const dirty = text !== saved.body;
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const tooLong = text.length > LIMITS.body;
  const error = serverError ?? (tooLong ? `Use at most ${num(LIMITS.body)} characters.` : tried && !text ? 'Enter the text.' : undefined);

  const save = useAction(adminApi.setContent, (r) =>
    toast.success(`${NAME[kind]} saved`, `Last updated ${r.lastUpdated ?? 'today'}. Users see it the next time they open it.`),
  );
  const onSave = () => {
    setTried(true);
    if (!text || tooLong) return;
    save.mutate(
      { key: kind, body: text },
      { onError: (e) => setServerError(e instanceof ApiError && e.meta.field === 'body' ? e.message : null) },
    );
  };

  return (
    <div className="cu-split">
      <section className="card">
        <div className="cu-group-head">
          <h2>{NAME[kind]}</h2>
          {saved.isSample ? (
            <Badge tone="amber" title="The app still shows the starting sample text and a 'Sample text' note.">
              Sample text
            </Badge>
          ) : null}
          <span className="muted">{saved.lastUpdated ? `Last updated ${saved.lastUpdated}` : 'Not saved yet'}</span>
        </div>
        <FormatHelp />
        <label className="field">
          <span className="field-label">Text</span>
          <textarea
            className={error ? 'ct-editor ct-bad' : 'ct-editor'}
            value={body}
            rows={22}
            spellCheck
            aria-invalid={!!error}
            onChange={(e) => {
              setServerError(null);
              setBody(e.target.value);
            }}
          />
          <span className="ct-count">
            {error ? <span className="field-error">{error}</span> : <span />}
            <span className={tooLong ? 'field-error' : 'muted'}>
              {num(text.length)} / {num(LIMITS.body)}
            </span>
          </span>
        </label>
        <div className="cu-ms-actions">
          <span className="cu-foot-note muted">{dirty ? 'Unsaved changes' : 'Saved'}</span>
          <Button onClick={() => setBody(saved.body)} disabled={!dirty || save.isPending}>
            Undo changes
          </Button>
          <Button variant="primary" onClick={onSave} loading={save.isPending} disabled={!dirty}>
            Save
          </Button>
        </div>
        {serverError ? null : <ErrorBanner error={save.error} />}
      </section>

      <section className="card">
        <div className="cu-group-head">
          <h2>Preview</h2>
          <span className="muted">Roughly how the screen looks in the app.</span>
        </div>
        <Phone title={NAME[kind]}>
          <p className="ct-ph-muted">Last updated: {dirty || !saved.lastUpdated ? 'the day you save' : saved.lastUpdated}</p>
          {text ? <SimpleText blocks={parseSimpleText(text)} /> : <p className="ct-ph-muted">Nothing to show yet.</p>}
        </Phone>
      </section>
    </div>
  );
}

function FormatHelp() {
  return (
    <div className="cu-rule ct-help">
      <Icon name="info" />
      <div>
        Plain text, no HTML. Leave a <strong>blank line</strong> between paragraphs. Start a line with{' '}
        <code># </code> for a <strong>heading</strong>, and with <code>- </code> for a <strong>bullet point</strong>.
      </div>
    </div>
  );
}

/** Groups headings with what follows them, as the app lays them out. */
function SimpleText({ blocks }: { blocks: TextBlock[] }) {
  return (
    <>
      {blocks.map((b, i) =>
        b.type === 'heading' ? (
          <h4 key={i} className="ct-ph-h">
            {b.text}
          </h4>
        ) : b.type === 'paragraph' ? (
          <p key={i} className="ct-ph-p">
            {b.text}
          </p>
        ) : (
          <ul key={i} className="ct-ph-ul">
            {b.items.map((item, j) => (
              <li key={j}>{item}</li>
            ))}
          </ul>
        ),
      )}
    </>
  );
}

function Phone({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="ct-phone">
      <div className="ct-ph-bar">
        <span aria-hidden>‹</span>
        <strong>{title}</strong>
      </div>
      <div className="ct-ph-body">{children}</div>
    </div>
  );
}

// ------------------------------------------------------------------ Help & Support

type SupportForm = { phone: string; whatsapp: string; email: string; hours: string };
type SupportField = keyof SupportForm;
type FaqRow = { key: number; question: string; answer: string };

const SUPPORT_FIELDS: { key: SupportField; label: string; placeholder: string; hint: string; type?: 'email' }[] = [
  { key: 'phone', label: 'Support phone number', placeholder: 'e.g. 1800-123-4567', hint: 'The red Call Support button. A number starting 1800 shows "Toll free".' },
  { key: 'whatsapp', label: 'WhatsApp number', placeholder: 'e.g. +91 98300 12345', hint: 'Opens a WhatsApp chat. A 10-digit number is treated as Indian (+91).' },
  { key: 'email', label: 'Support email', placeholder: 'e.g. support@pantan.in', hint: 'Opens the email app.', type: 'email' },
  { key: 'hours', label: 'Support hours', placeholder: 'e.g. Mon–Sat, 9 AM – 7 PM', hint: 'Shown as "Support hours: …".' },
];

const toForm = (s: SupportDetails): SupportForm => ({ phone: s.phone ?? '', whatsapp: s.whatsapp ?? '', email: s.email ?? '', hours: s.hours ?? '' });

function supportErrors(f: SupportForm): Partial<Record<SupportField, string>> {
  const e: Partial<Record<SupportField, string>> = {};
  const p = phoneError(f.phone);
  if (p) e.phone = p;
  const w = phoneError(f.whatsapp);
  if (w) e.whatsapp = w;
  const m = emailError(f.email);
  if (m) e.email = m;
  const h = hoursError(f.hours);
  if (h) e.hours = h;
  return e;
}

let nextKey = 1;
const toRows = (items: FaqItem[]): FaqRow[] => items.map((f) => ({ key: nextKey++, question: f.question, answer: f.answer }));
const faqOut = (rows: FaqRow[]) => rows.map((r) => ({ question: r.question.replace(/\s+/g, ' ').trim(), answer: normal(r.answer) }));

type FaqErrors = { list?: string; rows: Record<number, { question?: string; answer?: string }> };

function faqErrors(rows: FaqRow[]): FaqErrors {
  const e: FaqErrors = { rows: {} };
  if (rows.length > LIMITS.faqs) e.list = `Use at most ${LIMITS.faqs} questions.`;
  faqOut(rows).forEach((r, i) => {
    const row: { question?: string; answer?: string } = {};
    if (!r.question) row.question = 'Enter the question.';
    else if (r.question.length > LIMITS.question) row.question = `Use at most ${LIMITS.question} characters.`;
    if (!r.answer) row.answer = 'Enter the answer.';
    else if (r.answer.length > LIMITS.answer) row.answer = `Use at most ${num(LIMITS.answer)} characters.`;
    if (row.question || row.answer) e.rows[i] = row;
  });
  return e;
}

function HelpEditors({
  saved,
  faqs,
  faqsError,
  retryFaqs,
  onDirty,
}: {
  saved: SupportDetails;
  faqs: FaqItem[] | undefined;
  faqsError: unknown;
  retryFaqs: () => void;
  onDirty: (part: string) => (d: boolean) => void;
}) {
  const toast = useToast();

  // ---- contact details
  const [form, setForm] = useState<SupportForm>(() => toForm(saved));
  const [touched, setTouched] = useState<Partial<Record<SupportField, boolean>>>({});
  const [tried, setTried] = useState(false);
  const [serverField, setServerField] = useState<{ field: SupportField; message: string } | null>(null);
  const savedJson = JSON.stringify(toForm(saved));
  useEffect(() => {
    setForm(JSON.parse(savedJson) as SupportForm);
    setTouched({});
    setTried(false);
    setServerField(null);
  }, [savedJson]);
  const trimmed = (f: SupportForm): SupportForm => ({ phone: f.phone.trim(), whatsapp: f.whatsapp.trim(), email: f.email.trim(), hours: f.hours.trim() });
  const supportDirty = JSON.stringify(trimmed(form)) !== JSON.stringify(trimmed(JSON.parse(savedJson) as SupportForm));
  const markSupport = onDirty('support');
  useEffect(() => markSupport(supportDirty), [supportDirty, markSupport]);
  const errs = supportErrors(form);
  if (serverField && !errs[serverField.field]) errs[serverField.field] = serverField.message;

  const saveSupport = useAction(adminApi.setSupport, () =>
    toast.success('Help & Support details saved', 'Users see them the next time they open Help & Support.'),
  );
  const onSaveSupport = () => {
    setTried(true);
    if (Object.keys(supportErrors(form)).length) return;
    const t = trimmed(form);
    saveSupport.mutate(
      { phone: t.phone || null, whatsapp: t.whatsapp || null, email: t.email || null, hours: t.hours || null },
      {
        onError: (e) => {
          const f = e instanceof ApiError ? e.meta.field : undefined;
          if (f === 'phone' || f === 'whatsapp' || f === 'email' || f === 'hours') setServerField({ field: f, message: e.message });
        },
      },
    );
  };

  // ---- FAQs
  const faqsJson = JSON.stringify(faqs ?? null);
  const [rows, setRows] = useState<FaqRow[]>(() => toRows(faqs ?? []));
  const [faqTried, setFaqTried] = useState(false);
  const [faqServer, setFaqServer] = useState<{ index: number; field: 'question' | 'answer'; message: string } | null>(null);
  useEffect(() => {
    setRows(toRows((JSON.parse(faqsJson) as FaqItem[] | null) ?? []));
    setFaqTried(false);
    setFaqServer(null);
  }, [faqsJson]);
  const savedFaqs = JSON.stringify((faqs ?? []).map((f) => ({ question: f.question, answer: f.answer })));
  const faqsDirty = faqs !== undefined && JSON.stringify(faqOut(rows)) !== savedFaqs;
  const markFaqs = onDirty('faqs');
  useEffect(() => markFaqs(faqsDirty), [faqsDirty, markFaqs]);
  const fe = faqErrors(rows);
  if (faqServer) {
    const cur = fe.rows[faqServer.index] ?? {};
    if (!cur[faqServer.field]) fe.rows[faqServer.index] = { ...cur, [faqServer.field]: faqServer.message };
  }
  const showFaq = faqTried || !!faqServer;
  const hasFaqErrors = (e: FaqErrors) => !!e.list || Object.keys(e.rows).length > 0;

  const saveFaqs = useAction(adminApi.saveFaqs, (r) =>
    toast.success('FAQs saved', r.length ? `${r.length} questions. Users see them the next time they open Help & Support.` : 'The Help screen now shows no questions.'),
  );
  const editRow = (i: number, patch: Partial<FaqRow>) => {
    setFaqServer(null);
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  };
  const moveRow = (i: number, by: -1 | 1) => {
    setFaqServer(null);
    setRows((rs) => {
      const next = [...rs];
      [next[i], next[i + by]] = [next[i + by], next[i]];
      return next;
    });
  };
  const onSaveFaqs = () => {
    setFaqTried(true);
    if (hasFaqErrors(faqErrors(rows))) return;
    saveFaqs.mutate(
      { items: faqOut(rows) },
      {
        onError: (e) => {
          const field = e instanceof ApiError ? e.meta.field : undefined;
          const m = typeof field === 'string' ? /^items\.(\d+)\.(question|answer)$/.exec(field) : null;
          if (m) setFaqServer({ index: Number(m[1]), field: m[2] as 'question' | 'answer', message: e.message });
        },
      },
    );
  };

  return (
    <div className="cu-split">
      <div className="ct-stack">
        <section className="card">
          <div className="cu-group-head">
            <h2>Contact details</h2>
            {saved.isSample ? <Badge tone="amber">Placeholders</Badge> : null}
            <span className="muted">Leave a field empty to hide that row in the app.</span>
          </div>
          {saved.isSample ? (
            <Notice tone="amber">These are the starting placeholders. Enter Pantan&apos;s real support details and save.</Notice>
          ) : null}
          {SUPPORT_FIELDS.map((f) => {
            const err = tried || touched[f.key] || serverField?.field === f.key ? errs[f.key] : undefined;
            return (
              <label key={f.key} className="field">
                <span className="field-label">{f.label}</span>
                <input
                  type={f.type ?? 'text'}
                  value={form[f.key]}
                  placeholder={f.placeholder}
                  maxLength={f.key === 'email' ? 254 : f.key === 'hours' ? LIMITS.hours + 20 : 40}
                  className={err ? 'ct-bad' : undefined}
                  aria-invalid={!!err}
                  onChange={(e) => {
                    setServerField(null);
                    setForm((x) => ({ ...x, [f.key]: e.target.value }));
                  }}
                  onBlur={() => setTouched((x) => ({ ...x, [f.key]: true }))}
                />
                {err ? <span className="field-error">{err}</span> : <span className="field-hint">{f.hint}</span>}
              </label>
            );
          })}
          <div className="cu-ms-actions">
            <span className="cu-foot-note muted">{supportDirty ? 'Unsaved changes' : 'Saved'}</span>
            <Button onClick={() => setForm(toForm(saved))} disabled={!supportDirty || saveSupport.isPending}>
              Undo changes
            </Button>
            <Button variant="primary" onClick={onSaveSupport} loading={saveSupport.isPending} disabled={!supportDirty}>
              Save
            </Button>
          </div>
          {serverField ? null : <ErrorBanner error={saveSupport.error} />}
        </section>

        <section className="card">
          <div className="cu-group-head">
            <h2>FAQs</h2>
            <span className="muted">
              {rows.length} of {LIMITS.faqs}. Shown in this order under &quot;Common Questions&quot;.
            </span>
          </div>
          <ErrorBanner error={faqsError} onRetry={retryFaqs} />
          {faqs === undefined ? (
            faqsError ? null : <Loading />
          ) : (
            <>
              {rows.length === 0 ? (
                <div className="cu-empty">
                  <strong>No questions: the Help screen shows none.</strong>
                  <span className="muted">Add a question, or save to keep the list empty.</span>
                </div>
              ) : (
                <ol className="ct-faqs">
                  {rows.map((r, i) => {
                    const err = showFaq ? fe.rows[i] : undefined;
                    const qLen = r.question.replace(/\s+/g, ' ').trim().length;
                    const aLen = normal(r.answer).length;
                    return (
                      <li key={r.key} className="ct-faq">
                        <div className="ct-faq-side">
                          <span className="cu-banner-pos">{i + 1}</span>
                          <OrderButtons name={`question ${i + 1}`} first={i === 0} last={i === rows.length - 1} onMove={(by) => moveRow(i, by)} />
                        </div>
                        <div className="ct-faq-main">
                          <label className="field">
                            <span className="field-label">Question</span>
                            <input
                              value={r.question}
                              placeholder="e.g. How do I earn points?"
                              className={err?.question ? 'ct-bad' : undefined}
                              onChange={(e) => editRow(i, { question: e.target.value })}
                            />
                            <span className="ct-count">
                              {err?.question ? <span className="field-error">{err.question}</span> : <span />}
                              <span className={qLen > LIMITS.question ? 'field-error' : 'muted'}>
                                {qLen} / {LIMITS.question}
                              </span>
                            </span>
                          </label>
                          <label className="field">
                            <span className="field-label">Answer</span>
                            <textarea
                              value={r.answer}
                              rows={3}
                              className={err?.answer ? 'ct-bad' : undefined}
                              onChange={(e) => editRow(i, { answer: e.target.value })}
                            />
                            <span className="ct-count">
                              {err?.answer ? <span className="field-error">{err.answer}</span> : <span />}
                              <span className={aLen > LIMITS.answer ? 'field-error' : 'muted'}>
                                {num(aLen)} / {num(LIMITS.answer)}
                              </span>
                            </span>
                          </label>
                        </div>
                        <Button small variant="ghost" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} title={`Delete question ${i + 1}`}>
                          <Icon name="trash" />
                        </Button>
                      </li>
                    );
                  })}
                </ol>
              )}
              {showFaq && fe.list ? <p className="field-error">{fe.list}</p> : null}
              <div className="cu-ms-actions">
                <Button onClick={() => setRows((rs) => [...rs, { key: nextKey++, question: '', answer: '' }])} disabled={rows.length >= LIMITS.faqs}>
                  <Icon name="plus" /> Add question
                </Button>
                <span className="cu-foot-note muted">{faqsDirty ? 'Unsaved changes' : 'Saved'}</span>
                <Button onClick={() => setRows(toRows(faqs))} disabled={!faqsDirty || saveFaqs.isPending}>
                  Undo changes
                </Button>
                <Button variant="primary" onClick={onSaveFaqs} loading={saveFaqs.isPending} disabled={!faqsDirty}>
                  Save FAQs
                </Button>
              </div>
              {faqServer ? null : <ErrorBanner error={saveFaqs.error} />}
            </>
          )}
        </section>
      </div>

      <section className="card ct-sticky">
        <div className="cu-group-head">
          <h2>Preview</h2>
          <span className="muted">Roughly how Help & Support looks in the app.</span>
        </div>
        <HelpPreview form={trimmed(form)} faqs={faqOut(rows).filter((f) => f.question)} />
      </section>
    </div>
  );
}

function HelpPreview({ form, faqs }: { form: SupportForm; faqs: { question: string; answer: string }[] }) {
  const [open, setOpen] = useState(0);
  const none = !form.phone && !form.whatsapp && !form.email && !form.hours;
  return (
    <Phone title="Help & Support">
      <p className="ct-ph-intro">How can we help you today?</p>
      {form.phone ? (
        <div className="ct-ph-call">
          <span className="ct-ph-call-icon" aria-hidden>
            ✆
          </span>
          <span>
            <strong>Call Support</strong>
            <small>{isTollFree(form.phone) ? `${form.phone} · Toll free` : form.phone}</small>
          </span>
        </div>
      ) : null}
      {form.whatsapp ? <PreviewRow label="WhatsApp Support" value={form.whatsapp} /> : null}
      {form.email ? <PreviewRow label="Email Support" value={form.email} /> : null}
      {form.hours ? <p className="ct-ph-muted">◷ Support hours: {form.hours}</p> : null}
      {none ? <p className="ct-ph-muted">No contact details: users see only the questions.</p> : null}
      {faqs.length ? (
        <>
          <h4 className="ct-ph-h">Common Questions</h4>
          <div className="ct-ph-faqs">
            {faqs.map((f, i) => (
              <div key={i} className="ct-ph-faq">
                <button type="button" onClick={() => setOpen((o) => (o === i ? -1 : i))} aria-expanded={open === i}>
                  <span>{f.question}</span>
                  <span aria-hidden>{open === i ? '▴' : '▾'}</span>
                </button>
                {open === i ? <p>{f.answer}</p> : null}
              </div>
            ))}
          </div>
        </>
      ) : null}
    </Phone>
  );
}

function PreviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="ct-ph-row">
      <strong>{label}</strong>
      <small>{value}</small>
    </div>
  );
}
