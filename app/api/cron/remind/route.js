import { createClient } from '@supabase/supabase-js';
import { buildMessages, send } from '../../../../lib/notify.js';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req) {
  const secret = req.headers.get('x-app-secret') || '';
  if (!process.env.APP_SECRET || secret !== process.env.APP_SECRET) return new Response('forbidden', { status: 401 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  const { data, error } = await sb.rpc('due_reminders', { p_secret: secret });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  let sent = 0, failed = 0;
  for (const m of buildMessages(data || [])) { try { await send(m); sent++; } catch { failed++; } }
  return Response.json({ sent, failed });
}
