import { createClient } from '@supabase/supabase-js';
import { buildIcs } from '../../../../lib/ics.js';
export const dynamic = 'force-dynamic';

export async function GET(_req, { params }) {
  const tok = String(params.token || '').replace(/\.ics$/i, '');
  if (!/^[a-f0-9]{64}$/.test(tok)) return new Response('Not found', { status: 404 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  const { data, error } = await sb.rpc('calendar_feed', { tok });
  if (error) return new Response('Помилка', { status: 500 });
  return new Response(buildIcs(data || []), { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, max-age=600' } });
}
