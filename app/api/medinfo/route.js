import { createClient } from '@supabase/supabase-js';
import { anonymize } from '../../../lib/anonymize.js';
export const maxDuration = 30;
const s = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : null);
const PROMPT = `Нижче назва ліків або текст з їхньої упаковки. Поверни ТІЛЬКИ JSON без пояснень: {"name": торгова назва, "substance": діюча речовина (МНН) українською або null, "dose": "дозування однієї одиниці, напр. 50 мкг" або null, "form": форма випуску або null}. Нічого не вигадуй: якщо не впевнений, став null.`;

export async function POST(req) {
  const token = (req.headers.get('authorization') || '').replace('Bearer ', '');
  const { text } = await req.json();
  if (!token) return Response.json({ error: 'Потрібен вхід' }, { status: 401 });
  if (typeof text !== 'string' || text.trim().length < 2) return Response.json({ error: 'Немає тексту' }, { status: 400 });
  if (!process.env.GEMINI_API_KEY) return Response.json({ error: 'Не задано GEMINI_API_KEY' }, { status: 500 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  const { data: { user } } = await sb.auth.getUser(token);
  if (!user) return Response.json({ error: 'Потрібен вхід' }, { status: 401 });
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite';
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: PROMPT + '\n\n' + anonymize(text, null).slice(0, 3000) }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return Response.json({ error: j.error?.message || 'Помилка Gemini API' }, { status: 502 });
  let out;
  try { out = JSON.parse((j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').replace(/```json|```/g, '').trim()); } catch { return Response.json({ error: 'Незрозуміла відповідь ШІ, спробуйте ще раз' }, { status: 502 }); }
  return Response.json({ name: s(out.name), substance: s(out.substance), dose: s(out.dose), form: s(out.form) });
}
