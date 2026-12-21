'use client';
import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../lib/supabase';

const CATS = ['Аналізи', 'Висновки', 'Рецепти', 'Виписки', 'Знімки', 'Інше'];
const isPdf = (p) => p?.toLowerCase().endsWith('.pdf');

async function shrink(file) {
  if (!file.type.startsWith('image/')) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
    return blob && blob.size < file.size ? new File([blob], 'doc.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}

async function callOcr(id) {
  const { data: { session } } = await supabase.auth.getSession();
  const r = await fetch('/api/ocr', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ id }) });
  const j = await r.json().catch(() => ({}));
  return r.ok ? { text: j.text } : { error: j.error || 'Помилка розпізнавання' };
}

const toast = (t) => window.dispatchEvent(new CustomEvent('toast', { detail: t }));

export default function Page() {
  const [user, setUser] = useState(undefined), [t, setT] = useState('');
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null));
    const { data: l } = supabase.auth.onAuthStateChange((_e, s) => setUser(s?.user ?? null));
    return () => l.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    let id;
    const h = (e) => { setT(e.detail); clearTimeout(id); id = setTimeout(() => setT(''), 3000); };
    window.addEventListener('toast', h);
    return () => { window.removeEventListener('toast', h); clearTimeout(id); };
  }, []);
  if (user === undefined) return <p className="c">…</p>;
  return <div className="w">{user ? <Home /> : <Auth />}{t && <div className="toast">{t}</div>}</div>;
}

function Auth() {
  const [mode, setMode] = useState('in'), [email, setEmail] = useState(''), [pw, setPw] = useState('');
  const [show, setShow] = useState(false), [msg, setMsg] = useState(''), [ok, setOk] = useState(false), [busy, setBusy] = useState(false);
  const go = async () => {
    setMsg(''); setOk(false); setBusy(true);
    const { error, data } = mode === 'in'
      ? await supabase.auth.signInWithPassword({ email, password: pw })
      : await supabase.auth.signUp({ email, password: pw });
    setBusy(false);
    if (error) return setMsg(error.message);
    if (mode === 'up' && !data.session) { setOk(true); return setMsg('✅ Акаунт створено. Перевірте пошту, підтвердіть email і увійдіть.'); }
    toast(mode === 'in' ? '✅ Вхід виконано' : '✅ Акаунт створено, ви увійшли');
  };
  return (<>
    <h1>🩺 Сімейна медкартка</h1>
    <div className="card">
      <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <div className="pw">
        <input type={show ? 'text' : 'password'} placeholder="Пароль (мін. 6 символів)" value={pw} onChange={(e) => setPw(e.target.value)} />
        <button type="button" className="eye" aria-label="Показати пароль" onClick={() => setShow(!show)}>{show ? '🙈' : '👁️'}</button>
      </div>
      <button disabled={busy} onClick={go}>{busy ? 'Зачекайте…' : mode === 'in' ? 'Увійти' : 'Зареєструватись'}</button>
      <button className="g" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setMsg(''); }}>{mode === 'in' ? 'Створити акаунт' : 'Вже є акаунт'}</button>
      {msg && <p className={ok ? 'okm' : 'err'}>{msg}</p>}
    </div>
  </>);
}

function Home() {
  const [fam, setFam] = useState(undefined);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('family_users').select('families(id,name,invite_code)').limit(1);
    const f = data?.[0]?.families ?? null;
    setFam(f);
    return { fam: f, error: error?.message };
  }, []);
  useEffect(() => { load(); }, [load]);
  if (fam === undefined) return <p className="c">…</p>;
  return fam ? <Family fam={fam} /> : <Setup onDone={load} />;
}

function Setup({ onDone }) {
  const [name, setName] = useState(''), [code, setCode] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const run = async (fn, args, okMsg) => {
    setErr(''); setBusy(true);
    const { data, error } = await supabase.rpc(fn, args);
    if (error) { setBusy(false); return setErr('Помилка: ' + error.message); }
    const r = await onDone();
    setBusy(false);
    if (r.error) return setErr('Не вдалося завантажити родину: ' + r.error);
    if (!r.fam) return setErr('Родину створено (id ' + data + '), але вона не відображається. Надішліть цей текст розробнику.');
    toast(okMsg);
  };
  return (<>
    <h1>Родина</h1>
    <div className="card"><b>Створити нову</b>
      <input placeholder="Назва (напр. Родина Коваленків)" value={name} onChange={(e) => setName(e.target.value)} />
      <button disabled={busy} onClick={() => name.trim() ? run('create_family', { fname: name.trim() }, '✅ Родину створено') : setErr('Введіть назву родини')}>{busy ? 'Зачекайте…' : 'Створити'}</button></div>
    <div className="card"><b>Приєднатись за кодом</b>
      <input placeholder="Код запрошення" value={code} onChange={(e) => setCode(e.target.value.trim())} />
      <button className="g" disabled={busy} onClick={() => code ? run('join_family', { code }, '✅ Ви приєднались до родини') : setErr('Введіть код запрошення')}>Приєднатись</button></div>
    {err && <p className="err">{err}</p>}
    <button className="g" onClick={() => supabase.auth.signOut()}>Вийти</button>
  </>);
}

