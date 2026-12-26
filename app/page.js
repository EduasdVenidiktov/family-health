'use client';
import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { anonymize } from '../lib/anonymize';
import { MEALS, compareMeds, leftText, medLine } from '../lib/meds';
import { deriveKey, newSalt, makeCheck, verifyCheck, encryptBlob, decryptBlob, saveKey, loadKey, forgetKey } from '../lib/crypto';

const CATS = ['Аналізи', 'Висновки', 'Рецепти', 'Виписки', 'Рентген', 'УЗД/КТ/МРТ', 'Інше'];
const ORGANS = ['Серце і судини', 'Легені', 'Шлунок і кишечник', 'Печінка і підшлункова', 'Нирки і сечовивідні шляхи', 'Щитоподібна та ендокринна', 'Кістки, суглоби, хребет', 'Нервова система', 'Очі', 'ЛОР', 'Шкіра', 'Гінекологія / урологія', 'Кров', 'Зуби', 'Загальне'];
const isPdf = (p) => /\.pdf(\.enc)?$/i.test(p || '');
const vault = { key: null, fid: null };
const mimeOf = (p) => (/\.pdf(\.enc)?$/i.test(p) ? 'application/pdf' : 'image/jpeg');
const urlCache = new Map();
async function fetchPlain(path, enc) {
  const { data, error } = await supabase.storage.from('docs').download(path);
  if (error) throw error;
  return enc ? decryptBlob(vault.key, data, mimeOf(path)) : data;
}
async function objectUrl(path) {
  if (urlCache.has(path)) return urlCache.get(path);
  const u = URL.createObjectURL(await fetchPlain(path, true));
  urlCache.set(path, u);
  return u;
}

function Thumb({ d }) {
  const [u, setU] = useState(d.enc ? null : d.url);
  useEffect(() => {
    let on = true;
    if (d.enc && !isPdf(d.path)) objectUrl(d.path + '.t').then((x) => on && setU(x)).catch(() => {});
    return () => { on = false; };
  }, [d.path, d.enc]);
  if (isPdf(d.path)) return <div className="th">📄</div>;
  return u ? <img src={u} alt="" /> : <div className="th">🔒</div>;
}

function Vault({ fam, onChanged, children }) {
  const [ready, setReady] = useState(vault.key && vault.fid === fam.id ? true : false);
  const [pw, setPw] = useState(''), [pw2, setPw2] = useState(''), [show, setShow] = useState(false), [rem, setRem] = useState(true), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const isNew = !fam.enc_salt;
  useEffect(() => {
    if (ready || isNew) return;
    loadKey(fam.id).then(async (k) => { if (k && (await verifyCheck(k, fam.enc_check))) { vault.key = k; vault.fid = fam.id; setReady(true); } });
  }, [fam.id, fam.enc_check, isNew, ready]);
  if (ready) return children;
  const go = async () => {
    setErr('');
    if (isNew && pw.length < 10) return setErr('Пароль має бути не коротшим за 10 символів');
    if (isNew && pw !== pw2) return setErr('Паролі не збігаються');
    if (!pw) return setErr('Введіть пароль');
    setBusy(true);
    try {
      const salt = isNew ? newSalt() : fam.enc_salt;
      const key = await deriveKey(pw, salt);
      if (isNew) {
        const { error } = await supabase.from('families').update({ enc_salt: salt, enc_check: await makeCheck(key) }).eq('id', fam.id);
        if (error) throw error;
      } else if (!(await verifyCheck(key, fam.enc_check))) { setBusy(false); return setErr('Невірний пароль шифрування'); }
      vault.key = key; vault.fid = fam.id;
      if (rem) await saveKey(fam.id, key);
      setReady(true); onChanged(); toast(isNew ? '✅ Шифрування увімкнено' : '✅ Розблоковано');
    } catch (e) { setErr(e.message || 'Помилка'); }
    setBusy(false);
  };
  return (<>
    <h1>🔐 Шифрування</h1>
    <div className="card">
      <p style={{ marginTop: 0 }}>{isNew ? 'Фото й документи шифруються на вашому телефоні паролем родини ще до завантаження. Без пароля їх не прочитає ніхто: ані хостинг, ані розробник.' : 'Введіть пароль шифрування родини, щоб побачити документи.'}</p>
      {isNew && <p className="err">⚠️ Пароль не можна відновити. Якщо його втратити, зашифровані фото зникнуть назавжди. Запишіть його й передайте родичам окремо від застосунку.</p>}
      <div className="pw">
        <input type={show ? 'text' : 'password'} placeholder="Пароль шифрування" value={pw} onChange={(e) => setPw(e.target.value)} />
        <button type="button" className="eye" aria-label="Показати пароль" onClick={() => setShow(!show)}>{show ? '🙈' : '👁️'}</button>
      </div>
      {isNew && <input type={show ? 'text' : 'password'} placeholder="Повторіть пароль" value={pw2} onChange={(e) => setPw2(e.target.value)} />}
      <label className="mut"><input type="checkbox" style={{ width: 'auto', marginRight: 8 }} checked={rem} onChange={(e) => setRem(e.target.checked)} />Запам’ятати на цьому пристрої</label>
      {err && <p className="err">{err}</p>}
      <button disabled={busy} onClick={go}>{busy ? 'Зачекайте…' : isNew ? 'Увімкнути шифрування' : 'Розблокувати'}</button>
    </div>
    <button className="g" onClick={() => supabase.auth.signOut()}>Вийти</button>
  </>);
}



