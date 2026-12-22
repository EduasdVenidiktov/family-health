import { createClient } from '@supabase/supabase-js';
export const maxDuration = 60;

const TOOL = {
  name: 'save_results', description: 'Зберегти показники аналізів з документа',
  input_schema: { type: 'object', required: ['results'], properties: {
    test_date: { type: ['string', 'null'], description: 'Дата взяття/проведення аналізу, YYYY-MM-DD' },
    results: { type: 'array', items: { type: 'object', required: ['name', 'key'], properties: {
      name: { type: 'string', description: 'Стандартна коротка українська назва показника' },
      key: { type: 'string', description: 'Стабільний латинський код малими літерами, напр. hgb, wbc, plt, glucose, alt, tsh' },
      value: { type: ['number', 'null'] },
      value_text: { type: ['string', 'null'], description: 'Лише якщо значення не число (напр. "негативно")' },
      unit: { type: ['string', 'null'] }, ref_low: { type: ['number', 'null'] }, ref_high: { type: ['number', 'null'] },
      ref_text: { type: ['string', 'null'], description: 'Референс як надруковано, якщо його не можна виразити межами' },
    } } },
  } },
};
const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const s = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : null);

export async function POST(req) {
  const token = (req.headers.get('authorization') || '').replace('Bearer ', '');
  const { id } = await req.json();
  if (!token || !id) return Response.json({ error: 'Потрібен вхід' }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ error: 'Не задано ANTHROPIC_API_KEY' }, { status: 500 });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: doc } = await sb.from('documents').select('id,path,family_id,person_id,doc_date').eq('id', id).single();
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
      model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: 4000,
      tools: [TOOL], tool_choice: { type: 'tool', name: 'save_results' },
      messages: [{ role: 'user', content: [
        { type: pdf ? 'document' : 'image', source: { type: 'base64', media_type: media, data } },
        { type: 'text', text: 'Це результати медичних аналізів. Витягни ВСІ показники зі значеннями, одиницями та референсними межами рівно так, як надруковано. Нічого не вигадуй і не виправляй. Нерозбірливе значення пропусти. Десяткову кому перетвори на крапку. Референс «3.9 - 5.5» → ref_low 3.9, ref_high 5.5; «<5.2» → ref_high 5.2; «>1.0» → ref_low 1.0. Якщо в документі немає аналізів, поверни порожній список.' },
      ] }],
    }),
  });
  const j = await r.json();
  if (!r.ok) return Response.json({ error: j.error?.message || 'Помилка Claude API' }, { status: 502 });
  const out = (j.content || []).find((b) => b.type === 'tool_use')?.input || {};
  const date = /^\d{4}-\d{2}-\d{2}$/.test(out.test_date || '') ? out.test_date : doc.doc_date;
  const rows = (out.results || []).filter((x) => s(x.name)).map((x) => ({
    family_id: doc.family_id, person_id: doc.person_id, document_id: doc.id, test_date: date || null,
    name: s(x.name), key: s(x.key)?.toLowerCase() || null, value: n(x.value), value_text: s(x.value_text),
    unit: s(x.unit), ref_low: n(x.ref_low), ref_high: n(x.ref_high), ref_text: s(x.ref_text),
  }));
  await sb.from('lab_results').delete().eq('document_id', id);
  if (rows.length) {
    const ins = await sb.from('lab_results').insert(rows);
    if (ins.error) return Response.json({ error: ins.error.message }, { status: 400 });
  }
  return Response.json({ count: rows.length });
}
