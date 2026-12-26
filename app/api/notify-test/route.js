import { createClient } from '@supabase/supabase-js';
import { send } from '../../../lib/notify.js';
export const dynamic = 'force-dynamic';

export async function POST(req) {
  const token = (req.headers.get('authorization') || '').replace('Bearer ', '');
  const { id } = await req.json().catch(() => ({}));
  if (!token || !id) return Response.json({ error: 'Потрібен вхід' }, { status: 401 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: c } = await sb.from('notify_channels').select('kind,address').eq('id', id).single();
  if (!c) return Response.json({ error: 'Канал не знайдено' }, { status: 404 });
  try { await send({ ...c, title: '💊 Тест нагадування', text: 'Якщо ви бачите це повідомлення, нагадування працюють.' }); } catch (e) { return Response.json({ error: e.message || 'Не вдалося надіслати' }, { status: 502 }); }
  return Response.json({ ok: true });
}