async function shrink(file, max = 2000, strip = false) {
  if (!file.type.startsWith('image/')) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
    return blob && (strip || blob.size < file.size) ? new File([blob], 'doc.jpg', { type: 'image/jpeg' }) : file;
  } catch { if (strip) throw new Error('Не вдалося обробити фото'); return file; }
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
    const { data, error } = await supabase.from('family_users').select('families(id,name,invite_code,enc_salt,enc_check)').limit(1);
    const f = data?.[0]?.families ?? null;
    setFam(f);
    return { fam: f, error: error?.message };
  }, []);
  useEffect(() => { load(); }, [load]);
  if (fam === undefined) return <p className="c">…</p>;
  return fam ? <Vault fam={fam} onChanged={load}><Family fam={fam} /></Vault> : <Setup onDone={load} />;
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
  const [pf, setPf] = useState(null), [tab, setTab] = useState('docs'), [q, setQ] = useState(''), [rem, setRem] = useState([]), [busy, setBusy] = useState(false), [fo, setFo] = useState(''), [fd, setFd] = useState(''), [fy, setFy] = useState(''), [vp, setVp] = useState(null), [avatar, setAvatar] = useState(null), [edit, setEdit] = useState(null), [prog, setProg] = useState('');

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
  useEffect(() => {
    setAvatar(null);
    if (!cur?.avatar_path) return;
    if (cur.avatar_path.endsWith('.enc')) objectUrl(cur.avatar_path).then(setAvatar).catch(() => {});
    else supabase.storage.from('docs').createSignedUrl(cur.avatar_path, 3600).then(({ data }) => setAvatar(data?.signedUrl || null));
  }, [cur?.avatar_path]);
  useEffect(() => {
    if (!pid) return;
    let seen = false;
    try { seen = !!localStorage.getItem(`vp:${pid}:${today()}`); } catch {}
    if (seen) return;
    supabase.from('vitals').select('id').eq('person_id', pid).gte('measured_at', today()).limit(1).then(({ data }) => { if (!data?.length) setVp(pid); });
  }, [pid]);
  const del = async (d) => {
    if (!confirm('Видалити документ?')) return;
    await supabase.storage.from('docs').remove([d.path, d.path + '.t']);
    await supabase.from('documents').delete().eq('id', d.id);
    setView(null); loadDocs(); loadRem();
  };
  const openDoc = async (d) => {
    if (!d.enc) return setView(d);
    setBusy(true); setErr('');
    try { setView({ ...d, url: await objectUrl(d.path) }); } catch (e) { setErr('Не вдалося розшифрувати: ' + (e.message || '')); }
    setBusy(false);
  };
  const analyze = async (d) => {
    setBusy(true); setErr('');
    let blob;
    try { blob = await fetchPlain(d.path, d.enc); } catch (e) { setBusy(false); return setErr(e.message || 'Помилка завантаження'); }
    const r = await processBlob(blob, d.id, people.find((p) => p.id === d.person_id), { preview: true, onProgress: setProg });
    setBusy(false); setProg('');
    if (r.error) return setErr(r.error);
    toast(r.meds ? `✅ Проаналізовано, призначень ліків: ${r.meds}` : '✅ Документ проаналізовано'); setView(null); loadDocs();
  };
  const ql = q.trim().toLowerCase();
  const catEff = tab === 'xray' ? 'Рентген' : cat;
  const yr = (d) => (d.doc_date || d.created_at || '').slice(0, 4);
  const doctors = [...new Set(docs.map((d) => d.doctor).filter(Boolean))].sort();
  const years = [...new Set(docs.map(yr).filter(Boolean))].sort().reverse();
  const shown = docs.filter((d) => (catEff === 'Усі' || d.category === catEff) && (!fo || d.organ === fo) && (!fd || d.doctor === fd) && (!fy || yr(d) === fy) && (!ql || `${d.title || ''} ${d.category || ''} ${d.doctor || ''} ${d.clinic || ''} ${d.organ || ''} ${d.ocr_text || ''}`.toLowerCase().includes(ql)));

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
      {avatar ? <img src={avatar} alt="" /> : <div className="th">👤</div>}
      <div><b>{cur.name}</b><div className="mut">{[ageText(cur.birth_date), SEX[cur.sex]].filter(Boolean).join(' · ') || 'Додайте дату народження, стать, зріст і вагу'}</div></div>
    </div>}
    {cur && <button className="g" onClick={() => setVp(pid)}>🌡️ Записати тиск і температуру</button>}
    {pid && <div className="chips">
      <button className={tab === 'docs' ? 'on' : ''} onClick={() => setTab('docs')}>📄 Документи</button>
      <button className={tab === 'labs' ? 'on' : ''} onClick={() => setTab('labs')}>🧪 Показники</button>
      <button className={tab === 'xray' ? 'on' : ''} onClick={() => setTab('xray')}>🩻 Рентген</button>
      <button className={tab === 'meds' ? 'on' : ''} onClick={() => setTab('meds')}>💊 Ліки</button>
      <button className={tab === 'body' ? 'on' : ''} onClick={() => setTab('body')}>📷 Тіло</button>
    </div>}
    {pid && tab === 'labs' && <Labs pid={pid} />}
    {pid && tab === 'meds' && <Meds fam={fam} pid={pid} person={cur} people={people} />}
    {pid && tab === 'body' && <Body fam={fam} pid={pid} />}
    {pid && (tab === 'docs' || tab === 'xray') && <>
      <button onClick={() => setAdding(true)}>📷 Додати документ</button>
      <input placeholder="🔍 Пошук за назвою чи текстом" value={q} onChange={(e) => setQ(e.target.value)} />
      {tab === 'docs' && <div className="chips">{['Усі', ...CATS].map((c) => <button key={c} className={c === cat ? 'on' : ''} onClick={() => setCat(c)}>{c}</button>)}</div>}
      <div className="g3">
        <select value={fo} onChange={(e) => setFo(e.target.value)}><option value="">Орган: усі</option>{ORGANS.map((o) => <option key={o}>{o}</option>)}</select>
        <select value={fd} onChange={(e) => setFd(e.target.value)}><option value="">Лікар: усі</option>{doctors.map((o) => <option key={o}>{o}</option>)}</select>
        <select value={fy} onChange={(e) => setFy(e.target.value)}><option value="">Рік: усі</option>{years.map((o) => <option key={o}>{o}</option>)}</select>
      </div>
      <div className="mut" style={{ marginBottom: 8 }}>Знайдено: {shown.length}{(fo || fd || fy || q) && <> · <a onClick={() => { setFo(''); setFd(''); setFy(''); setQ(''); }} style={{ color: 'var(--ac)' }}>скинути фільтри</a></>}</div>
      {shown.map((d) => (
        <div key={d.id} className="card row" onClick={() => openDoc(d)}>
          <Thumb d={d} />
          <div><b>{d.title || d.category}</b><div className="mut">{[d.category, d.doc_date || 'без дати', d.doctor, d.organ].filter(Boolean).join(' · ')}</div></div>
        </div>))}
      {!shown.length && <p className="c">Документів ще немає</p>}
    </>}
    {!pid && <p className="c">Додайте першого члена родини</p>}
    {err && <p className="err">{err}</p>}
    <div className="card mut">Код запрошення для родини: <b>{fam.invite_code}</b><br />Родичі реєструються й вводять його після входу. Пароль шифрування передайте їм окремо, не через застосунок.</div>
    <button className="g" onClick={async () => { await forgetKey(fam.id); vault.key = null; location.reload(); }}>🔒 Заблокувати на цьому пристрої</button>
    <button className="g" onClick={() => supabase.auth.signOut()}>Вийти</button>
    {pf && <Profile fam={fam} person={pf === 'new' ? null : people.find((p) => p.id === pf)} onClose={async (id) => { setPf(null); if (id) { await loadPeople(); setPid(id); } }} />}
    {vp && cur && <Vitals fam={fam} person={cur} onClose={() => setVp(null)} />}
    {edit && <EditDoc d={edit} onClose={(ok) => { setEdit(null); if (ok) { setView(null); loadDocs(); } }} />}
    {adding && <Upload fam={fam} pid={pid} person={cur} onRefresh={() => { loadDocs(); loadRem(); }} onClose={(ok) => { setAdding(false); ok && (loadDocs(), loadRem()); }} />}
    {view && (
      <div className="ov">
        {isPdf(view.path) ? <iframe src={view.url} /> : <img src={view.url} alt="" />}
        {view.ocr_text && <pre>{view.ocr_text}</pre>}
        {err && <p className="err" style={{ background: '#fff', margin: 0 }}>{err}</p>}
        <button className="g" style={{ background: '#fff' }} disabled={busy} onClick={() => analyze(view)}>{busy ? (prog || 'Зачекайте…') : '🤖 Розпізнати й проаналізувати'}</button>
        <button className="g" style={{ background: '#fff' }} onClick={() => setEdit(view)}>✏️ Змінити категорію, лікаря, орган</button>
        <a href={view.url} target="_blank" rel="noreferrer"><button className="g" style={{ background: '#fff' }}>Відкрити окремо</button></a>
        <button className="d" onClick={() => del(view)}>Видалити</button>
        <button onClick={() => setView(null)}>Закрити</button>
      </div>)}
  </>);
}



