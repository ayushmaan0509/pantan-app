import './Customise.css';

import { useEffect, useState } from 'react';

import { ApiError } from '@/api/client';
import { useAction, useData } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { MilestoneLevel, MilestoneRole, Milestones } from '@/api/types';
import { num } from '@/lib/format';
import { Button, ErrorBanner, Icon, Loading, PageHeader, Tabs, useToast } from '@/ui';

/**
 * Milestones (ADR-0015 §2): the levels electricians and dealers see on My Rewards, from their
 * lifetime earned points. Display only: a level gives no points, cash or other benefit. One list
 * per role; an empty list hides the card for that role. Every save is in the activity log.
 */

const TABS: { value: MilestoneRole; label: string }[] = [
  { value: 'ELECTRICIAN', label: 'Electrician' },
  { value: 'DEALER', label: 'Dealer' },
];
const MAX_LEVELS = 8;
const MAX_NAME = 24;
const STARTING: MilestoneLevel[] = [
  { name: 'Starter', points: 0 },
  { name: 'Bronze', points: 500 },
  { name: 'Silver', points: 2000 },
  { name: 'Gold', points: 5000 },
  { name: 'Platinum', points: 10000 },
];

type Row = { key: number; name: string; points: string };
type Errors = { list?: string; rows: Record<number, { name?: string; points?: string }> };

let nextKey = 1;
const toRows = (levels: MilestoneLevel[]): Row[] => levels.map((l) => ({ key: nextKey++, name: l.name, points: String(l.points) }));

/** The same rules the server checks, so mistakes show before saving. */
function validate(rows: Row[]): Errors {
  const e: Errors = { rows: {} };
  const put = (i: number, field: 'name' | 'points', msg: string) => {
    e.rows[i] = { ...e.rows[i], [field]: e.rows[i]?.[field] ?? msg };
  };
  if (rows.length === 1 || rows.length > MAX_LEVELS) e.list = `Use 2 to ${MAX_LEVELS} levels, or none to hide milestones.`;
  const seen = new Set<string>();
  let prev = -1;
  rows.forEach((r, i) => {
    const name = r.name.trim();
    if (!name) put(i, 'name', 'Enter a name.');
    else if (name.length > MAX_NAME) put(i, 'name', `Use at most ${MAX_NAME} characters.`);
    else if (seen.has(name.toLowerCase())) put(i, 'name', 'Each level needs a different name.');
    seen.add(name.toLowerCase());
    const p = r.points.trim();
    const n = Number(p);
    if (!/^\d+$/.test(p) || !Number.isSafeInteger(n)) {
      put(i, 'points', 'Points must be a whole number.');
      prev = Number.POSITIVE_INFINITY;
      return;
    }
    if (i === 0 && n !== 0) put(i, 'points', 'The first level starts at 0 points.');
    else if (i > 0 && n <= prev) put(i, 'points', 'Each level needs more points than the one before.');
    prev = n;
  });
  return e;
}

const hasErrors = (e: Errors) => !!e.list || Object.keys(e.rows).length > 0;
const toLevels = (rows: Row[]): MilestoneLevel[] => rows.map((r) => ({ name: r.name.trim(), points: Number(r.points.trim()) }));

export function MilestonesPage() {
  const data = useData(['admin_get_milestones'], adminApi.getMilestones);
  const [role, setRole] = useState<MilestoneRole>('ELECTRICIAN');

  return (
    <>
      <PageHeader
        eyebrow="App customisation"
        title="Milestones"
        subtitle="The levels electricians and dealers see on My Rewards, based on the points they have earned in total (redeeming never lowers a level). Levels are for show only: reaching one gives no points or cash. The app picks up a change within about 5 minutes. Every save is in the activity log."
        actions={
          <Button onClick={() => void data.refetch()} loading={data.isRefetching}>
            Refresh
          </Button>
        }
      />
      <Tabs value={role} onChange={setRole} tabs={TABS} />
      <ErrorBanner error={data.error} onRetry={() => void data.refetch()} />
      {data.isPending ? <Loading /> : data.data ? <Editor key={role} role={role} saved={data.data} /> : null}
    </>
  );
}

