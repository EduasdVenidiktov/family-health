export const MEALS = ['до їжі', 'під час їжі', 'після їжі', 'неважливо'];
const norm = (x) => (x || '').toLowerCase().replace(/[^a-zа-яіїєґ0-9]+/g, ' ').trim();
export const sameSub = (a, b) => { a = norm(a); b = norm(b); return !!a && !!b && (a === b || a.includes(b) || b.includes(a)); };

export function doseMg(t) {
  const m = /([\d.,]+)\s*(мкг|mcg|мг|mg|г|g|мл|ml|ме|iu|од)/i.exec(t || '');
  if (!m) return null;
  let v = parseFloat(m[1].replace(',', '.')), u = m[2].toLowerCase();
  if (u === 'мкг' || u === 'mcg') { v /= 1000; u = 'мг'; } else if (u === 'г' || u === 'g') { v *= 1000; u = 'мг'; }
  else if (u === 'mg') u = 'мг'; else if (u === 'ml') u = 'мл'; else if (u === 'iu') u = 'ме';
  return Number.isFinite(v) ? { v, u } : null;
}

export function leftText(m, now = new Date()) {
  if (m.lifelong) return 'пожиттєво';
  if (!m.days || !m.start_date) return 'строк не вказано';
  const end = new Date(m.start_date); end.setDate(end.getDate() + m.days);
  const left = Math.ceil((end - now) / 86400000);
  return left < 0 ? 'курс завершено' : `залишилось ${left} дн.`;
}
export const medLine = (m) => [m.dose, m.per_day && `${m.per_day}×/день`, m.times && m.times.replace(/,/g, ', '), m.meal, leftText(m)].filter(Boolean).join(' · ');

export function compareMeds(rx, own) {
  const res = [], used = new Set();
  rx.forEach((r) => {
    const o = own.find((x) => !used.has(x.id) && sameSub(x.substance || x.name, r.substance || r.name));
    if (!o) return res.push({ s: 'miss', r });
    used.add(o.id);
    const d = [], dr = doseMg(r.dose), d0 = doseMg(o.dose);
    if (dr && d0 && dr.u === d0.u && Math.abs(dr.v - d0.v) > dr.v * 0.01) d.push(`доза: призначено ${r.dose}, у вас ${o.dose} (${d0.v > dr.v ? 'більше' : 'менше'} за призначене)`);
    if (r.per_day && o.per_day && r.per_day !== o.per_day) d.push(`прийомів на день: призначено ${r.per_day}, у вас ${o.per_day}`);
    if (r.meal && o.meal && r.meal !== 'неважливо' && o.meal !== 'неважливо' && r.meal !== o.meal) d.push(`прийом їжі: призначено «${r.meal}», у вас «${o.meal}»`);
    if (r.days && o.lifelong) d.push(`тривалість: призначено ${r.days} дн., у вас пожиттєво`);
    else if (r.days && o.days && r.days !== o.days) d.push(`тривалість: призначено ${r.days} дн., у вас ${o.days} дн.`);
    res.push({ s: d.length ? 'diff' : 'ok', r, o, diffs: d });
  });
  own.filter((x) => !used.has(x.id)).forEach((o) => res.push({ s: 'extra', o }));
  return res;
}
