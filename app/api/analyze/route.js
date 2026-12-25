import { createClient } from '@supabase/supabase-js';
import { anonymize } from '../../../lib/anonymize.js';
export const maxDuration = 60;

const CATS = ['Аналізи', 'Висновки', 'Рецепти', 'Виписки', 'Рентген', 'УЗД/КТ/МРТ', 'Інше'];
const ORGANS = ['Серце і судини', 'Легені', 'Шлунок і кишечник', 'Печінка і підшлункова', 'Нирки і сечовивідні шляхи', 'Щитоподібна та ендокринна', 'Кістки, суглоби, хребет', 'Нервова система', 'Очі', 'ЛОР', 'Шкіра', 'Гінекологія / урологія', 'Кров', 'Зуби', 'Загальне'];
const s = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : null);
const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const MEALS = ['до їжі', 'під час їжі', 'після їжі'];
const PROMPT = `Нижче анонімізований текст медичного документа, отриманий розпізнаванням фото (можливі помилки). Поверни ТІЛЬКИ JSON без пояснень такої форми:
{"category": одне з [${CATS.join(' | ')}], "organ": одне з [${ORGANS.join(' | ')}] або null, "title": коротка назва або null, "doc_date": "YYYY-MM-DD" або null, "doctor": "Прізвище І.Б." або null, "clinic": назва закладу або null, "results": [{"name": стандартна українська назва показника, "key": латинський код малими літерами, "value": число або null, "value_text": рядок або null, "unit": рядок або null, "ref_low": число або null, "ref_high": число або null}], "medications": [{"name": торгова назва, "substance": діюча речовина (МНН) українською або null, "dose": "дозування одиниці, напр. 50 мкг" або null, "per_day": число прийомів на добу або null, "meal": "до їжі" | "під час їжі" | "після їжі" | null, "days": кількість днів або null, "note": коротка примітка або null}]}
Правила: "medications" заповнюй лише ліками, призначеними лікарем у цьому документі (рецепт, висновок, виписка), інакше []. "results" заповнюй лише для лабораторних аналізів, інакше []. Значення, одиниці й референси копіюй точно, десяткову кому заміни на крапку. Нічого не вигадуй; якщо не впевнений, category = "Інше", а решту став null. Мітки у квадратних дужках ([ПАЦІЄНТ], [ПІБ], [ДАТА_НАР] тощо) означають вилучені особисті дані, ігноруй їх.`;

export async function POST(req) {
  const token = (req.headers.get('authorization') || '').replace('Bearer ', '');
  const { id, text } = await req.json();
  if (!token || !id) return Response.json({ error: 'Потрібен вхід' }, { status: 401 });
  if (typeof text !== 'string' || text.length < 20) return Response.json({ error: 'Немає тексту для аналізу' }, { status: 400 });
  if (!process.env.GEMINI_API_KEY) return Response.json({ error: 'Не задано GEMINI_API_KEY' }, { status: 500 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: doc } = await sb.from('documents').select('id,category,title,doc_date,doctor,clinic,organ,family_id,person_id').eq('id', id).single();
  if (!doc) return Response.json({ error: 'Документ не знайдено' }, { status: 404 });
  // Друга лінія захисту: повторна анонімізація на сервері перед відправкою в Google
  const { data: person } = await sb.from('people').select('name,birth_date').eq('id', doc.person_id).single();
  const clean = anonymize(text, person).slice(0, 20000);
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite';
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: PROMPT + '\n\n' + clean }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return Response.json({ error: j.error?.message || 'Помилка Gemini API' }, { status: 502 });
  const raw = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  let out;
  try { out = JSON.parse(raw.replace(/```json|```/g, '').trim()); } catch { return Response.json({ error: 'Gemini повернув незрозумілу відповідь, спробуйте ще раз' }, { status: 502 }); }

  const today = new Date().toISOString().slice(0, 10);
  const upd = { ocr_text: clean };
  if (!doc.category || doc.category === 'Авто') upd.category = CATS.includes(out.category) ? out.category : 'Інше';
  if (!s(doc.title) && s(out.title)) upd.title = s(out.title);
  if (!doc.doc_date && /^\d{4}-\d{2}-\d{2}$/.test(out.doc_date || '') && out.doc_date <= today) upd.doc_date = out.doc_date;
  if (!s(doc.doctor) && s(out.doctor)) upd.doctor = s(out.doctor);
  if (!s(doc.clinic) && s(out.clinic)) upd.clinic = s(out.clinic);
  if (!doc.organ && ORGANS.includes(out.organ)) upd.organ = out.organ;
  await sb.from('documents').update(upd).eq('id', id);

  const cat = upd.category || doc.category;
  let count = 0;
  if (cat === 'Аналізи' && Array.isArray(out.results)) {
    const date = upd.doc_date || doc.doc_date || null;
    const rows = out.results.filter((x) => s(x?.name)).map((x) => ({
      family_id: doc.family_id, person_id: doc.person_id, document_id: doc.id, test_date: date,
      name: s(x.name), key: s(x.key)?.toLowerCase() || null, value: n(x.value), value_text: s(x.value_text),
      unit: s(x.unit), ref_low: n(x.ref_low), ref_high: n(x.ref_high), ref_text: null,
    }));
    await sb.from('lab_results').delete().eq('document_id', id);
    if (rows.length) { const ins = await sb.from('lab_results').insert(rows); if (!ins.error) count = rows.length; }
  }
  let meds = 0;
  if (['Рецепти', 'Висновки', 'Виписки'].includes(cat) && Array.isArray(out.medications)) {
    const rows = out.medications.filter((x) => s(x?.name)).slice(0, 30).map((x) => ({
      family_id: doc.family_id, person_id: doc.person_id, document_id: doc.id, kind: 'rx',
      name: s(x.name), substance: s(x.substance), dose: s(x.dose),
      per_day: Number.isInteger(x.per_day) && x.per_day > 0 && x.per_day <= 12 ? x.per_day : null,
      meal: MEALS.includes(x.meal) ? x.meal : null,
      days: Number.isInteger(x.days) && x.days > 0 && x.days <= 3650 ? x.days : null,
      start_date: upd.doc_date || doc.doc_date || null, doctor: upd.doctor || doc.doctor || null, note: s(x.note),
    }));
    await sb.from('meds').delete().eq('document_id', id).eq('kind', 'rx');
    if (rows.length) { const ins = await sb.from('meds').insert(rows); if (!ins.error) meds = rows.length; }
  }
  return Response.json({ category: cat, count, meds });
}
