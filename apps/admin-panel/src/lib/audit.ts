import type { IconName } from '@/ui';

import { flagLabel } from './flags';
import { label } from './format';

/**
 * Plain words for the admin operations in the activity log (app.admin_audit), shared by the
 * Activity log page and the Dashboard's "Recent admin activity". Anything not listed falls back to
 * label(op).
 */

export type AuditGroup = 'approvals' | 'claims' | 'disputes' | 'users' | 'qr' | 'catalogue' | 'content' | 'switches' | 'other';

export const AUDIT_GROUPS: { value: AuditGroup | ''; label: string }[] = [
  { value: '', label: 'All actions' },
  { value: 'approvals', label: 'Applications and approvals' },
  { value: 'claims', label: 'Claims' },
  { value: 'disputes', label: 'Disputes' },
  { value: 'users', label: 'Pausing and closing users' },
  { value: 'qr', label: 'QR batches and print sheets' },
  { value: 'catalogue', label: 'Catalogue and points' },
  { value: 'content', label: 'Banners, PDFs, gifts and app text' },
  { value: 'switches', label: 'Feature switches' },
];

type Entry = {
  /** The Activity log's wording, e.g. "Marked claim paid". */
  text: string;
  /** The dashboard feed's wording, e.g. "Paid a claim". */
  feed: string;
  icon: IconName;
  group: AuditGroup;
};

const OPS: { [op: string]: Entry | undefined } = {
  admin_approve_distributor: { text: 'Approved distributor', feed: 'Approved a distributor', icon: 'application', group: 'approvals' },
  admin_reject_distributor: { text: 'Rejected distributor application', feed: 'Rejected a distributor application', icon: 'application', group: 'approvals' },
  admin_approve_electrician: { text: 'Approved electrician for dealer', feed: 'Approved an electrician for a dealer', icon: 'electrician', group: 'approvals' },
  admin_reject_electrician: { text: 'Rejected electrician for dealer', feed: 'Rejected an electrician for a dealer', icon: 'electrician', group: 'approvals' },
  admin_approve_dealer: { text: 'Approved new dealer', feed: 'Approved a new dealer', icon: 'dealer', group: 'approvals' },
  admin_reject_dealer: { text: 'Rejected new dealer', feed: "Rejected a new dealer's request", icon: 'dealer', group: 'approvals' },
  admin_review_claim: { text: 'Marked claim under review', feed: 'Started reviewing a claim', icon: 'claim', group: 'claims' },
  admin_approve_claim: { text: 'Approved claim', feed: 'Approved a claim', icon: 'claim', group: 'claims' },
  admin_pay_claim: { text: 'Marked claim paid', feed: 'Paid a claim', icon: 'claim', group: 'claims' },
  admin_reject_claim: { text: 'Rejected claim', feed: 'Rejected a claim', icon: 'claim', group: 'claims' },
  admin_resolve_dispute: { text: 'Resolved dispute', feed: 'Resolved a dispute', icon: 'dispute', group: 'disputes' },
  admin_post_dispute_message: { text: 'Sent dispute message', feed: 'Messaged both people on a dispute', icon: 'dispute', group: 'disputes' },
  admin_set_user_status: { text: 'Changed account status', feed: 'Changed an account status', icon: 'users', group: 'users' },
  admin_set_group_points: { text: 'Set group points', feed: 'Set group points', icon: 'points', group: 'catalogue' },
  admin_update_product: { text: 'Updated product', feed: 'Updated a product', icon: 'points', group: 'catalogue' },
  admin_create_product: { text: 'Created product', feed: 'Created a product', icon: 'points', group: 'catalogue' },
  admin_create_group: { text: 'Created product group', feed: 'Created a product group', icon: 'points', group: 'catalogue' },
  admin_update_group: { text: 'Updated product group', feed: 'Updated a product group', icon: 'points', group: 'catalogue' },
  admin_reorder_groups: { text: 'Reordered product groups', feed: 'Reordered product groups', icon: 'points', group: 'catalogue' },
  admin_delete_group: { text: 'Deleted product group', feed: 'Deleted a product group', icon: 'points', group: 'catalogue' },
  admin_generate_qr_batch: { text: 'Generated QR batch', feed: 'Generated QR codes', icon: 'qr', group: 'qr' },
  admin_get_qr_batch: { text: 'Opened QR print sheet', feed: 'Opened a QR print sheet', icon: 'qr', group: 'qr' },
  admin_void_qr_batch: { text: 'Switched off QR batch', feed: 'Switched off a QR batch', icon: 'qr', group: 'qr' },
  admin_set_qr_batch_active: { text: 'Switched QR batch on or off', feed: 'Switched a QR batch on or off', icon: 'qr', group: 'qr' },
  admin_set_qr_prefix: { text: 'Changed QR code prefix', feed: 'Changed the QR code prefix', icon: 'qr', group: 'qr' },
  admin_set_flag: { text: 'Changed feature switch', feed: 'Changed a feature switch', icon: 'activity', group: 'switches' },
  admin_save_banner: { text: 'Saved banner', feed: 'Saved a Home banner', icon: 'image', group: 'content' },
  admin_delete_banner: { text: 'Deleted banner', feed: 'Deleted a Home banner', icon: 'image', group: 'content' },
  admin_reorder_banners: { text: 'Reordered banners', feed: 'Reordered the Home banners', icon: 'image', group: 'content' },
  admin_set_group_pdf: { text: 'Uploaded catalogue PDF', feed: 'Uploaded a catalogue PDF', icon: 'file', group: 'content' },
  admin_clear_group_pdf: { text: 'Removed catalogue PDF', feed: 'Removed a catalogue PDF', icon: 'file', group: 'content' },
  admin_save_brochure: { text: 'Saved brochure', feed: 'Saved a brochure', icon: 'file', group: 'content' },
  admin_delete_brochure: { text: 'Deleted brochure', feed: 'Deleted a brochure', icon: 'file', group: 'content' },
  // ADR-0015 §2's levels, for the log of actions before ADR-0022 removed them.
  admin_get_milestones: { text: 'Opened milestones', feed: 'Opened the milestone levels', icon: 'electrician', group: 'content' },
  admin_set_milestones: { text: 'Saved milestones', feed: 'Saved milestone levels', icon: 'electrician', group: 'content' },
  admin_save_gift: { text: 'Saved gift', feed: 'Saved a milestone gift', icon: 'gift', group: 'content' },
  admin_reorder_gifts: { text: 'Reordered gifts', feed: 'Reordered the milestone gifts', icon: 'gift', group: 'content' },
  admin_delete_gift: { text: 'Deleted gift', feed: 'Deleted a milestone gift', icon: 'gift', group: 'content' },
  admin_deliver_gift_request: { text: 'Marked gift delivered', feed: 'Delivered a gift', icon: 'gift', group: 'content' },
  admin_reject_gift_request: { text: 'Rejected gift request', feed: 'Rejected a gift request', icon: 'gift', group: 'content' },
  admin_set_content: { text: 'Saved app text', feed: 'Saved app text', icon: 'list', group: 'content' },
  admin_set_support: { text: 'Saved Help & Support details', feed: 'Saved the Help & Support details', icon: 'list', group: 'content' },
  admin_save_faqs: { text: 'Saved FAQs', feed: 'Saved the FAQs', icon: 'list', group: 'content' },
};

