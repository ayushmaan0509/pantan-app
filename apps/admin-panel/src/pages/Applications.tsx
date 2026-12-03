import { type ReactNode, useState } from 'react';

import { useAction, usePaged } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { ApplicationRow, ApplicationStatus } from '@/api/types';
import { date, dateTime, label } from '@/lib/format';
import {
  Badge,
  Button,
  Card,
  type Column,
  Details,
  Dialog,
  ErrorBanner,
  Field,
  LoadMore,
  Loading,
  Notice,
  PageHeader,
  Table,
  Tabs,
  type Tone,
} from '@/ui';

const TABS: { value: ApplicationStatus; label: string }[] = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
];

const EMPTY: Record<ApplicationStatus, string> = {
  PENDING: 'No applications waiting. New ones appear here when a distributor signs up in the app.',
  APPROVED: 'No approved applications yet.',
  REJECTED: 'No rejected applications.',
};

const TONE: Record<ApplicationStatus, Tone> = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'red' };

/** admin_reject_distributor accepts up to 300 characters. */
const REASON_MAX = 300;

const COLUMNS: Column<ApplicationRow>[] = [
  { header: 'Application', cell: (r) => <span className="mono">{r.applicationId}</span> },
  {
    header: 'Name and business',
    cell: (r) => (
      <>
        <div>{r.applicant.name}</div>
        {r.applicant.businessName ? <div className="muted">{r.applicant.businessName}</div> : null}
      </>
    ),
  },
  { header: 'City / state', cell: (r) => `${r.applicant.city}, ${r.applicant.state}` },
  { header: 'GSTIN', cell: (r) => (r.applicant.gstin ? <span className="mono">{r.applicant.gstin}</span> : '—') },
  { header: 'Submitted', cell: (r) => dateTime(r.submittedAt) },
];

/** Extra columns for the tabs where a decision has been made. */
const DECISION_COLUMNS: Record<ApplicationStatus, Column<ApplicationRow>[]> = {
  PENDING: [],
  APPROVED: [
    { header: 'Distributor ID', cell: (r) => <span className="mono">{r.distributorId ?? '—'}</span> },
    {
      header: 'Reviewed',
      cell: (r) => (
        <>
          <div>{date(r.reviewedAt)}</div>
          {r.reviewedBy ? <div className="muted">by {r.reviewedBy}</div> : null}
        </>
      ),
    },
  ],
  REJECTED: [{ header: 'Reason', cell: (r) => r.rejectReason ?? 'No reason given' }],
};

/** "Ravi Gupta (Gupta Electricals)", or just the name. */
function applicantName(r: ApplicationRow): string {
  const a = r.applicant;
  return a.businessName ? `${a.name} (${a.businessName})` : a.name;
}

export function ApplicationsPage() {
  const [status, setStatus] = useState<ApplicationStatus>('PENDING');
  const [selected, setSelected] = useState<ApplicationRow | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const list = usePaged(['admin_list_applications', { status }], (cursor) => adminApi.listApplications({ status, cursor }));

  return (
    <>
      <PageHeader
        title="Distributor applications"
        subtitle="A distributor can't use the app until you approve them. Pending applications are listed oldest first; click one to see the details."
        actions={
          <Button onClick={() => void list.refetch()} loading={list.isRefetching}>
            Refresh
          </Button>
        }
      />
      {done ? (
        <Notice tone="green">
          <span>{done}</span>
          <Button small variant="ghost" onClick={() => setDone(null)}>
            Dismiss
          </Button>
        </Notice>
      ) : null}
      <Card>
        <Tabs value={status} onChange={setStatus} tabs={TABS} />
        <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
        {list.data ? (
          <>
            <Table
              rows={list.items}
              columns={[...COLUMNS, ...DECISION_COLUMNS[status]]}
              rowKey={(r) => r.applicationId}
              onRowClick={setSelected}
              empty={EMPTY[status]}
            />
            <LoadMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} />
          </>
        ) : list.isPending ? (
          <Loading />
        ) : null}
      </Card>
      {selected ? (
        <ApplicationDialog
          app={selected}
          onClose={() => setSelected(null)}
          onDone={(message) => {
            setSelected(null);
            setDone(message);
          }}
        />
      ) : null}
    </>
  );
}

type Step = 'view' | 'approve' | 'reject';

type Decision = { kind: 'approve'; applicationId: string } | { kind: 'reject'; applicationId: string; reason?: string };

