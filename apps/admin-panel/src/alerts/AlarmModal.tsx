import './alarm.css';

import { useEffect } from 'react';

import type { AlertItem, AlertType } from '@/api/types';
import { Button, Icon, type IconName } from '@/ui';

import type { Permission } from './AlertsProvider';

/**
 * The alarm's pop-up (ADR-0014 §6): new requests, claims first, each with an Open button. It stays
 * until the admin dismisses it or opens an item; the backdrop doesn't close it. Escape dismisses.
 */

const ICON: Record<AlertType, IconName> = {
  CLAIM: 'claim',
  APPLICATION: 'application',
  DEALER_REQUEST: 'dealer',
  ELECTRICIAN_REQUEST: 'electrician',
  DISPUTE: 'dispute',
};

/** How many items the pop-up lists; the rest are counted. */
const SHOWN = 8;

/** "12:21 pm" in India time. */
function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
}

function summary(items: AlertItem[]): string {
  const claims = items.filter((i) => i.type === 'CLAIM').length;
  const others = items.length - claims;
  const parts: string[] = [];
  if (claims) parts.push(`${claims} distributor ${claims === 1 ? 'claim is' : 'claims are'} waiting to be paid`);
  if (others) parts.push(`${others} ${others === 1 ? 'other request needs' : 'other requests need'} you`);
  return parts.length ? `${parts.join('; ')}.` : '';
}

export function AlarmModal({
  items,
  permission,
  onOpen,
  onOpenUser,
  onDismiss,
  onAskPermission,
}: {
  items: AlertItem[];
  permission: Permission;
  onOpen: (item: AlertItem) => void;
  onOpenUser: (item: AlertItem) => void;
  onDismiss: () => void;
  onAskPermission: () => void;
}) {
  const open = items.length > 0;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onDismiss();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onDismiss]);
  if (!open) return null;

  const heading = items.length === 1 ? items[0].title : `${items.length} new requests`;
  const urgent = items.some((i) => i.type === 'CLAIM');

  return (
    <div className="alarm-backdrop">
      <div className={urgent ? 'alarm alarm-urgent' : 'alarm'} role="alertdialog" aria-modal="true" aria-labelledby="alarm-title" aria-describedby="alarm-sub">
        <div className="alarm-head">
          <span className="alarm-bell" aria-hidden="true">
            <Icon name="bell" />
          </span>
          <div className="alarm-head-text">
            <p className="alarm-eyebrow">New in Pantan Rewards</p>
            <h2 id="alarm-title">{heading}</h2>
            <p id="alarm-sub" className="alarm-sub">
              {summary(items)}
            </p>
          </div>
        </div>

        <ul className="alarm-list">
          {items.slice(0, SHOWN).map((i, n) => (
            <li key={i.id} className={i.type === 'CLAIM' ? 'alarm-item alarm-item-claim' : 'alarm-item'}>
              <span className="alarm-tile" aria-hidden="true">
                <Icon name={ICON[i.type]} />
              </span>
              <div className="alarm-main">
                <div className="alarm-title">
                  {i.title}
                  <span className="alarm-id">{i.id}</span>
                </div>
                <button type="button" className="alarm-who" onClick={() => onOpenUser(i)} title="Open this person's page">
                  {i.who}
                </button>
                {i.detail ? <div className="alarm-detail">{i.detail}</div> : null}
              </div>
              <time className="alarm-time" dateTime={i.createdAt}>
                {clock(i.createdAt)}
              </time>
              {/* The first item is the most urgent: Enter opens it. */}
              <AutoFocusButton focus={n === 0} primary={n === 0} onClick={() => onOpen(i)} />
            </li>
          ))}
        </ul>
        {items.length > SHOWN ? (
          <p className="alarm-more">
            And {items.length - SHOWN} more. The red numbers in the sidebar count everything waiting.
          </p>
        ) : null}

        <div className="alarm-foot">
          {permission === 'default' ? (
            <Button small variant="ghost" onClick={onAskPermission}>
              <Icon name="bell" /> Also alert me when this tab is in the background
            </Button>
          ) : null}
          <span className="grow" />
          <Button onClick={onDismiss}>Dismiss</Button>
        </div>
      </div>
    </div>
  );
}

function AutoFocusButton({ focus, primary, onClick }: { focus: boolean; primary: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`btn btn-small ${primary ? 'btn-primary' : 'btn-secondary'}`} onClick={onClick} autoFocus={focus}>
      Open
      <Icon name="arrow" />
    </button>
  );
}