function Family({ fam }) {
  const [people, setPeople] = useState([]), [pid, setPid] = useState(null), [docs, setDocs] = useState([]);
  const [cat, setCat] = useState('Усі'), [adding, setAdding] = useState(false), [view, setView] = useState(null), [err, setErr] = useState('');
  const [pf, setPf] = useState(null), [q, setQ] = useState(''), [rem, setRem] = useState([]), [busy, setBusy] = useState(false);

  const loadPeople = useCallback(async () => {
    const { data } = await supabase.from('people').select('*').eq('family_id', fam.id).order('created_at');
    setPeople(data || []); setPid((p) => p ?? data?.[0]?.id ?? null);
  }, [fam.id]);
  const loadDocs = useCallback(async () => {
    if (!pid) return setDocs([]);
    const { data } = await supabase.from('documents').select('*').eq('person_id', pid).order('doc_date', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false });
    const list = data || [];
    const { data: urls } = list.length ? await supabase.storage.from('docs').createSignedUrls(list.map((d) => d.path), 3600) : { data: [] };
    setDocs(list.map((d, i) => ({ ...d, url: urls?.[i]?.signedUrl })));
  }, [pid]);
  useEffect(() => { loadPeople(); }, [loadPeople]);
  useEffect(() => { loadDocs(); }, [loadDocs]);
  const loadRem = useCallback(async () => {
    const d = new Date(); d.setDate(d.getDate() + 7);
    const { data } = await supabase.from('documents').select('id,title,person_id,remind_on').eq('family_id', fam.id).not('remind_on', 'is', null).lte('remind_on', d.toISOString().slice(0, 10)).order('remind_on');
    setRem(data || []);
  }, [fam.id]);
  useEffect(() => { loadRem(); }, [loadRem]);

  const addPerson = () => setPf('new');
  const cur = people.find((p) => p.id === pid);
  const del = async (d) => {
    if (!confirm('Видалити документ?')) return;
    await supabase.storage.from('docs').remove([d.path]);
    await supabase.from('documents').delete().eq('id', d.id);
    setView(null); loadDocs(); loadRem();
  };
  const ocr = async (d) => {
    setBusy(true); setErr('');
    const r = await callOcr(d.id);
    setBusy(false);
    if (r.error) return setErr(r.error);
    setView({ ...d, ocr_text: r.text }); loadDocs();
  };
  const ql = q.trim().toLowerCase();
  const shown = docs.filter((d) => (cat === 'Усі' || d.category === cat) && (!ql || `${d.title || ''} ${d.category || ''} ${d.ocr_text || ''}`.toLowerCase().includes(ql)));

  return (<>
    <h1>🩺 {fam.name}</h1>
    {rem.length > 0 && <div className="card"><b>⏰ Нагадування</b>{rem.map((r) => (
      <div key={r.id} className="row" style={{ marginTop: 8 }}>
        <div style={{ flex: 1 }}><b>{r.title || 'Документ'}</b><div className="mut">{people.find((p) => p.id === r.person_id)?.name} · {r.remind_on}</div></div>
        <button style={{ width: 'auto', margin: 0 }} onClick={async () => { await supabase.from('documents').update({ remind_on: null }).eq('id', r.id); loadRem(); }}>Готово</button>
      </div>))}</div>}
    <div className="chips">
      {people.map((p) => <button key={p.id} className={p.id === pid ? 'on' : ''} onClick={() => setPid(p.id)}>{p.name}</button>)}
      <button onClick={addPerson}>＋ Додати</button>
    </div>
    {cur && <div className="card row" onClick={() => setPf(cur.id)}>
      <div className="th">👤</div>
      <div><b>{cur.name}</b><div className="mut">{[ageText(cur.birth_date), SEX[cur.sex]].filter(Boolean).join(' · ') || 'Додайте дату народження, стать, зріст і вагу'}</div></div>
    </div>}
    {pid && <>
      <button onClick={() => setAdding(true)}>📷 Додати документ</button>
      <input placeholder="🔍 Пошук за назвою чи текстом" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chips">{['Усі', ...CATS].map((c) => <button key={c} className={c === cat ? 'on' : ''} onClick={() => setCat(c)}>{c}</button>)}</div>
      {shown.map((d) => (
        <div key={d.id} className="card row" onClick={() => setView(d)}>
          {isPdf(d.path) ? <div className="th">📄</div> : <img src={d.url} alt="" />}
          <div><b>{d.title || d.category}</b><div className="mut">{d.category} · {d.doc_date || 'без дати'}</div></div>
        </div>))}
      {!shown.length && <p className="c">Документів ще немає</p>}
    </>}
    {!pid && <p className="c">Додайте першого члена родини</p>}
    {err && <p className="err">{err}</p>}
    <div className="card mut">Код запрошення для родини: <b>{fam.invite_code}</b><br />Родичі реєструються й вводять його після входу.</div>
    <button className="g" onClick={() => supabase.auth.signOut()}>Вийти</button>
    {pf && <Profile fam={fam} person={pf === 'new' ? null : people.find((p) => p.id === pf)} onClose={async (id) => { setPf(null); if (id) { await loadPeople(); setPid(id); } }} />}
    {adding && <Upload fam={fam} pid={pid} onClose={(ok) => { setAdding(false); ok && (loadDocs(), loadRem()); }} />}
    {view && (
      <div className="ov">
        {isPdf(view.path) ? <iframe src={view.url} /> : <img src={view.url} alt="" />}
        {view.ocr_text && <pre>{view.ocr_text}</pre>}
        {err && <p className="err" style={{ background: '#fff', margin: 0 }}>{err}</p>}
        <button className="g" style={{ background: '#fff' }} disabled={busy} onClick={() => ocr(view)}>{busy ? 'Розпізнаю…' : view.ocr_text ? 'Розпізнати знову' : '🔎 Розпізнати текст'}</button>
        <a href={view.url} target="_blank" rel="noreferrer"><button className="g" style={{ background: '#fff' }}>Відкрити окремо</button></a>
        <button className="d" onClick={() => del(view)}>Видалити</button>
        <button onClick={() => setView(null)}>Закрити</button>
      </div>)}
  </>);
}

