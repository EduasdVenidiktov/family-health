const esc = (t) => String(t).replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
const pad = (n) => String(n).padStart(2, '0');

export function buildIcs(rows, now = new Date()) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Medkartka//UK', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Прийом ліків', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H'];
  const stamp = now.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const today = now.toISOString().slice(0, 10);
  rows.forEach((m) => {
    const start = m.start_date || today;
    if (!m.lifelong && m.days) {
      const end = new Date(start); end.setDate(end.getDate() + m.days);
      if (end < now) return;
    }
    const label = m.show_names ? `💊 ${m.name}${m.dose ? ' ' + m.dose : ''}${m.pname ? ' (' + m.pname + ')' : ''}` : '💊 Прийом ліків';
    (m.times || '').split(',').filter(Boolean).forEach((t) => {
      const [h, mi] = t.split(':').map(Number);
      if (!(h >= 0 && h < 24 && mi >= 0 && mi < 60)) return;
      const e = new Date(Date.UTC(2000, 0, 1, h, mi) + 10 * 60000);
      const d0 = start.replace(/-/g, '');
      L.push('BEGIN:VEVENT', `UID:${m.id}-${pad(h)}${pad(mi)}@medkartka`, `DTSTAMP:${stamp}`,
        `DTSTART:${d0}T${pad(h)}${pad(mi)}00`, `DTEND:${d0}T${pad(e.getUTCHours())}${pad(e.getUTCMinutes())}00`,
        m.lifelong ? 'RRULE:FREQ=DAILY' : `RRULE:FREQ=DAILY;COUNT=${m.days || 30}`,
        `SUMMARY:${esc(label)}`);
      if (m.show_names && m.meal && m.meal !== 'неважливо') L.push(`DESCRIPTION:${esc(m.meal)}`);
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(label)}`, 'TRIGGER:PT0M', 'END:VALARM',
        'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc('Чи прийняли ліки? ' + label)}`, 'TRIGGER;RELATED=START:PT15M', 'END:VALARM', 'END:VEVENT');
    });
  });
  L.push('END:VCALENDAR');
  return L.join('\r\n') + '\r\n';
}
