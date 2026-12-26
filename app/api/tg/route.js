import { createClient } from '@supabase/supabase-js';
import { sendTelegram } from '../../../lib/notify.js';
export const dynamic = 'force-dynamic';

export async function POST(req) {
  if (!process.env.TG_WEBHOOK_SECRET || req.headers.get('x-telegram-bot-api-secret-token') !== process.env.TG_WEBHOOK_SECRET) return new Response('forbidden', { status: 401 });
  const u = await req.json().catch(() => ({}));
  const msg = u.message;
  if (!msg?.text || msg.chat?.type !== 'private') return Response.json({ ok: true });
  const chat = String(msg.chat.id);
  const m = /^\/start\s+([A-Za-z0-9]+)/.exec(msg.text);
  let reply = 'Відкрийте застосунок «Сімейна медкартка» → Ліки → 🔔 Нагадування → Telegram, щоб підключити нагадування.';
  if (m) {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
    const { data } = await sb.rpc('tg_link', { p_secret: process.env.APP_SECRET, p_code: m[1], p_chat: chat });
    reply = data === 'ok' ? '✅ Підключено! Нагадування про ліки приходитимуть сюди. Тестове повідомлення можна надіслати із застосунку.' : '⚠️ Код недійсний або застарів. Створіть нове посилання в застосунку.';
  }
  try { await sendTelegram(chat, reply); } catch {}
  return Response.json({ ok: true });
}