function Vitals({ fam, person, onClose }) {
  const [c, setC] = useState([]), [v, setV] = useState({ sys: '', dia: '', pulse: '', temp: '', glu: '' }), [err, setErr] = useState('');
  useEffect(() => { supabase.from('conditions').select('name').eq('person_id', person.id).then(({ data }) => setC(data || [])); }, [person.id]);
  const diab = c.some((x) => /діабет|diabet/i.test(x.name));
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const later = () => { try { localStorage.setItem(`vp:${person.id}:${today()}`, '1'); } catch {} onClose(); };
  const ok = (x, a, b) => x == null || (x >= a && x <= b);
  const int = (x) => (x == null ? null : Math.round(x));
  const save = async () => {
    const row = { family_id: fam.id, person_id: person.id, sys: int(num(v.sys)), dia: int(num(v.dia)), pulse: int(num(v.pulse)), temp_c: num(v.temp), glucose: num(v.glu) };
    if ([row.sys, row.dia, row.pulse, row.temp_c, row.glucose].every((x) => x == null)) return setErr('Введіть хоча б одне значення');
    if ((row.sys == null) !== (row.dia == null)) return setErr('Вкажіть обидва числа тиску');
    if (!ok(row.sys, 50, 300) || !ok(row.dia, 30, 200) || !ok(row.pulse, 20, 250) || !ok(row.temp_c, 33, 43) || !ok(row.glucose, 1, 40)) return setErr('Схоже на помилку вводу, перевірте значення');
    const { error } = await supabase.from('vitals').insert(row);
    if (error) return setErr(error.message);
    toast('✅ Записано'); later();
  };
  return (
    <div className="ov" style={{ background: 'var(--bg)', overflow: 'auto', zIndex: 12 }}>
      <h1>🌡️ {person.name}</h1>
      <div className="mut">Запишіть виміри зараз. Можна заповнити лише частину полів.</div>
      <div className="mut">Тиск (мм рт. ст.) і пульс (уд/хв)</div>
      <div className="g3">
        <input type="number" inputMode="numeric" placeholder="Верхній" value={v.sys} onChange={set('sys')} />
        <input type="number" inputMode="numeric" placeholder="Нижній" value={v.dia} onChange={set('dia')} />
        <input type="number" inputMode="numeric" placeholder="Пульс" value={v.pulse} onChange={set('pulse')} />
      </div>
      <input type="number" inputMode="decimal" step="0.1" placeholder="Температура, °C" value={v.temp} onChange={set('temp')} />
      {diab && <input type="number" inputMode="decimal" step="0.1" placeholder="Цукор у крові, ммоль/л" value={v.glu} onChange={set('glu')} />}
      {err && <p className="err">{err}</p>}
      <button onClick={save}>Записати</button>
      <button className="g" onClick={later}>Пізніше</button>
    </div>);
}

function EditDoc({ d, onClose }) {
  const [f, setF] = useState({ title: d.title || '', category: d.category || 'Інше', organ: d.organ || '', doctor: d.doctor || '', clinic: d.clinic || '', doc_date: d.doc_date || '' });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const { error } = await supabase.from('documents').update({ title: f.title.trim() || null, category: f.category, organ: f.organ || null, doctor: f.doctor.trim() || null, clinic: f.clinic.trim() || null, doc_date: f.doc_date || null }).eq('id', d.id);
    if (error) return setErr(error.message);
    toast('✅ Збережено'); onClose(true);
  };
  return (
    <div className="ov" style={{ background: 'var(--bg)', overflow: 'auto', zIndex: 12 }}>
      <h1>Змінити документ</h1>
      <input placeholder="Назва" value={f.title} onChange={set('title')} />
      <select value={f.category} onChange={set('category')}>{[...new Set([f.category, ...CATS])].map((c) => <option key={c}>{c}</option>)}</select>
      <select value={f.organ} onChange={set('organ')}><option value="">Орган не вказано</option>{ORGANS.map((o) => <option key={o}>{o}</option>)}</select>
      <input placeholder="Лікар" value={f.doctor} onChange={set('doctor')} />
      <input placeholder="Заклад" value={f.clinic} onChange={set('clinic')} />
      <input type="date" value={f.doc_date} onChange={set('doc_date')} />
      {err && <p className="err">{err}</p>}
      <button onClick={save}>Зберегти</button>
      <button className="g" onClick={() => onClose(false)}>Скасувати</button>
    </div>);
}

async function callAnalyze(id, text) {
  const { data: { session } } = await supabase.auth.getSession();
  const r = await fetch('/api/analyze', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ id, text }) });
  const j = await r.json().catch(() => ({}));
  return r.ok ? { category: j.category, count: j.count, meds: j.meds } : { error: j.error || 'Помилка аналізу' };
}

async function prep(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const x = c.getContext('2d');
    x.filter = 'grayscale(1) contrast(1.35)';
    x.drawImage(bmp, 0, 0);
    return (await new Promise((r) => c.toBlob(r, 'image/png'))) || blob;
  } catch { return blob; }
}

async function runOcr(blob, onProgress) {
  const { createWorker } = await import('tesseract.js');
  const w = await createWorker('ukr+eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') onProgress?.(`Розпізнаю на пристрої… ${Math.round(m.progress * 100)}%`);
      else onProgress?.('Завантажую модуль розпізнавання…');
    },
  });
  try { const { data } = await w.recognize(await prep(blob)); return data.text || ''; } finally { await w.terminate(); }
}


async function processBlob(blob, id, person, { preview, onProgress } = {}) {
  if (/pdf/i.test(blob.type || '')) return { error: 'PDF поки не розпізнається на пристрої. Заповніть дані кнопкою ✏️.' };
  let raw = '';
  try { raw = await runOcr(blob, onProgress); } catch { return { error: 'Не вдалося розпізнати текст на пристрої' }; }
  if (raw.trim().length < 20) return { error: 'Текст на фото не розпізнано. Спробуйте чіткіше фото.' };
  const text = anonymize(raw, person);
  if (preview && !confirm(`У Google буде надіслано лише цей текст без особистих даних. Перевірте, чи немає в ньому імені, адреси чи номерів:\n\n${text.slice(0, 900)}${text.length > 900 ? '…' : ''}\n\nНадіслати?`)) return { error: 'Скасовано, нічого не надіслано' };
  onProgress?.('Аналізую текст…');
  return callAnalyze(id, text);
}

const flagOf = (r) => (r.value == null ? '' : r.ref_low != null && r.value < r.ref_low ? 'lo' : r.ref_high != null && r.value > r.ref_high ? 'hi' : 'ok');
const FL = { lo: '↓ нижче норми', hi: '↑ вище норми', ok: 'норма' };

function Chart({ pts, lo, hi, w = 100, h = 36, big }) {
  const vs = pts.map((p) => p.value);
  let min = Math.min(...vs, lo ?? Infinity), max = Math.max(...vs, hi ?? -Infinity);
  if (min === max) { min -= 1; max += 1; }
  const t0 = +new Date(pts[0].d), t1 = +new Date(pts[pts.length - 1].d);
  const X = (p, i) => 6 + (t1 === t0 ? (pts.length > 1 ? i / (pts.length - 1) : 0.5) : (+new Date(p.d) - t0) / (t1 - t0)) * (w - 12);
  const Y = (v) => h - 6 - ((v - min) / (max - min)) * (h - 12);
  const y1 = hi != null ? Y(hi) : 4, y2 = lo != null ? Y(lo) : h - 4;
  const last = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={big ? '100%' : w} height={big ? undefined : h} style={{ flex: 'none' }}>
      {(lo != null || hi != null) && <rect x="0" width={w} y={Math.min(y1, y2)} height={Math.abs(y2 - y1)} fill="#0f766e" opacity="0.15" />}
      {pts.length > 1 && <polyline fill="none" stroke="#0f766e" strokeWidth="2" points={pts.map((p, i) => `${X(p, i)},${Y(p.value)}`).join(' ')} />}
      {pts.map((p, i) => <circle key={p.id} cx={X(p, i)} cy={Y(p.value)} r={big ? 4 : 3} fill={p === last && flagOf(p) !== 'ok' && flagOf(p) !== '' ? '#b42318' : '#0f766e'} />)}
    </svg>);
}