const SEX = { m: 'чол.', f: 'жін.' };
function ageText(bd) {
  if (!bd) return '';
  const b = new Date(bd), n = new Date();
  let m = (n.getFullYear() - b.getFullYear()) * 12 + n.getMonth() - b.getMonth();
  if (n.getDate() < b.getDate()) m--;
  if (m < 0) return '';
  if (m < 12) return `${m} міс.`;
  const y = Math.floor(m / 12);
  return y < 3 ? `${y} р. ${m % 12} міс.` : `${y} р.`;
}
const today = () => new Date().toISOString().slice(0, 10);
const num = (v) => (v === '' ? null : Number(String(v).replace(',', '.')));

function Profile({ fam, person, onClose }) {
  const isNew = !person;
  const [name, setName] = useState(person?.name || ''), [birth, setBirth] = useState(person?.birth_date || ''), [sex, setSex] = useState(person?.sex || '');
  const [h, setH] = useState(''), [w, setW] = useState(''), [hd, setHd] = useState(''), [md, setMd] = useState(today());
  const [ms, setMs] = useState([]), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const loadMs = useCallback(async () => {
    if (!person) return;
    const { data } = await supabase.from('measurements').select('*').eq('person_id', person.id).order('measured_on', { ascending: false }).order('created_at', { ascending: false });
    setMs(data || []);
  }, [person]);
  useEffect(() => { loadMs(); }, [loadMs]);

  const addMs = async (pid) => {
    const row = { family_id: fam.id, person_id: pid, measured_on: md || today(), height_cm: num(h), weight_kg: num(w), head_cm: num(hd) };
    if (row.height_cm == null && row.weight_kg == null && row.head_cm == null) return null;
    if ((row.height_cm != null && (row.height_cm < 20 || row.height_cm > 250)) || (row.weight_kg != null && (row.weight_kg < 0.5 || row.weight_kg > 400)) || (row.head_cm != null && (row.head_cm < 20 || row.head_cm > 70)))
      return { message: 'Перевірте виміри: зріст 20–250 см, вага 0.5–400 кг, голова 20–70 см' };
    const { error } = await supabase.from('measurements').insert(row);
    return error;
  };
  const save = async () => {
    if (!name.trim()) return setErr('Введіть ім’я');
    setBusy(true); setErr('');
    const f = { name: name.trim(), birth_date: birth || null, sex: sex || null };
    let pid = person?.id;
    if (isNew) {
      const { data, error } = await supabase.from('people').insert({ ...f, family_id: fam.id }).select('id').single();
      if (error) { setBusy(false); return setErr(error.message); }
      pid = data.id;
    } else {
      const { error } = await supabase.from('people').update(f).eq('id', pid);
      if (error) { setBusy(false); return setErr(error.message); }
    }
    const e2 = await addMs(pid);
    setBusy(false);
    if (e2) return setErr(e2.message);
    toast('✅ Збережено'); onClose(pid);
  };
  const delMs = async (id) => { if (confirm('Видалити вимір?')) { await supabase.from('measurements').delete().eq('id', id); loadMs(); } };
  const adult = birth && new Date().getFullYear() - new Date(birth).getFullYear() >= 18;
  const line = (m) => [m.height_cm && `${m.height_cm} см`, m.weight_kg && `${m.weight_kg} кг`, m.head_cm && `гол. ${m.head_cm} см`, adult && m.height_cm && m.weight_kg && `ІМТ ${(m.weight_kg / (m.height_cm / 100) ** 2).toFixed(1)}`].filter(Boolean).join(' · ');

  return (
    <div className="ov" style={{ background: 'var(--bg)', overflow: 'auto' }}>
      <h1>{isNew ? 'Нова людина' : 'Профіль'}</h1>
      <input placeholder="Ім’я" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="mut">Дата народження</div>
      <input type="date" value={birth} onChange={(e) => setBirth(e.target.value)} />
      <select value={sex} onChange={(e) => setSex(e.target.value)}>
        <option value="">Стать не вказана</option><option value="m">Чоловіча</option><option value="f">Жіноча</option>
      </select>
      <div className="mut">Нові виміри (необов’язково){birth ? ` · вік ${ageText(birth)}` : ''}</div>
      <input type="date" value={md} onChange={(e) => setMd(e.target.value)} />
      <div className="g3">
        <input type="number" inputMode="decimal" step="0.1" placeholder="Зріст, см" value={h} onChange={(e) => setH(e.target.value)} />
        <input type="number" inputMode="decimal" step="0.1" placeholder="Вага, кг" value={w} onChange={(e) => setW(e.target.value)} />
        <input type="number" inputMode="decimal" step="0.1" placeholder="Голова, см" value={hd} onChange={(e) => setHd(e.target.value)} />
      </div>
      {err && <p className="err">{err}</p>}
      <button disabled={busy} onClick={save}>{busy ? 'Зачекайте…' : 'Зберегти'}</button>
      <button className="g" onClick={() => onClose()}>Закрити</button>
      {ms.length > 0 && <><div className="mut">Історія вимірів</div>
        {ms.map((m) => (
          <div key={m.id} className="card row"><div style={{ flex: 1 }}><b>{new Date(m.measured_on).toLocaleDateString('uk-UA')}</b><div className="mut">{line(m)}</div></div>
            <button className="g" style={{ width: 'auto', margin: 0, padding: '6px 12px' }} onClick={() => delMs(m.id)}>✕</button></div>))}</>}
    </div>);
}

