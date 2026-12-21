import { createClient } from '@supabase/supabase-js';
export const maxDuration = 60;

export async function POST(req) {
  const token = (req.headers.get('authorization') || '').replace('Bearer ', '');
  const { id } = await req.json();
  if (!token || !id) return Response.json({ error: 'Потрібен вхід' }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ error: 'Не задано ANTHROPIC_API_KEY' }, { status: 500 });
  // Клієнт діє від імені користувача: правила RLS самі перевіряють доступ до файлу
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: doc } = await sb.from('documents').select('id,path').eq('id', id).single();
  if (!doc) return Response.json({ error: 'Документ не знайдено' }, { status: 404 });
  const { data: blob, error } = await sb.storage.from('docs').download(doc.path);
  if (error) return Response.json({ error: error.message }, { status: 400 });
  const pdf = doc.path.toLowerCase().endsWith('.pdf');
  const media = pdf ? 'application/pdf' : (blob.type && blob.type.startsWith('image/') ? blob.type : 'image/jpeg');
  const data = Buffer.from(await blob.arrayBuffer()).toString('base64');
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: 2000,
      messages: [{ role: 'user', content: [
        { type: pdf ? 'document' : 'image', source: { type: 'base64', media_type: media, data } },
        { type: 'text', text: 'Це медичний документ. Точно перепиши весь видимий текст (назви показників, значення, одиниці, дати, назви препаратів і дозування) мовою оригіналу. Нічого не вигадуй і не інтерпретуй. Якщо слово нерозбірливе, познач [?]. В кінці з нового рядка напиши "Коротко:" і 1–2 речення про суть документа українською, без діагнозів і порад.' },
      ] }],
    }),
  });
  const j = await r.json();
  if (!r.ok) return Response.json({ error: j.error?.message || 'Помилка Claude API' }, { status: 502 });
  const text = (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
  await sb.from('documents').update({ ocr_text: text }).eq('id', id);
  return Response.json({ text });
}