function Labs({ pid }) {
  const [rows, setRows] = useState(null), [q, setQ] = useState(''), [sel, setSel] = useState(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from('lab_results').select('*').eq('person_id', pid).limit(5000);
    setRows(data || []);
  }, [pid]);
  useEffect(() => { setRows(null); load(); }, [load]);
  if (!rows) return <p className="c">…</p>;
  const g = {};
  rows.forEach((r) => { const k = r.key || r.name.toLowerCase(); (g[k] = g[k] || []).push({ ...r, d: r.test_date || r.created_at.slice(0, 10) }); });
  const list = Object.entries(g).map(([k, a]) => ({ k, a: a.sort((x, y) => x.d.localeCompare(y.d)) }))
    .filter((x) => !q.trim() || x.a[x.a.length - 1].name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((x, y) => x.a[0].name.localeCompare(y.a[0].name, 'uk'));
  const fmt = (r) => (r.value != null ? `${r.value}${r.unit ? ' ' + r.unit : ''}` : r.value_text || '—');
  const del = async (id) => { if (confirm('Видалити цей показник?')) { await supabase.from('lab_results').delete().eq('id', id); await load(); setSel((s0) => s0); } };
  const cur = sel && list.find((x) => x.k === sel);
  return (<>
    <div className="mut" style={{ marginBottom: 8 }}>⚠️ Показники витягнуто автоматично. Звіряйте з оригіналом документа.</div>
    <input placeholder="🔍 Знайти показник" value={q} onChange={(e) => setQ(e.target.value)} />
    {!list.length && <p className="c">Показників ще немає. Відкрийте документ з аналізами та натисніть «🤖 Розпізнати й проаналізувати».</p>}
    {list.map(({ k, a }) => {
      const nums = a.filter((r) => r.value != null), last = a[a.length - 1], prev = nums.length > 1 ? nums[nums.length - 2] : null, f = flagOf(last);
      const dp = prev && last.value != null && prev.value ? Math.round(((last.value - prev.value) / Math.abs(prev.value)) * 100) : null;
      return (
        <div key={k} className="card row" onClick={() => setSel(k)}>
          <div style={{ flex: 1 }}><b>{last.name}</b>
            <div>{fmt(last)} {f && <span className={`bd ${f}`}>{FL[f]}</span>}</div>
            <div className="mut">{new Date(last.d).toLocaleDateString('uk-UA')}{dp != null && ` · ${dp > 0 ? '+' : ''}${dp}% від попереднього`}</div></div>
          {nums.length > 1 && <Chart pts={nums} lo={last.ref_low} hi={last.ref_high} />}
        </div>);
    })}
    {cur && (() => {
      const nums = cur.a.filter((r) => r.value != null), last = cur.a[cur.a.length - 1];
      const units = new Set(cur.a.map((r) => r.unit).filter(Boolean));
      return (
        <div className="ov" style={{ background: 'var(--bg)', overflow: 'auto' }}>
          <h1>{last.name}</h1>
          <div className="mut">Норма: {last.ref_low != null || last.ref_high != null ? `${last.ref_low ?? '…'} – ${last.ref_high ?? '…'} ${last.unit || ''}` : last.ref_text || 'не вказана'}</div>
          {units.size > 1 && <p className="err">⚠️ У різних документах різні одиниці: {[...units].join(', ')}. Порівнюйте обережно.</p>}
          {nums.length > 0 && <Chart big w={320} h={150} pts={nums} lo={last.ref_low} hi={last.ref_high} />}
          {[...cur.a].reverse().map((r) => (
            <div key={r.id} className="card row"><div style={{ flex: 1 }}><b>{fmt(r)}</b> {flagOf(r) && <span className={`bd ${flagOf(r)}`}>{FL[flagOf(r)]}</span>}
              <div className="mut">{new Date(r.d).toLocaleDateString('uk-UA')}</div></div>
              <button className="g" style={{ width: 'auto', margin: 0, padding: '6px 12px' }} onClick={() => del(r.id)}>✕</button></div>))}
          <button onClick={() => setSel(null)}>Закрити</button>
        </div>);
    })()}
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
  const [photo, setPhoto] = useState(null), [cons, setCons] = useState([]), [cn, setCn] = useState(''), [cy, setCy] = useState(''), [vt, setVt] = useState([]);
  const loadMs = useCallback(async () => {
    if (!person) return;
    const { data } = await supabase.from('measurements').select('*').eq('person_id', person.id).order('measured_on', { ascending: false }).order('created_at', { ascending: false });
    setMs(data || []);
  }, [person]);
  useEffect(() => { loadMs(); }, [loadMs]);
  const loadHealth = useCallback(async () => {
    if (!person) return;
    const [a, b] = await Promise.all([
      supabase.from('conditions').select('*').eq('person_id', person.id).order('since_year'),
      supabase.from('vitals').select('*').eq('person_id', person.id).order('measured_at', { ascending: false }).limit(8)]);
    setCons(a.data || []); setVt(b.data || []);
  }, [person]);
  useEffect(() => { loadHealth(); }, [loadHealth]);
  const addCon = async () => {
    if (!cn.trim()) return;
    const y = cy ? Math.round(Number(cy)) : null;
    if (y && (y < 1900 || y > new Date().getFullYear())) return setErr('Перевірте рік виникнення');
    const { error } = await supabase.from('conditions').insert({ family_id: fam.id, person_id: person.id, name: cn.trim(), since_year: y });
    if (error) return setErr(error.message);
    setCn(''); setCy(''); setErr(''); loadHealth();
  };
  const delCon = async (id) => { if (confirm('Видалити?')) { await supabase.from('conditions').delete().eq('id', id); loadHealth(); } };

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
    if (photo) {
      const ph = await shrink(photo, 600);
      const ap = `${fam.id}/avatars/${crypto.randomUUID()}.jpg.enc`;
      const u = await supabase.storage.from('docs').upload(ap, await encryptBlob(vault.key, ph), { contentType: 'application/octet-stream' });
      if (u.error) { setBusy(false); return setErr(u.error.message); }
      f.avatar_path = ap;
    }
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
      <div className="mut">Фото (необов’язково)</div>
      <input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files[0])} />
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
      {!isNew && <>
        <div className="mut">Хронічні захворювання</div>
        {cons.map((c) => (
          <div key={c.id} className="card row"><div style={{ flex: 1 }}><b>{c.name}</b><div className="mut">{c.since_year ? `з ${c.since_year} р.` : 'рік не вказано'}</div></div>
            <button className="g" style={{ width: 'auto', margin: 0, padding: '6px 12px' }} onClick={() => delCon(c.id)}>✕</button></div>))}
        <input placeholder="Напр. цукровий діабет 2 типу" value={cn} onChange={(e) => setCn(e.target.value)} />
        <input type="number" inputMode="numeric" placeholder="Рік виникнення" value={cy} onChange={(e) => setCy(e.target.value)} />
        <button className="g" onClick={addCon}>＋ Додати захворювання</button>
        {vt.length > 0 && <><div className="mut">Останні вимірювання тиску й температури</div>
          {vt.map((x) => <div key={x.id} className="card"><b>{new Date(x.measured_at).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' })}</b><div className="mut">{[x.sys != null && `${x.sys}/${x.dia}`, x.pulse != null && `пульс ${x.pulse}`, x.temp_c != null && `${x.temp_c} °C`, x.glucose != null && `цукор ${x.glucose}`].filter(Boolean).join(' · ')}</div></div>)}</>}
      </>}
      {ms.length > 0 && <><div className="mut">Історія вимірів</div>
        {ms.map((m) => (
          <div key={m.id} className="card row"><div style={{ flex: 1 }}><b>{new Date(m.measured_on).toLocaleDateString('uk-UA')}</b><div className="mut">{line(m)}</div></div>
            <button className="g" style={{ width: 'auto', margin: 0, padding: '6px 12px' }} onClick={() => delMs(m.id)}>✕</button></div>))}</>}
    </div>);
}

async function callMedInfo(text) {
  const { data: { session } } = await supabase.auth.getSession();
  const r = await fetch('/api/medinfo', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ text }) });
  const j = await r.json().catch(() => ({}));
  return r.ok ? j : { error: j.error || 'Помилка' };
}