function Upload({ fam, pid, onClose }) {
  const [file, setFile] = useState(null), [title, setTitle] = useState(''), [category, setCat] = useState(CATS[0]), [remind, setRemind] = useState(''), [ocrOn, setOcrOn] = useState(true);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10)), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const save = async () => {
    if (!file) return setErr('Оберіть файл');
    setBusy(true);
    const f = await shrink(file);
    const ext = (f.name.split('.').pop() || 'jpg').toLowerCase();
    const path = `${fam.id}/${crypto.randomUUID()}.${ext}`;
    const up = await supabase.storage.from('docs').upload(path, f, { contentType: f.type });
    if (up.error) { setBusy(false); return setErr(up.error.message); }
    const { data: row, error } = await supabase.from('documents').insert({ family_id: fam.id, person_id: pid, title, category, doc_date: date || null, remind_on: remind || null, path }).select('id').single();
    if (error) { setBusy(false); return setErr(error.message); }
    if (ocrOn) await callOcr(row.id);
    setBusy(false); toast('✅ Документ збережено'); onClose(true);
  };
  return (
    <div className="ov" style={{ background: 'var(--bg)', overflow: 'auto' }}>
      <h1>Новий документ</h1>
      <input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files[0])} />
      <input placeholder="Назва (напр. Загальний аналіз крові)" value={title} onChange={(e) => setTitle(e.target.value)} />
      <select value={category} onChange={(e) => setCat(e.target.value)}>{CATS.map((c) => <option key={c}>{c}</option>)}</select>
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <div className="mut">Нагадати (необов’язково, напр. повторний візит)</div>
      <input type="date" value={remind} onChange={(e) => setRemind(e.target.value)} />
      <label className="mut"><input type="checkbox" style={{ width: 'auto', marginRight: 8 }} checked={ocrOn} onChange={(e) => setOcrOn(e.target.checked)} />Розпізнати текст (Claude)</label>
      {err && <p className="err">{err}</p>}
      <button disabled={busy} onClick={save}>{busy ? 'Завантаження…' : 'Зберегти'}</button>
      <button className="g" onClick={() => onClose(false)}>Скасувати</button>
    </div>);
}
