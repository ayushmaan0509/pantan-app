import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { usePaged } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { Role, UserRow, UserStatus } from '@/api/types';
import { date, label, num } from '@/lib/format';
import { userStatus } from '@/lib/status';
import { Badge, Button, Card, type Column, ErrorBanner, Field, LoadMore, Loading, PageHeader, Select, Table } from '@/ui';

/**
 * Users (ADR-0011, ADR-0014 §6): every electrician, dealer and distributor, newest first, filtered
 * by role, status and a search. A row opens the person's page, where they can be paused or closed.
 *
 * The filters live in the URL (?role=…&status=…&q=…), so Back from a user's page returns to the
 * same list.
 */

const ROLE_OPTIONS: { value: Role | ''; label: string }[] = [
  { value: '', label: 'All roles' },
  { value: 'ELECTRICIAN', label: 'Electrician' },
  { value: 'DEALER', label: 'Dealer' },
  { value: 'DISTRIBUTOR', label: 'Distributor' },
];

const STATUS_OPTIONS: { value: UserStatus | ''; label: string }[] = [
  { value: '', label: 'All statuses' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'PENDING_APPROVAL', label: 'Awaiting approval' },
  { value: 'BLOCKED', label: 'Paused' },
  { value: 'TERMINATED', label: 'Closed' },
];

const SEARCH_MAX = 60;
const SEARCH_DELAY_MS = 400;

function StatusBadge({ u }: { u: UserRow }) {
  const s = userStatus(u.role, u.status);
  return <Badge tone={s.tone}>{s.text}</Badge>;
}

function dealers(n: number): string {
  return `${num(n)} ${n === 1 ? 'dealer' : 'dealers'}`;
}

/** The Dealers column shows only when listing distributors; otherwise the count sits under the role. */
function columns(distributorsOnly: boolean): Column<UserRow>[] {
  return [
    { header: 'ID', cell: (u) => <span className="mono nowrap">{u.publicId}</span> },
    {
      header: 'Name',
      cell: (u) => (
        <>
          {u.name}
          {u.businessName ? <div className="muted">{u.businessName}</div> : null}
        </>
      ),
    },
    {
      header: 'Role',
      cell: (u) => (
        <>
          {label(u.role)}
          {!distributorsOnly && u.dealerCount !== undefined ? <div className="muted nowrap">{dealers(u.dealerCount)}</div> : null}
        </>
      ),
    },
    ...(distributorsOnly ? [{ header: 'Dealers', align: 'right' as const, cell: (u: UserRow) => num(u.dealerCount ?? 0) }] : []),
    { header: 'Status', cell: (u) => <StatusBadge u={u} /> },
    { header: 'Mobile', cell: (u) => <span className="mono">{u.mobile}</span> },
    { header: 'City', cell: (u) => u.city },
    { header: 'Points available', align: 'right', cell: (u) => num(u.wallet.available) },
    { header: 'Joined', cell: (u) => <span className="nowrap">{date(u.createdAt)}</span> },
  ];
}

/** The option whose value is `v`, else the first ("All"), so a hand-edited URL can't break the page. */
function pick<T extends string>(v: string | null, options: { value: T }[]): T {
  return options.find((o) => o.value === v)?.value ?? options[0].value;
}

export function UsersPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const role = pick(params.get('role'), ROLE_OPTIONS);
  const status = pick(params.get('status'), STATUS_OPTIONS);
  const search = (params.get('q') ?? '').slice(0, SEARCH_MAX);

  const setFilter = useCallback(
    (key: 'role' | 'status' | 'q', value: string) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value) next.set(key, value);
          else next.delete(key);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  // The search box applies on Enter, or once typing pauses: never on every keystroke, because
  // every request counts against the admin's usage limits.
  const [typed, setTyped] = useState(search);
  useEffect(() => {
    const q = typed.trim();
    if (q === search) return;
    const timer = setTimeout(() => setFilter('q', q), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [typed, search, setFilter]);

  // When the URL changes from outside (Back, or the sidebar's Users link), show what's applied.
  const [shown, setShown] = useState(search);
  if (shown !== search) {
    setShown(search);
    if (typed.trim() !== search) setTyped(search);
  }

  const list = usePaged(['admin_list_users', { role, status, search }], (cursor) =>
    adminApi.listUsers({ role: role || undefined, status: status || undefined, search: search || undefined, cursor }),
  );
  const filtered = role !== '' || status !== '' || search !== '';

  return (
    <>
      <PageHeader
        title="Users"
        subtitle="Electricians, dealers and distributors on the app, newest first. Click a person to see their points, or to pause or close their account."
      />
      <Card>
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            setFilter('q', typed.trim());
          }}
        >
          <Select label="Role" value={role} onChange={(v) => setFilter('role', v)} options={ROLE_OPTIONS} />
          <Select label="Status" value={status} onChange={(v) => setFilter('status', v)} options={STATUS_OPTIONS} />
          <div className="grow" style={{ maxWidth: 380 }}>
            <Field
              label="Search"
              type="search"
              value={typed}
              onChange={setTyped}
              maxLength={SEARCH_MAX}
              placeholder="Name, shop, username, ID, mobile or email"
            />
          </div>
          {filtered ? (
            <Button
              variant="ghost"
              onClick={() => {
                setTyped('');
                setParams(new URLSearchParams(), { replace: true });
              }}
            >
              Clear filters
            </Button>
          ) : null}
        </form>

        <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
        {list.isPending ? (
          <Loading />
        ) : list.isError && list.items.length === 0 ? null : (
          <>
            <Table
              rows={list.items}
              columns={columns(role === 'DISTRIBUTOR')}
              rowKey={(u) => u.uid}
              onRowClick={(u) => navigate(`/users/${u.uid}`)}
              empty={filtered ? 'No users match these filters.' : 'No users yet.'}
            />
            <LoadMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} />
          </>
        )}
      </Card>
    </>
  );
}