function EncImg({ path }) {
  const [u, setU] = useState(null);
  useEffect(() => { let on = true; if (path) objectUrl(path).then((x) => on && setU(x)).catch(() => {}); return () => { on = false; }; }, [path]);
  return u ? <img src={u} alt="" /> : <div className="th">💊</div>;
}

function MedForm({ fam, pid, person, kind, med, onClose }) {
  const [f, setF] = useState({ name: med?.name || '', substance: med?.substance || '', dose: med?.dose || '', per_day: med?.per_day ?? '', times: med?.times || '', meal: med?.meal || '', days: med?.days ?? '', lifelong: !!med?.lifelong, start_date: med?.start_date || today(), doctor: med?.doctor || '', note: med?.note || '' });
  const [photo, setPhoto] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const fill = async () => {
    setErr(''); setBusy(true);
    try {
      let text = f.name;
      if (photo) {
        const raw = await runOcr(await shrink(photo), setMsg);
        text = anonymize(raw, person).slice(0, 3000);
        if (!confirm(`У Google буде надіслано лише цей текст:\n\n${text.slice(0, 600)}\n\nНадіслати?`)) { setBusy(false); setMsg(''); return; }
      }
      if (!text.trim()) throw new Error('Введіть назву або додайте фото упаковки');
      setMsg('Запитую ШІ…');
      const r = await callMedInfo(text);
      if (r.error) throw new Error(r.error);
      setF((x) => ({ ...x, name: x.name || r.name || '', substance: r.substance || x.substance, dose: r.dose || x.dose }));
      toast('Перевірте заповнене: ШІ може помилятись');
    } catch (e) { setErr(e.message || 'Помилка'); }
    setBusy(false); setMsg('');
  };
  const save = async () => {
    if (!f.name.trim()) return setErr('Введіть назву ліків');
    const times = f.times.split(/[,;\s]+/).filter(Boolean);
    if (times.some((t) => !/^\d{1,2}:\d{2}$/.test(t))) return setErr('Години вказуйте так: 08:00, 20:00');
    const per = f.per_day === '' ? (times.length || null) : Math.round(Number(f.per_day));
    if (per != null && !(per >= 1 && per <= 12)) return setErr('Прийомів на день: від 1 до 12');
    const days = f.lifelong || f.days === '' ? null : Math.round(Number(f.days));
    if (days != null && !(days >= 1 && days <= 3650)) return setErr('Кількість днів: від 1 до 3650');
    setBusy(true); setErr('');
    let photo_path = med?.photo_path || null;
    if (photo) {
      const ph = await shrink(photo, 900);
      photo_path = `${fam.id}/meds/${crypto.randomUUID()}.jpg.enc`;
      const u = await supabase.storage.from('docs').upload(photo_path, await encryptBlob(vault.key, ph), { contentType: 'application/octet-stream' });
      if (u.error) { setBusy(false); return setErr(u.error.message); }
    }
    const row = { name: f.name.trim(), substance: f.substance.trim() || null, dose: f.dose.trim() || null, per_day: per, times: times.map((t) => t.padStart(5, '0')).join(',') || null, meal: f.meal || null, days, lifelong: f.lifelong, start_date: f.start_date || null, doctor: f.doctor.trim() || null, note: f.note.trim() || null, photo_path };
    const { error } = med ? await supabase.from('meds').update(row).eq('id', med.id) : await supabase.from('meds').insert({ ...row, family_id: fam.id, person_id: pid, kind });
    setBusy(false);
    if (error) return setErr(error.message);
    toast('✅ Збережено'); onClose(true);
  };
  const finish = async () => { await supabase.from('meds').update({ active: false }).eq('id', med.id); toast('Прийом завершено'); onClose(true); };
  const remove = async () => {
    if (!confirm('Видалити запис?')) return;
    if (med.photo_path) await supabase.storage.from('docs').remove([med.photo_path]);
    await supabase.from('meds').delete().eq('id', med.id); onClose(true);
  };
  return (
    <div className="ov" style={{ background: 'var(--bg)', overflow: 'auto', zIndex: 12 }}>
      <h1>{kind === 'rx' ? 'Призначення лікаря' : 'Ліки, які приймаю'}</h1>
      <div className="mut">Фото упаковки (необов’язково, зберігається зашифрованим)</div>
      <input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files[0])} />
      <input placeholder="Назва (напр. Еутирокс)" value={f.name} onChange={set('name')} />
      <button className="g" disabled={busy} onClick={fill}>{busy ? (msg || 'Зачекайте…') : '🤖 Заповнити діючу речовину й дозу'}</button>
      <input placeholder="Діюча речовина" value={f.substance} onChange={set('substance')} />
      <input placeholder="Дозування (напр. 50 мкг)" value={f.dose} onChange={set('dose')} />
      <input type="number" inputMode="numeric" placeholder="Прийомів на день" value={f.per_day} onChange={set('per_day')} />
      <input placeholder="Години прийому: 08:00, 20:00" value={f.times} onChange={set('times')} />
      <select value={f.meal} onChange={set('meal')}><option value="">Прийом відносно їжі не вказано</option>{MEALS.map((m) => <option key={m}>{m}</option>)}</select>
      <label className="mut"><input type="checkbox" style={{ width: 'auto', marginRight: 8 }} checked={f.lifelong} onChange={set('lifelong')} />Пожиттєво</label>
      <input type="number" inputMode="numeric" placeholder="Кількість днів курсу" disabled={f.lifelong} value={f.days} onChange={set('days')} />
      <div className="mut">Початок прийому</div>
      <input type="date" value={f.start_date} onChange={set('start_date')} />
      <input placeholder="Лікар, який призначив" value={f.doctor} onChange={set('doctor')} />
      <input placeholder="Примітка" value={f.note} onChange={set('note')} />
      {err && <p className="err">{err}</p>}
      <button disabled={busy} onClick={save}>Зберегти</button>
      {med && kind === 'own' && <button className="g" onClick={finish}>Завершити прийом</button>}
      {med && <button className="g" onClick={remove}>🗑 Видалити</button>}
      <button className="g" onClick={() => onClose(false)}>Скасувати</button>
    </div>);
}

