import './Customise.css';

import { useState } from 'react';

import { useAction, useData } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { FlagRow } from '@/api/types';
import { FLAG_GROUPS, flagCopy } from '@/lib/flags';
import { dateTime, num } from '@/lib/format';
import { Button, Dialog, ErrorBanner, Loading, Notice, PageHeader, Toggle, useToast } from '@/ui';

/**
 * Feature switches (ADR-0012 §4, ADR-0013 §4, ADR-0014 §2): pause parts of the app without an app
 * update. The server refuses a switched-off operation with FEATURE_OFF; the app reads the switches
 * at start-up and every 5 minutes at most, and hides the matching buttons. Only new starts stop:
 * anything in progress always finishes. Every flip is audited.
 */

/** The switches that gate no operation: they change what sign-up does. */
const NO_PAUSED_MESSAGE = new Set<string>(['electrician_dealer_approval', 'dealer_distributor_approval']);

export function FeatureSwitchesPage() {
  const list = useData(['admin_list_flags'], adminApi.listFlags);
  const [changing, setChanging] = useState<FlagRow | null>(null);
  const toast = useToast();

  const flags = list.data ?? [];
  const grouped = new Set(FLAG_GROUPS.flatMap((g) => g.keys));
  const others = flags.filter((f) => !grouped.has(f.key));
  const groups = [
    ...FLAG_GROUPS.map((g) => ({ ...g, rows: g.keys.flatMap((k) => flags.filter((f) => f.key === k)) })),
    ...(others.length ? [{ title: 'Other', note: 'Switches added since this panel was built.', keys: [], rows: others }] : []),
  ].filter((g) => g.rows.length > 0);
  const off = flags.filter((f) => !f.enabled);

  return (
    <>
      <PageHeader
        eyebrow="App customisation"
        title="Feature switches"
        subtitle="Pause parts of the app without an app update. The server applies a change straight away; the app hides or shows the matching buttons within about 5 minutes. Every change is in the activity log."
        actions={
          <Button onClick={() => void list.refetch()} loading={list.isRefetching}>
            Refresh
          </Button>
        }
      />
      <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
      {list.isPending ? (
        <Loading />
      ) : list.data ? (
        <>
          <div className={off.length ? 'cu-summary cu-summary-amber' : 'cu-summary cu-summary-green'}>
            <strong>
              {off.length
                ? `${num(off.length)} of ${num(flags.length)} switches ${off.length === 1 ? 'is' : 'are'} off`
                : `All ${num(flags.length)} switches are on`}
            </strong>
            <span>
              {off.length
                ? `Off: ${off.map((f) => flagCopy(f.key, f).label).join(', ')}.`
                : 'Everything in the app is working as normal.'}
            </span>
          </div>
          {groups.map((g) => (
            <section key={g.title} className="card cu-flag-group">
              <div className="cu-group-head">
                <h2>{g.title}</h2>
                <span className="muted">{g.note}</span>
              </div>
              <ul className="cu-flags">
                {g.rows.map((f) => (
                  <FlagItem key={f.key} flag={f} onFlip={() => setChanging(f)} />
                ))}
              </ul>
            </section>
          ))}
        </>
      ) : null}

      {changing ? (
        <FlipDialog
          flag={changing}
          onClose={() => setChanging(null)}
          onDone={(row) => {
            setChanging(null);
            const copy = flagCopy(row.key, row);
            toast.success(`${copy.label} is now ${row.enabled ? 'on' : 'off'}`, row.enabled ? copy.on : copy.off);
          }}
        />
      ) : null}
    </>
  );
}

function FlagItem({ flag: f, onFlip }: { flag: FlagRow; onFlip: () => void }) {
  const copy = flagCopy(f.key, f);
  return (
    <li className={f.enabled ? 'cu-flag' : 'cu-flag cu-flag-off'}>
      <div className="cu-flag-main">
        <div className="cu-flag-title">
          {copy.label}
          <span className={f.enabled ? 'cu-state cu-state-on' : 'cu-state cu-state-off'}>{f.enabled ? 'On' : 'Off'}</span>
        </div>
        <p className="cu-flag-desc">{f.enabled ? copy.on : copy.off}</p>
        <p className="cu-flag-meta">
          {f.updatedBy
            ? `Last changed by ${f.updatedBy}, ${dateTime(f.updatedAt)}`
            : `Never changed: ${f.enabled ? 'on' : 'off'} from the start`}
        </p>
      </div>
      <Toggle checked={f.enabled} onChange={onFlip} label={`${copy.label}: ${f.enabled ? 'on, switch off' : 'off, switch on'}`} />
    </li>
  );
}

/** What switching on an approval switch means, and the app version it needs. */
const APPROVAL_ON: Record<string, { now: string; needs: string } | undefined> = {
  electrician_dealer_approval: {
    now: 'New electricians sign up pending from now on, and browse as guests until their dealer approves them.',
    needs:
      `Only switch this on once the app version with the "Your dealer" sign-up step is released. Older versions of the app can't name a dealer, so electricians using them can't sign up while this is on.`,
  },
  dealer_distributor_approval: {
    now: 'New dealers sign up pending from now on, and browse as guests until their distributor approves them in the app (or you do, on the Approval requests page). Dealers who are already active stay active.',
    needs:
      'This needs the app version with the "New dealers" list for distributors and the "waiting for your distributor" screen for dealers. A dealer signing up on an older app would start pending with nothing to explain why.',
  },
};

/** Confirms a flip, saying plainly what people using the app will see. */
function FlipDialog({ flag, onClose, onDone }: { flag: FlagRow; onClose: () => void; onDone: (row: FlagRow) => void }) {
  const copy = flagCopy(flag.key, flag);
  const turningOff = flag.enabled;
  const set = useAction(adminApi.setFlag, onDone);
  const approval = APPROVAL_ON[flag.key];

  return (
    <Dialog
      open
      title={turningOff ? `Switch off ${copy.label}?` : `Switch on ${copy.label}?`}
      onClose={() => {
        if (!set.isPending) onClose();
      }}
      footer={
        <>
          <Button onClick={onClose} disabled={set.isPending}>
            Cancel
          </Button>
          <Button
            variant={turningOff ? 'danger' : 'primary'}
            loading={set.isPending}
            onClick={() => set.mutate({ key: flag.key, enabled: !turningOff })}
          >
            {turningOff ? 'Switch off' : 'Switch on'}
          </Button>
        </>
      }
    >
      <div className={turningOff ? 'cu-consequence cu-consequence-off' : 'cu-consequence cu-consequence-on'}>
        <span className="cu-consequence-label">What people using the app will see</span>
        <p>{turningOff ? copy.off : copy.on}</p>
      </div>
      {turningOff ? (
        <>
          <p>
            The server applies this straight away. The app hides the matching buttons within about 5 minutes
            {NO_PAUSED_MESSAGE.has(flag.key) ? '.' : '; anyone who tries before then is told "This is paused for now. Please try again later."'}
          </p>
          <Notice tone="blue">{copy.inProgress}</Notice>
          <p className="muted">You can switch it back on at any time.</p>
        </>
      ) : approval ? (
        <>
          <p>{approval.now}</p>
          <Notice tone="amber">{approval.needs}</Notice>
        </>
      ) : (
        <p>The server allows it again straight away, and the app shows it again within about 5 minutes.</p>
      )}
      <ErrorBanner error={set.error} />
    </Dialog>
  );
}
