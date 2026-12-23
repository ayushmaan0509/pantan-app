import { flagLabel } from '@/lib/flags';
import { supabase } from '@/lib/supabase';

import type { ApiErrorCode } from './types';

/** A business error from `public.api`, or a network failure ('NETWORK'). */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly meta: Record<string, unknown>;

  constructor(code: ApiErrorCode, message: string, meta: Record<string, unknown> = {}) {
    super(message);
    this.code = code;
    this.meta = meta;
  }

  /** Seconds to wait, for RATE_LIMITED. */
  get retryAfterSec(): number | undefined {
    const v = this.meta.retryAfterSec;
    return typeof v === 'number' ? v : undefined;
  }
}

type Envelope<T> = { data: T } | { error: { code: string; message: string; meta?: Record<string, unknown> } };

/**
 * Calls one operation through `public.api(op, args)`, the only thing the backend exposes
 * (ADR-0009 §12). Returns `data`, or throws ApiError.
 */
export async function call<T>(op: string, args: object = {}): Promise<T> {
  const { data, error } = await supabase.rpc('api', { op, args });
  if (error) {
    throw new ApiError('NETWORK', 'Could not reach the server. Check the connection and try again.', {
      detail: error.message,
    });
  }
  const env = data as Envelope<T> | null;
  if (!env) throw new ApiError('NETWORK', 'Empty response from the server.');
  if ('error' in env) {
    if (env.error.code === 'UNAUTHENTICATED') void supabase.auth.signOut();
    throw new ApiError(env.error.code, env.error.message, env.error.meta ?? {});
  }
  return env.data;
}

/** Text for an error, ready to show. */
export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    const m = e.meta;
    switch (e.code) {
      case 'RATE_LIMITED': {
        const s = e.retryAfterSec;
        return s ? `Too many requests. Try again in ${Math.ceil(s / 60)} min.` : 'Too many requests. Try again shortly.';
      }
      case 'FEATURE_OFF':
        return typeof m.flag === 'string'
          ? `This is paused: the "${flagLabel(m.flag)}" switch is off on the Feature switches page.`
          : 'This is paused: a switch on the Feature switches page is off.';
      case 'WRONG_CODE_KIND':
        return m.kind === 'BOX'
          ? 'That is a box code (on top of the box), which only dealers scan.'
          : 'That is a product code (inside the box), which only electricians scan.';
      case 'LIMIT_REACHED': {
        const limit = typeof m.limit === 'number' ? m.limit : undefined;
        if (m.reason === 'REQUESTS_PER_DAY') {
          return `This electrician has already sent ${limit ?? 'the most'} dealer requests today. They can try again tomorrow.`;
        }
        if (m.reason === 'DEALER_PENDING') {
          return `This dealer already has ${limit ?? 'the most'} electrician requests waiting. Approve or reject some first.`;
        }
        if (m.reason === 'DISTRIBUTOR_PENDING') {
          return `This distributor already has ${limit ?? 'the most'} dealer requests waiting. Approve or reject some first.`;
        }
        return e.message;
      }
    }
    return e.message;
  }
  return e instanceof Error ? e.message : 'Something went wrong.';
}
