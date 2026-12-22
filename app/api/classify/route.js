import { createClient } from '@supabase/supabase-js';
export const maxDuration = 60;

const CATS = ['Аналізи', 'Висновки', 'Рецепти', 'Виписки', 'Рентген', 'УЗД/КТ/МРТ', 'Інше'];
const ORGANS = ['Серце і судини', 'Легені', 'Шлунок і кишечник', 'Печінка і підшлункова', 'Нирки і сечовивідні шляхи', 'Щитоподібна та ендокринна', 'Кістки, суглоби, хребет', 'Нервова система', 'Очі', 'ЛОР', 'Шкіра', 'Гінекологія / урологія', 'Кров', 'Зуби', 'Загальне'];
const TOOL = { name: 'classify', description: 'Класифікувати медичний документ', input_schema: { type: 'object', required: ['category'], properties: {
  category: { type: 'string', enum: CATS },
  organ: { type: ['string', 'null'], enum: [...ORGANS, null] },
  title: { type: ['string', 'null'], description: 'Коротка назва документа, напр. «Загальний аналіз крові»' },
  doc_date: { type: ['string', 'null'], description: 'Дата документа YYYY-MM-DD' },
  doctor: { type: ['string', 'null'], description: 'Прізвище та ініціали лікаря, який підписав або провів огляд' },
  clinic: { type: ['string', 'null'], description: 'Назва закладу' },
} } };
const s = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : null);

export async function POST(req) {
  const token = (req.headers.get('authorization') || '').replace('Bearer ', '');
  const { id } = await req.json();
  if (!token || !id) return Response.json({ error: 'Потрібен вхід' }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ error: 'Не задано ANTHROPIC_API_KEY' }, { status: 500 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: doc } = await sb.from('documents').select('id,path,category,title,doc_date,doctor,clinic,organ').eq('id', id).single();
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
      model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: 800,
      tools: [TOOL], tool_choice: { type: 'tool', name: 'classify' },
      messages: [{ role: 'user', content: [
        { type: pdf ? 'document' : 'image', source: { type: 'base64', media_type: media, data } },
        { type: 'text', text: 'Визнач тип медичного документа. Аналізи: лабораторні результати. Висновки: висновок або огляд лікаря, консультація. Рецепти: рецепт чи призначення ліків. Виписки: виписний епікриз, стаціонар. Рентген: рентгенограма, флюорографія, її опис або сам знімок. УЗД/КТ/МРТ: протокол або знімок цих досліджень. Інше: все решта (направлення, чеки, фото ліків). Також вкажи орган чи систему, до якої стосується документ, дату, лікаря та заклад. Нічого не вигадуй: якщо не впевнений у типі, обери «Інше»; якщо лікаря, закладу чи дати немає в документі, залиш null.' },
      ] }],
    }),
  });
  const j = await r.json();
  if (!r.ok) return Response.json({ error: j.error?.message || 'Помилка Claude API' }, { status: 502 });
  const out = (j.content || []).find((b) => b.type === 'tool_use')?.input || {};
  const upd = {};
  if (!doc.category || doc.category === 'Авто') upd.category = CATS.includes(out.category) ? out.category : 'Інше';
  if (!s(doc.title) && s(out.title)) upd.title = s(out.title);
  if (!doc.doc_date && /^\d{4}-\d{2}-\d{2}$/.test(out.doc_date || '') && out.doc_date <= new Date().toISOString().slice(0, 10)) upd.doc_date = out.doc_date;
  if (!s(doc.doctor) && s(out.doctor)) upd.doctor = s(out.doctor);
  if (!s(doc.clinic) && s(out.clinic)) upd.clinic = s(out.clinic);
  if (!doc.organ && ORGANS.includes(out.organ)) upd.organ = out.organ;
  if (Object.keys(upd).length) await sb.from('documents').update(upd).eq('id', id);
  return Response.json({ category: upd.category || doc.category });
}