function Editor({ role, saved }: { role: MilestoneRole; saved: Milestones }) {
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>(() => toRows(saved[role]));
  const [serverError, setServerError] = useState<{ index: number; field: 'name' | 'points'; message: string } | null>(null);
  const [tried, setTried] = useState(false);
  const who = role === 'ELECTRICIAN' ? 'electricians' : 'dealers';

  // A fresh copy from the server (after a save or Refresh) resets the form.
  const savedJson = JSON.stringify(saved[role]);
  useEffect(() => {
    setRows(toRows(JSON.parse(savedJson) as MilestoneLevel[]));
    setTried(false);
    setServerError(null);
  }, [savedJson]);

  const save = useAction(adminApi.setMilestones, (r) => {
    const n = r[role].length;
    toast.success(
      `Milestones saved for ${who}`,
      n ? `${n} levels. The app shows them within about 5 minutes.` : `The card is now hidden for ${who}.`,
    );
  });

  const errors = validate(rows);
  if (serverError) {
    const cur = errors.rows[serverError.index] ?? {};
    if (!cur[serverError.field]) errors.rows[serverError.index] = { ...cur, [serverError.field]: serverError.message };
  }
  const show = tried || !!serverError;
  const dirty = JSON.stringify(toLevels(rows)) !== savedJson;

  const edit = (i: number, patch: Partial<Row>) => {
    setServerError(null);
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  };
  const remove = (i: number) => {
    setServerError(null);
    setRows((rs) => rs.filter((_, j) => j !== i));
  };
  const add = () => {
    setServerError(null);
    setRows((rs) => {
      const last = rs.length ? Number(rs[rs.length - 1].points) || 0 : -1;
      return [...rs, { key: nextKey++, name: '', points: String(rs.length ? last + 1000 : 0) }];
    });
  };
  const onSave = () => {
    setTried(true);
    if (hasErrors(validate(rows))) return;
    save.mutate(
      { role, levels: toLevels(rows) },
      {
        onError: (e) => {
          const field = e instanceof ApiError ? e.meta.field : undefined;
          const m = typeof field === 'string' ? /^levels\.(\d+)\.(name|points)$/.exec(field) : null;
          if (m) setServerError({ index: Number(m[1]), field: m[2] as 'name' | 'points', message: e.message });
        },
      },
    );
  };

  const previewOk = rows.length >= 2 && !hasErrors(validate(rows));

  return (
    <div className="cu-split">
      <section className="card">
        <div className="cu-group-head">
          <h2>Levels for {who}</h2>
          <span className="muted">
            2 to {MAX_LEVELS} levels. The first starts at 0 points; each needs more points than the one before.
          </span>
        </div>
        {rows.length === 0 ? (
          <div className="cu-empty">
            <strong>No levels: milestones are hidden for {who}.</strong>
            <span className="muted">Add levels to show the card on their My Rewards screen again.</span>
            <Button onClick={() => setRows(toRows(STARTING))}>Use the starting levels</Button>
          </div>
        ) : (
          <table className="cu-ms-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th>Points needed</th>
                <th aria-label="Remove" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const err = show ? errors.rows[i] : undefined;
                return (
                  <tr key={r.key}>
                    <td className="muted">{i + 1}</td>
                    <td>
                      <input
                        aria-label={`Level ${i + 1} name`}
                        value={r.name}
                        maxLength={MAX_NAME + 10}
                        placeholder="e.g. Gold"
                        className={err?.name ? 'cu-ms-bad' : undefined}
                        onChange={(e) => edit(i, { name: e.target.value })}
                      />
                      {err?.name ? <span className="field-error">{err.name}</span> : null}
                    </td>
                    <td>
                      <input
                        aria-label={`Level ${i + 1} points`}
                        value={r.points}
                        inputMode="numeric"
                        className={err?.points ? 'cu-ms-bad' : undefined}
                        onChange={(e) => edit(i, { points: e.target.value })}
                      />
                      {err?.points ? <span className="field-error">{err.points}</span> : null}
                    </td>
                    <td>
                      <Button small variant="ghost" onClick={() => remove(i)} title={`Remove level ${i + 1}`}>
                        <Icon name="trash" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {show && errors.list ? <p className="field-error">{errors.list}</p> : null}
        <div className="cu-ms-actions">
          <Button onClick={add} disabled={rows.length >= MAX_LEVELS}>
            <Icon name="plus" /> Add level
          </Button>
          {rows.length > 0 ? (
            <Button onClick={() => setRows([])} title={`Hide milestones for ${who}`}>
              Remove all (hide)
            </Button>
          ) : null}
          <span className="cu-foot-note muted">{dirty ? 'Unsaved changes' : 'Saved'}</span>
          <Button onClick={() => setRows(toRows(saved[role]))} disabled={!dirty || save.isPending}>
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
          <span className="muted">Roughly how the card looks in the app.</span>
        </div>
        {rows.length === 0 ? (
          <p className="muted">Hidden: {who} won&apos;t see a milestones card.</p>
        ) : previewOk ? (
          <Preview levels={toLevels(rows)} />
        ) : (
          <p className="muted">Fix the levels on the left to see the preview.</p>
        )}
      </section>
    </div>
  );
}

/** Where a user with `earned` lifetime points stands, as the app works it out. */
function place(levels: MilestoneLevel[], earned: number) {
  let index = 0;
  levels.forEach((l, i) => {
    if (l.points <= earned) index = i;
  });
  const next = levels[index + 1];
  const segment = next ? Math.min(1, (earned - levels[index].points) / (next.points - levels[index].points)) : 1;
  return { index, next, position: next ? (index + segment) / (levels.length - 1) : 1 };
}

function Preview({ levels }: { levels: MilestoneLevel[] }) {
  const top = levels[levels.length - 1].points;
  const [sample, setSample] = useState(() => Math.round((levels[1].points + (levels[2]?.points ?? levels[1].points * 2)) / 2));
  const earned = Math.max(0, Math.min(sample, top));
  const p = place(levels, earned);
  const current = levels[p.index];
  const last = levels.length - 1;

  return (
    <div className="cu-ms-preview">
      <div className="cu-ms-track">
        <div className="cu-ms-rail" />
        <div className="cu-ms-fill" style={{ width: `${p.position * 100}%` }} />
        {levels.map((l, i) => (
          <span
            key={`${l.name}-${i}`}
            className={i <= p.index ? 'cu-ms-node cu-ms-node-lit' : 'cu-ms-node'}
            style={{ left: `${(i / last) * 100}%` }}
          />
        ))}
        <span className="cu-ms-marker" style={{ left: `${p.position * 100}%` }}>
          <Icon name="electrician" />
        </span>
      </div>
      <div className="cu-ms-labels">
        {levels.map((l, i) => (
          <span key={`${l.name}-${i}`} style={{ left: `${(i / last) * 100}%` }} className={i <= p.index ? 'cu-ms-label cu-ms-label-on' : 'cu-ms-label'}>
            <strong>{l.name}</strong>
            <small>{num(l.points)}</small>
          </span>
        ))}
      </div>
      <p className="cu-ms-line">
        {p.next ? (
          <>
            You&apos;re <strong>{current.name}</strong> · {num(p.next.points - earned)} points to {p.next.name}
          </>
        ) : (
          <>
            You&apos;ve reached <strong>{current.name}</strong>, the top level.
          </>
        )}
      </p>
      <label className="cu-ms-sample">
        <span className="muted">Try a user with {num(earned)} points earned</span>
        <input type="range" min={0} max={top} step={Math.max(1, Math.round(top / 200))} value={earned} onChange={(e) => setSample(Number(e.target.value))} />
      </label>
    </div>
  );
}