const STATUS_ACTION: { [action: string]: [text: string, feed: string] | undefined } = {
  PAUSE: ['Paused user', 'Paused a user'],
  RESUME: ['Resumed user', 'Resumed a user'],
  TERMINATE: ['Closed (terminated) user', 'Closed a user account'],
};

/** What an audited call did, in words, with its icon and filter group. */
export function describeAudit(op: string, args: Record<string, unknown>): Entry {
  const e = OPS[op];
  if (!e) return { text: label(op), feed: label(op), icon: 'activity', group: 'other' };
  if (op === 'admin_set_user_status') {
    const s = STATUS_ACTION[String(args.action ?? '').toUpperCase()];
    if (s) return { ...e, text: s[0], feed: s[1] };
  }
  if (op === 'admin_set_content') {
    const doc = legalDocLabel(args.key);
    if (doc) return { ...e, text: `Saved ${doc}`, feed: `Saved the ${doc}` };
  }
  if (op === 'admin_set_qr_batch_active' && typeof args.active === 'boolean') {
    return { ...e, text: args.active ? 'Switched on QR batch' : 'Switched off QR batch', feed: args.active ? 'Switched on a QR batch' : 'Switched off a QR batch' };
  }
  return e;
}

/** The record an action was about, e.g. a claim or batch ID, for the dashboard's one-line feed. */
const REF_KEYS = ['id', 'applicationId', 'requestId', 'batchId', 'productId', 'categoryId', 'groupId', 'key', 'confirm', 'role'];

/** "Terms & Conditions" or "Privacy Policy" for admin_set_content's key (ADR-0019), else undefined. */
export function legalDocLabel(key: unknown): string | undefined {
  const k = typeof key === 'string' ? key.toLowerCase() : '';
  return k === 'terms' ? 'Terms & Conditions' : k === 'privacy' ? 'Privacy Policy' : undefined;
}

export function auditReference(args: Record<string, unknown>): string | undefined {
  for (const key of REF_KEYS) {
    const v = args[key];
    if (key === 'key' && legalDocLabel(v)) return legalDocLabel(v);
    if (key === 'key' && typeof v === 'string') return `${flagLabel(v)}: ${args.enabled === false ? 'off' : 'on'}`;
    if (key === 'groupId' && v === 'all') return 'All products';
    if (typeof v === 'string' || typeof v === 'number') return String(v);
  }
  return undefined;
}
