import { createServerFn } from '@tanstack/react-start';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

/** Always anonymous safe-column reads, even when the owner is browsing the home page. */
export const readFeaturedPublicStores = createServerFn({ method: 'GET' }).handler(async () => {
  const url = process.env['SUPABASE_URL'], key = process.env['SUPABASE_PUBLISHABLE_KEY'];
  if (!url || !key) throw new Error('Stores are unavailable.');
  const db = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (input, init) => {
    const headers = new Headers(init?.headers);
    if (key.startsWith('sb_') && headers.get('Authorization') === `Bearer ${key}`) headers.delete('Authorization');
    headers.set('apikey', key);
    return fetch(input, { ...init, headers });
  } } });
  const result = await db.from('bazaar_stores').select('id,name,slug,logo_url').eq('status','active').order('created_at', { ascending: false }).limit(6);
  if (result.error) throw new Error('Stores are unavailable.');
  return result.data ?? [];
});
