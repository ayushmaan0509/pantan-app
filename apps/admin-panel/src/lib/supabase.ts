import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

if (!url || !key) {
  throw new Error('Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in apps/admin-panel/.env');
}

/** The one Supabase client. The session is kept in this browser's localStorage. */
export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

/** Invoices live in a private bucket; admins read them through short-lived signed links. */
export async function invoiceUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from('invoices').createSignedUrl(path, 300);
  if (error || !data) throw new Error(error?.message ?? 'Could not open the invoice.');
  return data.signedUrl;
}
