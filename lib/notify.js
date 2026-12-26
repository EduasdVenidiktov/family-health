export function buildMessages(rows) {
  const g = new Map();
  rows.forEach((r) => {
    const k = r.channel_id + '|' + r.hhmm;
    if (!g.has(k)) g.set(k, { kind: r.kind, address: r.address, show: r.show_names, hhmm: r.hhmm, items: [] });
    g.get(k).items.push(r);
  });
  return [...g.values()].map((x) => ({
    kind: x.kind, address: x.address, title: '💊 Час прийому ліків',
    text: x.show
      ? `${x.hhmm}\n` + x.items.map((r) => `• ${r.pname}: ${r.med_name}${r.dose ? ' ' + r.dose : ''}${r.meal && r.meal !== 'неважливо' ? ' (' + r.meal + ')' : ''}`).join('\n')
      : `Пора приймати ліки (${x.hhmm}). Відкрийте застосунок «Сімейна медкартка».`,
  }));
}

async function post(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${url.split('/')[2]}: ${r.status}`);
}
export const sendTelegram = (chat, text) => {
  if (!process.env.TG_BOT_TOKEN) throw new Error('Не задано TG_BOT_TOKEN');
  return post(`https://api.telegram.org/bot${process.env.TG_BOT_TOKEN}/sendMessage`, { chat_id: chat, text });
};
export const sendNtfy = (topic, title, message) => {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(topic)) throw new Error('Невірна тема ntfy');
  return post('https://ntfy.sh', { topic, title, message, priority: 4, tags: ['pill'] });
};
export async function sendEmail(to, subject, text) {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) throw new Error('Не задано GMAIL_USER / GMAIL_APP_PASSWORD');
  const nodemailer = (await import('nodemailer')).default;
  const tr = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD } });
  await tr.sendMail({ from: `Сімейна медкартка <${process.env.GMAIL_USER}>`, to, subject, text });
}
export function send(m) {
  if (m.kind === 'telegram') return sendTelegram(m.address, `${m.title}\n${m.text}`);
  if (m.kind === 'ntfy') return sendNtfy(m.address, m.title, m.text);
  if (m.kind === 'email') return sendEmail(m.address, m.title, m.text);
  throw new Error('Невідомий канал');
}