function Meds({ fam, pid, person, people }) {
  const [rows, setRows] = useState(null), [form, setForm] = useState(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from('meds').select('*').eq('person_id', pid).eq('active', true).order('created_at', { ascending: false });
    setRows(data || []);
  }, [pid]);
  useEffect(() => { setRows(null); load(); }, [load]);
  if (!rows) return <p className="c">…</p>;
  const own = rows.filter((m) => m.kind === 'own'), rx = rows.filter((m) => m.kind === 'rx');
  const cmp = rx.length ? compareMeds(rx, own) : [];
  const ICON = { ok: '✅ Збігається', diff: '⚠️ Відрізняється', miss: '❌ Призначено, але не приймається', extra: '❓ Приймається без призначення' };
  const card = (m) => (
    <div key={m.id} className="card row" onClick={() => setForm({ kind: m.kind, med: m })}>
      {m.kind === 'own' ? <EncImg path={m.photo_path} /> : <div className="th">📋</div>}
      <div style={{ flex: 1 }}><b>{m.name}</b>{m.substance && <div className="mut">{m.substance}</div>}<div className="mut">{medLine(m)}</div>
        {m.kind === 'rx' && <div className="mut">{[m.doctor, m.document_id ? 'з документа' : 'вручну'].filter(Boolean).join(' · ')}</div>}</div>
    </div>);
  return (<>
    <button onClick={() => setForm({ kind: 'own' })}>＋ Додати ліки, які приймаю</button>
    {cmp.length > 0 && <div className="card"><b>Порівняння з призначеннями</b>
      {cmp.map((c, i) => <div key={i} style={{ marginTop: 8 }}><b>{(c.r || c.o).name}</b> · {ICON[c.s]}{c.diffs?.map((d, j) => <div key={j} className="mut">• {d}</div>)}</div>)}
      <div className="mut" style={{ marginTop: 8 }}>Це порівняння записів у застосунку, а не медична порада. Розбіжності обговоріть із лікарем або фармацевтом.</div></div>}
    {!rx.length && own.length > 0 && <div className="mut" style={{ marginBottom: 8 }}>Щоб порівняти з призначеннями, завантажте рецепт (категорія «Рецепти») або додайте призначення вручну.</div>}
    <div className="mut">💊 Приймаю</div>
    {own.map(card)}
    {!own.length && <p className="c">Ліків ще немає</p>}
    <div className="mut">📋 Призначено лікарем</div>
    {rx.map(card)}
    <button className="g" onClick={() => setForm({ kind: 'rx' })}>＋ Додати призначення вручну</button>
    <NotifyCard fam={fam} pid={pid} people={people} />
    <CalCard fam={fam} pid={pid} />
    {form && <MedForm fam={fam} pid={pid} person={person} kind={form.kind} med={form.med} onClose={(ok) => { setForm(null); if (ok) load(); }} />}
  </>);
}

function CalCard({ fam, pid }) {
  const [tok, setTok] = useState(undefined), [names, setNames] = useState(false);
  const load = useCallback(async () => {
    const { data } = await supabase.from('cal_tokens').select('*').eq('person_id', pid).limit(1);
    setTok(data?.[0] || null);
  }, [pid]);
  useEffect(() => { setTok(undefined); load(); }, [load]);
  if (tok === undefined) return null;
  const url = tok ? `${location.origin}/api/cal/${tok.token}.ics` : '';
  const create = async () => {
    const { error } = await supabase.from('cal_tokens').insert({ family_id: fam.id, person_id: pid, show_names: names });
    if (error) toast('⚠️ ' + error.message); else load();
  };
  const setShow = async (v) => { await supabase.from('cal_tokens').update({ show_names: v }).eq('id', tok.id); load(); };
  const del = async () => { if (confirm('Вимкнути посилання? Календар перестане оновлюватись.')) { await supabase.from('cal_tokens').delete().eq('id', tok.id); load(); } };
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast('✅ Посилання скопійовано'); } catch { prompt('Скопіюйте посилання', url); } };
  return (
    <div className="card"><b>📅 Календар прийому ліків</b>
      <div className="mut" style={{ margin: '4px 0 8px' }}>Додайте посилання в Google Календар або календар телефона: години прийому з’являться як щоденні події.</div>
      <label className="mut"><input type="checkbox" style={{ width: 'auto', marginRight: 8 }} checked={tok ? tok.show_names : names} onChange={(e) => (tok ? setShow(e.target.checked) : setNames(e.target.checked))} />Показувати назви ліків у календарі</label>
      {!tok && <button className="g" onClick={create}>Створити посилання</button>}
      {tok && <>
        <input readOnly value={url} onFocus={(e) => e.target.select()} />
        <button className="g" onClick={copy}>📋 Скопіювати посилання</button>
        <a href={url.replace(/^https?:/, 'webcal:')}><button className="g">📲 Підписатися в календарі телефона</button></a>
        <details style={{ margin: '8px 0' }}>
          <summary className="mut" style={{ cursor: 'pointer' }}>Як налаштувати нагадування, щоб вони спрацьовували без запуску застосунку</summary>
          <div className="mut" style={{ marginTop: 6 }}>
            <p><b>Android (Google Календар)</b></p>
            <p>1. На комп’ютері відкрийте calendar.google.com → Інші календарі → ＋ → За URL і вставте посилання. Календар з’явиться й у телефоні, якщо той синхронізується з цим самим акаунтом Google.</p>
            <p>2. У додатку Календар: Налаштування → календар «Прийом ліків» → сповіщення за замовчуванням → додайте «У час події» (0 хв), інші приберіть. Google не бере сигнали з файлу посилання, тому цей крок обов’язковий.</p>
            <p>3. Налаштування телефона → Додатки → Календар: сповіщення ввімкнені з високою важливістю (спливаючі), дозвіл «Будильники й нагадування» надано, батарея без обмежень. Назви пунктів залежать від моделі.</p>
            <p><b>iPhone</b>: кнопка вище відкриє підписку в календарі. Сигнали з посилання зберігаються, а ще завдяки другому сигналу через 15 хвилин календар спитає, чи ви прийняли ліки.</p>
            <p>Застосунок сам не може показувати вікна поверх інших програм. Це роблять системні сповіщення календаря, і вони працюють, коли застосунок закритий. Зміни в схемі прийому з’являються в Google Календарі із затримкою, бо Google оновлює підписані календарі за власним розкладом.</p>
          </div>
        </details>
        <div className="mut">Посилання бачить кожен, у кого воно є.</div>
        <button className="g" style={{ marginTop: 8 }} onClick={del}>Вимкнути посилання</button></>}
    </div>);
}

const BODY_KINDS = ['Ушкодження', 'Укус', 'Алергія, висип', 'Родимка, пляма', 'Шов після операції', 'Інше'];
function BodyThumb({ r }) {
  const [u, setU] = useState(null);
  useEffect(() => { let on = true; objectUrl(r.path + '.t').then((x) => on && setU(x)).catch(() => {}); return () => { on = false; }; }, [r.path]);
  return u ? <img src={u} alt="" style={{ width: 72, height: 72, borderRadius: 10, objectFit: 'cover' }} /> : <div className="th" style={{ width: 72, height: 72 }}>🔒</div>;
}

