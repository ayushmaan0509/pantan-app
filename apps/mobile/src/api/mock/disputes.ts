/**
 * Dispute messages in the mock (ADR-0023, supabase/CONTRACT-0023.md). Plain functions over the
 * `db` object, like gifts.ts: each mutating one is the mock's stand-in for one server transaction
 * (validate first, then write).
 *
 * One thread per redemption, shared by its redeemer, its receiver and Pantan. The two people write
 * only while it's DISPUTED (100 messages each); Pantan writes while it's disputed or resolved. The
 * resolution adds a DECISION message from Pantan.
 */
import { groupIN } from '@/utils/format';
import { ids } from '@/utils/ids';

import { ApiError } from '../types';
import type { DisputeMessage, DisputeThread } from '../types';
import type { DisputeMessageDoc, MockDb, RedemptionDoc } from './db';
import { deliver, disputeMessageNotices } from './notifications';
import { displayName } from './rules';

/** A message is 1–500 characters after trimming. */
export const DISPUTE_MESSAGE_MAX = 500;
/** Messages one person may write in one thread. */
export const DISPUTE_MESSAGES_PER_PERSON = 100;

export const disputeMessagesOf = (db: MockDb): DisputeMessageDoc[] => (db.disputeMessages ??= []);

const resolved = (r: RedemptionDoc) => r.state === 'RESOLVED_RECEIVER' || r.state === 'RESOLVED_REDEEMER';

/**
 * The server's text rules: a string; \r dropped; three or more line breaks in a row (blank lines
 * with spaces included) become two; trimmed; 1–500 characters.
 */
export function disputeBody(raw: unknown): string {
  if (typeof raw !== 'string') throw new ApiError('VALIDATION', 'Write a message.', { field: 'body' });
  const v = raw
    .replace(/\r/g, '')
    .replace(/\n([ \t]*\n){2,}/g, '\n\n')
    .replace(/^[ \t\n]+|[ \t\n]+$/g, '');
  if (!v) throw new ApiError('VALIDATION', 'Write a message.', { field: 'body' });
  if (v.length > DISPUTE_MESSAGE_MAX) {
    throw new ApiError('VALIDATION', 'Use at most 500 characters.', { field: 'body', max: DISPUTE_MESSAGE_MAX });
  }
  return v;
}

/** One line for an alert: spaces and line breaks collapsed, at most 120 characters. */
export function disputeSnippet(body: string): string {
  const s = body.replace(/\s+/g, ' ').trim();
  return s.length > 120 ? `${s.slice(0, 119).trimEnd()}…` : s;
}

function toMessage(db: MockDb, m: DisputeMessageDoc, viewer: string): DisputeMessage {
  const author = m.authorUid ? db.users[m.authorUid] : undefined;
  return {
    id: m.id,
    author: m.author,
    mine: !!m.authorUid && m.authorUid === viewer,
    name: m.author === 'ADMIN' ? 'Pantan' : author ? displayName(author) : '',
    body: m.body,
    createdAt: m.createdAt,
    ...(m.kind === 'DECISION' ? { decision: true as const } : {}),
  };
}

/** The thread as `viewer` sees it: the newest 300, oldest first. */
export function disputeThread(db: MockDb, r: RedemptionDoc, viewer: string): DisputeThread {
  const messages = disputeMessagesOf(db)
    .filter((m) => m.redemptionId === r.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .slice(-300)
    .map((m) => toMessage(db, m, viewer));
  return { redemptionId: r.id, state: r.state, canPost: r.state === 'DISPUTED', messages };
}

function add(db: MockDb, m: Omit<DisputeMessageDoc, 'id'>): DisputeMessageDoc {
  const doc: DisputeMessageDoc = { id: ids.doc('dm'), ...m };
  disputeMessagesOf(db).push(doc);
  return doc;
}

/** The redeemer or receiver writes. The other one gets an in-app alert. */
export function postPartyMessage(db: MockDb, r: RedemptionDoc, uid: string, raw: unknown, at: Date): DisputeThread {
  if (resolved(r)) {
    throw new ApiError('INVALID_STATE', 'This dispute is closed. Pantan has decided.', { state: r.state, reason: 'RESOLVED' });
  }
  if (r.state !== 'DISPUTED') throw new ApiError('INVALID_STATE', "There's no dispute on this redemption.", { state: r.state });
  const body = disputeBody(raw);
  const mine = disputeMessagesOf(db).filter((m) => m.redemptionId === r.id && m.authorUid === uid).length;
  if (mine >= DISPUTE_MESSAGES_PER_PERSON) {
    throw new ApiError('LIMIT_REACHED', "You've sent 100 messages on this dispute. Please call Pantan support.", {
      reason: 'DISPUTE_MESSAGES',
      limit: DISPUTE_MESSAGES_PER_PERSON,
    });
  }
  const author = uid === r.redeemerUid ? 'REDEEMER' : 'RECEIVER';
  add(db, { redemptionId: r.id, author, kind: 'MESSAGE', authorUid: uid, body, createdAt: at.toISOString() });
  deliver(db, disputeMessageNotices(db, r, author, disputeSnippet(body), at));
  return disputeThread(db, r, uid);
}

/** Pantan writes (the admin panel; the Demo Panel in the mock). Both people get an alert. */
export function postAdminMessage(db: MockDb, r: RedemptionDoc, raw: unknown, at: Date): DisputeMessageDoc {
  if (r.state !== 'DISPUTED' && !resolved(r)) {
    throw new ApiError('INVALID_STATE', "There's no dispute on this redemption.", { state: r.state });
  }
  const body = disputeBody(raw);
  const m = add(db, { redemptionId: r.id, author: 'ADMIN', kind: 'MESSAGE', body, createdAt: at.toISOString() });
  deliver(db, disputeMessageNotices(db, r, 'ADMIN', disputeSnippet(body), at));
  return m;
}

/**
 * Pantan's decision, written right after the resolution (admin_resolve_dispute): who got the
 * points, then the note. No alert of its own: resolving already notifies both people.
 */
export function addDecisionMessage(db: MockDb, r: RedemptionDoc, note: string | undefined, at: Date): DisputeMessageDoc {
  const receiver = db.users[r.receiverUid];
  const redeemer = db.users[r.redeemerUid];
  const who =
    r.state === 'RESOLVED_RECEIVER'
      ? `to ${receiver ? displayName(receiver) : 'the receiver'}`
      : `back to ${redeemer ? displayName(redeemer) : 'the redeemer'}`;
  const text = note?.trim();
  const body = `Decision: the ${groupIN(r.points)} points went ${who}.${text ? `\n${text}` : ''}`;
  return add(db, { redemptionId: r.id, author: 'ADMIN', kind: 'DECISION', body, createdAt: at.toISOString() });
}