function decide(d: Decision): Promise<unknown> {
  return d.kind === 'approve'
    ? adminApi.approveDistributor({ applicationId: d.applicationId })
    : adminApi.rejectDistributor({ applicationId: d.applicationId, reason: d.reason });
}

/** The applicant's details; for a pending application, approve or reject behind a confirmation step. */
function ApplicationDialog({ app, onClose, onDone }: { app: ApplicationRow; onClose: () => void; onDone: (message: string) => void }) {
  const [step, setStep] = useState<Step>('view');
  const [reason, setReason] = useState('');
  const action = useAction(decide);
  const busy = action.isPending;
  const a = app.applicant;
  const who = applicantName(app);

  const go = (next: Step) => {
    action.reset();
    setStep(next);
  };
  const approve = () =>
    action.mutate(
      { kind: 'approve', applicationId: app.applicationId },
      { onSuccess: () => onDone(`Approved ${who}. They can now log in; their Distributor ID is in the Approved tab.`) },
    );
  const reject = () =>
    action.mutate(
      { kind: 'reject', applicationId: app.applicationId, reason: reason.trim() || undefined },
      { onSuccess: () => onDone(`Rejected the application from ${who}.`) },
    );

  const back = (
    <Button onClick={() => go('view')} disabled={busy}>
      Back
    </Button>
  );

  let title: string;
  let body: ReactNode;
  let footer: ReactNode;

  if (step === 'approve') {
    title = 'Approve this distributor?';
    body = (
      <>
        <p>
          You're approving <strong>{who}</strong> from {a.city}, {a.state} (application <span className="mono">{app.applicationId}</span>).
        </p>
        <p>
          This creates a Distributor ID and activates their account; they can then log in. They get a "You're approved"
          notification, and dealers can sign up under their Distributor ID. This can't be undone.
        </p>
      </>
    );
    footer = (
      <>
        {back}
        <Button variant="primary" onClick={approve} loading={busy}>
          Approve distributor
        </Button>
      </>
    );
  } else if (step === 'reject') {
    title = 'Reject this application?';
    body = (
      <>
        <p>
          You're rejecting the application from <strong>{who}</strong> (<span className="mono">{app.applicationId}</span>).
        </p>
        <p>They won't be able to log in as a distributor; the app tells them their application was not approved. This can't be undone.</p>
        <Field
          label="Reason (optional)"
          value={reason}
          onChange={setReason}
          maxLength={REASON_MAX}
          multiline
          hint={`Kept with the application. ${reason.length}/${REASON_MAX} characters.`}
        />
      </>
    );
    footer = (
      <>
        {back}
        <Button variant="danger" onClick={reject} loading={busy}>
          Reject application
        </Button>
      </>
    );
  } else {
    title = `Application ${app.applicationId}`;
    const rows: [string, ReactNode][] = [
      ['Status', <Badge tone={TONE[app.status]}>{label(app.status)}</Badge>],
      ['Name', a.name],
      ['Business', a.businessName],
      ['Username', a.username],
      ['Mobile', a.mobile],
      ['Email', a.email],
      ['Address', a.address],
      ['City', a.city],
      ['State', a.state],
      ['Pincode', a.pincode],
      ['GSTIN', a.gstin],
      ['Service areas', a.serviceAreas?.length ? a.serviceAreas.join(', ') : undefined],
      ['Submitted', dateTime(app.submittedAt)],
    ];
    if (app.reviewedAt) rows.push(['Reviewed', `${dateTime(app.reviewedAt)}${app.reviewedBy ? ` by ${app.reviewedBy}` : ''}`]);
    if (app.distributorId) rows.push(['Distributor ID', <span className="mono">{app.distributorId}</span>]);
    if (app.status === 'REJECTED') rows.push(['Reason for rejecting', app.rejectReason ?? 'No reason given']);
    body = <Details rows={rows} />;
    footer =
      app.status === 'PENDING' ? (
        <>
          <Button onClick={onClose}>Close</Button>
          <Button variant="danger" onClick={() => go('reject')}>
            Reject
          </Button>
          <Button variant="primary" onClick={() => go('approve')}>
            Approve
          </Button>
        </>
      ) : (
        <Button onClick={onClose}>Close</Button>
      );
  }

  return (
    <Dialog
      open
      title={title}
      wide={step === 'view'}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={footer}
    >
      {body}
      <ErrorBanner error={action.error} />
    </Dialog>
  );
}