function BodyForm({ fam, pid, onClose }) {
  const [file, setFile] = useState(null), [area, setArea] = useState(''), [kind, setKind] = useState(BODY_KINDS[0]), [date, setDate] = useState(today()), [note, setNote] = useState(''), [priv, setPriv] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const save = async () => {
    if (!file) return setErr('Оберіть фото');
    if (/heic|heif/i.test(file.type + file.name)) return setErr('Формат HEIC не підтримується. Зробіть знімок у JPEG.');
    setBusy(true); setErr('');
    try {
      const full = await shrink(file, 1600, true), tb = await shrink(file, 300, true);
      const path = `${fam.id}/body/${crypto.randomUUID()}.jpg.enc`;
      const a = await supabase.storage.from('docs').upload(path, await encryptBlob(vault.key, full), { contentType: 'application/octet-stream' });
      if (a.error) throw a.error;
      await supabase.storage.from('docs').upload(path + '.t', await encryptBlob(vault.key, tb), { contentType: 'application/octet-stream' });
      const { error } = await supabase.from('body_photos').insert({ family_id: fam.id, person_id: pid, taken_on: date || today(), area: area.trim() || null, kind, note: note.trim() || null, path, private: priv });
      if (error) throw error;
      toast('✅ Фото збережено'); onClose(true);
    } catch (e) { setErr(e.message || 'Помилка'); }
    setBusy(false);
  };
  return (
    <div className="ov" style={{ background: 'var(--bg)', overflow: 'auto', zIndex: 12 }}>
      <h1>Нове фото</h1>
      <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files[0])} />
      <input list="areas" placeholder="Частина тіла (напр. Ліва рука)" value={area} onChange={(e) => setArea(e.target.value)} />
      <datalist id="areas">{['Обличчя', 'Шия', 'Груди', 'Живіт', 'Спина', 'Права рука', 'Ліва рука', 'Права нога', 'Ліва нога', 'Стопа', 'Шкіра голови'].map((a) => <option key={a} value={a} />)}</datalist>
      <select value={kind} onChange={(e) => setKind(e.target.value)}>{BODY_KINDS.map((k) => <option key={k}>{k}</option>)}</select>
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <input placeholder="Примітка (розмір, симптоми)" value={note} onChange={(e) => setNote(e.target.value)} />
      <label className="mut"><input type="checkbox" style={{ width: 'auto', marginRight: 8 }} checked={priv} onChange={(e) => setPriv(e.target.checked)} />Бачу лише я (інші члени родини в застосунку не побачать)</label>
      {err && <p className="err">{err}</p>}
      <button disabled={busy} onClick={save}>{busy ? 'Зачекайте…' : 'Зберегти'}</button>
      <button className="g" onClick={() => onClose(false)}>Скасувати</button>
    </div>);
}

function BodyView({ r, onClose }) {
  const [u, setU] = useState(null), [err, setErr] = useState('');
  useEffect(() => { objectUrl(r.path).then(setU).catch(() => setErr('Не вдалося розшифрувати')); }, [r.path]);
  const del = async () => {
    if (!confirm('Видалити фото?')) return;
    const { data } = await supabase.from('body_photos').delete().eq('id', r.id).select('id');
    if (!data?.length) return setErr('Видалити може лише автор фото');
    await supabase.storage.from('docs').remove([r.path, r.path + '.t']);
    onClose(true);
  };
  return (
    <div className="ov" style={{ zIndex: 12 }}>
      {u ? <img src={u} alt="" /> : <p className="c" style={{ color: '#fff' }}>{err || '…'}</p>}
      <div style={{ color: '#fff' }}>{[r.area, r.kind, new Date(r.taken_on).toLocaleDateString('uk-UA'), r.private && '🔒 лише я'].filter(Boolean).join(' · ')}{r.note && <div>{r.note}</div>}</div>
      {err && u && <p className="err" style={{ background: '#fff', margin: 0 }}>{err}</p>}
      <button className="d" onClick={del}>Видалити</button>
      <button onClick={() => onClose(false)}>Закрити</button>
    </div>);
}

function Body({ fam, pid }) {
  const [rows, setRows] = useState(null), [add, setAdd] = useState(false), [open, setOpen] = useState(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from('body_photos').select('*').eq('person_id', pid).order('taken_on', { ascending: false }).order('created_at', { ascending: false });
    setRows(data || []);
  }, [pid]);
  useEffect(() => { setRows(null); load(); }, [load]);
  if (!rows) return <p className="c">…</p>;
  const g = {};
  rows.forEach((r) => { const k = r.area || 'Без позначки'; (g[k] = g[k] || []).push(r); });
  return (<>
    <div className="mut" style={{ marginBottom: 8 }}>🔒 Фото шифруються на пристрої, прибираються метадані (геолокація). ШІ ці фото не аналізує.</div>
    <button onClick={() => setAdd(true)}>📷 Додати фото</button>
    {!rows.length && <p className="c">Фото ще немає</p>}
    {Object.entries(g).map(([area, list]) => (
      <div key={area} className="card"><b>{area}</b> <span className="mut">· {list.length}</span>
        <div className="chips" style={{ marginTop: 8 }}>{list.map((r) => (
          <div key={r.id} onClick={() => setOpen(r)} style={{ flex: 'none', textAlign: 'center' }}><BodyThumb r={r} /><div className="mut" style={{ fontSize: 12 }}>{new Date(r.taken_on).toLocaleDateString('uk-UA')}</div></div>))}</div></div>))}
    {add && <BodyForm fam={fam} pid={pid} onClose={(ok) => { setAdd(false); if (ok) load(); }} />}
    {open && <BodyView r={open} onClose={(ch) => { setOpen(null); if (ch) load(); }} />}
  </>);
}

const CH = { telegram: '✈️ Telegram', email: '✉️ Пошта', ntfy: '🔔 ntfy' };
function NotifyCard({ fam, pid, people }) {
  const [rows, setRows] = useState(null), [mode, setMode] = useState(null), [who, setWho] = useState(pid), [email, setEmail] = useState(''), [link, setLink] = useState(null), [topic, setTopic] = useState(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from('notify_channels').select('*').eq('family_id', fam.id).order('created_at');
    setRows(data || []);
  }, [fam.id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setWho(pid); }, [pid]);
  if (!rows) return null;
  const forWho = () => (who === 'all' ? null : who);
  const nameOf = (id) => (id ? people.find((p) => p.id === id)?.name || '…' : 'усіх');
  const done = (m) => { setMode(null); load(); toast(m); };
  const addEmail = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return toast('⚠️ Невірна адреса пошти');
    const { error } = await supabase.from('notify_channels').insert({ family_id: fam.id, person_id: forWho(), kind: 'email', address: email.trim() });
    if (error) return toast('⚠️ ' + error.message);
    setEmail(''); done('✅ Пошту додано');
  };
  const addNtfy = async () => {
    const t = 'medkartka-' + Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => (b % 36).toString(36)).join('');
    const { error } = await supabase.from('notify_channels').insert({ family_id: fam.id, person_id: forWho(), kind: 'ntfy', address: t });
    if (error) return toast('⚠️ ' + error.message);
    setTopic(t); load();
  };
  const addTg = async () => {
    if (!process.env.NEXT_PUBLIC_TG_BOT) return toast('⚠️ Telegram-бота ще не налаштовано');
    const { data, error } = await supabase.from('tg_links').insert({ family_id: fam.id, person_id: forWho() }).select('code').single();
    if (error) return toast('⚠️ ' + error.message);
    setLink(`https://t.me/${process.env.NEXT_PUBLIC_TG_BOT}?start=${data.code}`);
  };
  const upd = async (id, patch) => { await supabase.from('notify_channels').update(patch).eq('id', id); load(); };
  const del = async (id) => { if (confirm('Видалити канал?')) { await supabase.from('notify_channels').delete().eq('id', id); load(); } };
  const test = async (id) => {
    const { data: { session } } = await supabase.auth.getSession();
    const r = await fetch('/api/notify-test', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ id }) });
    const j = await r.json().catch(() => ({}));
    toast(r.ok ? '✅ Тест надіслано' : '⚠️ ' + (j.error || 'Помилка'));
  };
  const sm = { width: 'auto', margin: 0, padding: '6px 12px' };
  return (
    <div className="card"><b>🔔 Нагадування про прийом ліків</b>
      <div className="mut" style={{ margin: '4px 0 8px' }}>Приходять у вибраний канал у години прийому (за київським часом). Працюють для ліків зі вкладки «Приймаю» з заповненими годинами.</div>
      {rows.map((c) => (
        <div key={c.id} className="card">
          <b>{CH[c.kind]}</b> <span className="mut">· для {nameOf(c.person_id)}</span>
          <div className="mut">{c.kind === 'telegram' ? 'чат підключено' : c.address}</div>
          <label className="mut"><input type="checkbox" style={{ width: 'auto', marginRight: 8 }} checked={c.show_names} onChange={(e) => upd(c.id, { show_names: e.target.checked })} />Показувати імена й назви ліків у повідомленні</label>
          <label className="mut"><input type="checkbox" style={{ width: 'auto', marginRight: 8 }} checked={c.enabled} onChange={(e) => upd(c.id, { enabled: e.target.checked })} />Увімкнено</label>
          <div className="row"><button className="g" style={sm} onClick={() => test(c.id)}>Надіслати тест</button><button className="g" style={sm} onClick={() => del(c.id)}>Видалити</button></div>
        </div>))}
      <div className="mut">Додати канал для:</div>
      <select value={who} onChange={(e) => setWho(e.target.value)}><option value="all">усіх членів родини</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <div className="chips">
        <button onClick={() => { setMode('telegram'); setLink(null); addTg(); }}>✈️ Telegram</button>
        <button onClick={() => { setMode('email'); }}>✉️ Пошта</button>
        <button onClick={() => { setMode('ntfy'); setTopic(null); addNtfy(); }}>🔔 ntfy</button>
      </div>
      {mode === 'telegram' && link && <><a href={link} target="_blank" rel="noreferrer"><button>Відкрити Telegram і натиснути Start</button></a><button className="g" onClick={() => done('Оновлено')}>Я натиснув Start, оновити</button></>}
      {mode === 'email' && <><input type="email" placeholder="Адреса пошти" value={email} onChange={(e) => setEmail(e.target.value)} /><button onClick={addEmail}>Додати</button></>}
      {mode === 'ntfy' && topic && <div className="mut">Встановіть безкоштовний застосунок <b>ntfy</b> (Android або iPhone), натисніть «＋» і введіть тему: <b style={{ wordBreak: 'break-all' }}>{topic}</b>. Тема працює як пароль, нікому її не показуйте.</div>}
    </div>);
}

function Upload({ fam, pid, person, onClose, onRefresh }) {
  const [files, setFiles] = useState([]), [title, setTitle] = useState(''), [category, setCat] = useState('Авто'), [remind, setRemind] = useState(''), [ocrOn, setOcrOn] = useState(true), [preview, setPreview] = useState(true), [prog, setProg] = useState('');
  const [date, setDate] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');

  const one = async (file, i, n) => {
    const tag = n > 1 ? `Файл ${i + 1} з ${n}: ` : '';
    setProg(tag + 'підготовка…');
    const f = await shrink(file);
    const ext = (f.name.split('.').pop() || 'jpg').toLowerCase();
    const path = `${fam.id}/${crypto.randomUUID()}.${ext}.enc`;
    const up = await supabase.storage.from('docs').upload(path, await encryptBlob(vault.key, f), { contentType: 'application/octet-stream' });
    if (up.error) throw up.error;
    if (f.type.startsWith('image/')) {
      const tb = await shrink(file, 220);
      await supabase.storage.from('docs').upload(path + '.t', await encryptBlob(vault.key, tb), { contentType: 'application/octet-stream' });
    }
    const { data: row, error } = await supabase.from('documents').insert({ family_id: fam.id, person_id: pid, title: n === 1 ? title : '', category, doc_date: date || null, remind_on: remind || null, path, enc: true }).select('id').single();
    if (error) throw error;
    let c = { error: 'Розпізнавання вимкнено' };
    if (ocrOn) c = await processBlob(f, row.id, person, { preview, onProgress: (m) => setProg(tag + m) });
    if (c.error) {
      if (ocrOn) toast(`⚠️ ${file.name}: ${c.error}`);
      if (category === 'Авто') await supabase.from('documents').update({ category: 'Інше' }).eq('id', row.id);
    }
  };

  const save = async () => {
    if (!files.length) return setErr('Оберіть файли');
    if (files.length > 20) return setErr('Не більше 20 файлів за раз');
    const bad = files.filter((x) => /heic|heif/i.test(x.type + x.name));
    if (bad.length) return setErr(`Формат HEIC не підтримується: ${bad.map((x) => x.name).join(', ')}. Зробіть знімок у JPEG або PDF.`);
    setBusy(true); setErr('');
    const failed = [];
    for (let i = 0; i < files.length; i++) {
      try { await one(files[i], i, files.length); } catch (e) { failed.push(files[i]); toast(`⚠️ ${files[i].name}: ${e.message || 'помилка'}`); }
    }
    setBusy(false); setProg('');
    const ok = files.length - failed.length;
    if (!failed.length) { toast(ok > 1 ? `✅ Збережено документів: ${ok}` : '✅ Документ збережено'); return onClose(true); }
    onRefresh?.(); setFiles(failed);
    setErr(`Не вдалося зберегти ${failed.length} з ${ok + failed.length}: ${failed.map((x) => x.name).join(', ')}. Спробуйте ще раз.`);
  };

  return (
    <div className="ov" style={{ background: 'var(--bg)', overflow: 'auto' }}>
      <h1>Нові документи</h1>
      <input type="file" multiple accept="image/*,application/pdf" onChange={(e) => setFiles(Array.from(e.target.files))} />
      {files.length > 0 && <div className="mut" style={{ marginBottom: 8 }}>Обрано файлів: {files.length}{files.length > 1 && ' (кожен стане окремим документом)'}</div>}
      <input placeholder={files.length > 1 ? 'Назву для кожного визначить ШІ' : 'Назва (напр. Загальний аналіз крові)'} disabled={files.length > 1} value={title} onChange={(e) => setTitle(e.target.value)} />
      <select value={category} onChange={(e) => setCat(e.target.value)}><option value="Авто">🤖 Визначити автоматично</option>{CATS.map((c) => <option key={c}>{c}</option>)}</select>
      <div className="mut">Дата документа (якщо порожньо, ШІ визначить сам)</div>
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <div className="mut">Нагадати (необов’язково, напр. повторний візит)</div>
      <input type="date" value={remind} onChange={(e) => setRemind(e.target.value)} />
      <label className="mut"><input type="checkbox" style={{ width: 'auto', marginRight: 8 }} checked={ocrOn} onChange={(e) => setOcrOn(e.target.checked)} />Розпізнати на пристрої й проаналізувати (Gemini, без особистих даних)</label>
      <label className="mut"><input type="checkbox" style={{ width: 'auto', marginRight: 8 }} checked={preview} onChange={(e) => setPreview(e.target.checked)} />Показати текст перед відправкою в Google (для кожного файлу)</label>
      {err && <p className="err">{err}</p>}
      <button disabled={busy} onClick={save}>{busy ? (prog || 'Завантаження…') : files.length > 1 ? `Зберегти ${files.length} файлів` : 'Зберегти'}</button>
      <button className="g" disabled={busy} onClick={() => onClose(false)}>Скасувати</button>
    </div>);
}
