'use strict';
// Family wall-calendar payload: לו״ז family events + goal deadlines. Read-only.

const holidays = require('./holidays');
const MONTHS_HE = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const ANNUAL_END = '2027-08-26';

function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function dow(iso) { return new Date(iso + 'T12:00:00Z').getUTCDay(); }
const dm = iso => Number(iso.slice(8, 10)) + '.' + Number(iso.slice(5, 7));

function classifyEvent(title) {
  const t = String(title || '');
  if (/דייט|נוי|זוגי/.test(t)) return 'date';
  if (/חופשה|טיול|קמפינג|צימר|פסח|סוף שבוע|סופ["״'׳]?ש|בקתה|וילה/.test(t)) return 'trip';
  return 'family';
}

function parseTargetDates(text) {
  const out = [];
  const re = /(\d{1,2})\.(\d{1,2})\.(\d{4})/g;
  let m;
  while ((m = re.exec(String(text || '')))) {
    const iso = `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
    if (!out.includes(iso)) out.push(iso);
  }
  return out;
}

function goalDeadlines(goals) {
  const items = [];
  for (const g of goals || []) {
    if (!g || g.status === 'הושלם') continue;
    const dates = new Set();
    if (g.targetDate) dates.add(g.targetDate);
    for (const d of parseTargetDates(g.target)) dates.add(d);
    for (const date of dates) {
      // Skip the shared annual window end unless the goal text itself names that day.
      if (date === ANNUAL_END && !parseTargetDates(g.target).includes(date) && g.targetDate === ANNUAL_END) continue;
      const short = String(g.title || '').replace(/^FL!P:\s*/, 'FL!P · ');
      items.push({
        id: 'goal-' + (g.order || short) + '-' + date,
        title: short,
        date,
        endDate: date,
        time: '',
        type: 'goal',
        area: g.area || '',
      });
    }
  }
  return items;
}

function eventItems(events) {
  return (events || []).filter(e => e && e.title && e.date).map((e, i) => {
    const end = e.endDate && e.endDate > e.date ? e.endDate : e.date;
    return {
      id: e.id || ('ev-' + i + '-' + e.date),
      title: e.title,
      date: e.date,
      endDate: end,
      time: e.time || '',
      type: classifyEvent(e.title),
      area: e.area || 'משפחה',
    };
  });
}

function overlaps(item, from, to) {
  const end = item.endDate && item.endDate > item.date ? item.endDate : item.date;
  return item.date <= to && end >= from;
}

function buildMonth({ events, goals, today, ym }) {
  const [y, m] = (ym || today.slice(0, 7)).split('-').map(Number);
  const first = `${y}-${String(m).padStart(2, '0')}-01`;
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const last = `${y}-${String(m).padStart(2, '0')}-${String(dim).padStart(2, '0')}`;
  const lead = dow(first);
  const gridStart = addDays(first, -lead);
  const weeks = Math.ceil((lead + dim) / 7);
  const gridEnd = addDays(gridStart, weeks * 7 - 1);

  const layer = holidays.itemsForRange(gridStart, gridEnd);
  const items = [...eventItems(events), ...goalDeadlines(goals), ...layer]
    .filter(it => overlaps(it, gridStart, gridEnd))
    .sort((a, b) => (a.date + (a.time || '') + a.title).localeCompare(b.date + (b.time || '') + b.title));

  const days = [];
  for (let d = gridStart; d <= gridEnd; d = addDays(d, 1)) {
    const dayItems = items.filter(it => overlaps(it, d, d)).map(it => ({
      id: it.id,
      title: it.title,
      time: it.date === d ? (it.time || '') : '',
      type: it.type,
      multi: !!(it.endDate && it.endDate > it.date),
      start: it.date === d,
      end: (it.endDate || it.date) === d,
    }));
    const marks = holidays.labelsOn(d);
    days.push({
      date: d,
      inMonth: d >= first && d <= last,
      today: d === today,
      holiday: marks.holiday,
      school: marks.school,
      items: dayItems,
    });
  }

  const upcoming = items
    .filter(it => (it.endDate || it.date) >= today)
    .slice(0, 12);

  return {
    today,
    ym: `${y}-${String(m).padStart(2, '0')}`,
    year: y,
    month: m,
    label: `${MONTHS_HE[m - 1]} ${y}`,
    range: `${dm(first)} — ${dm(last)}`,
    first, last, lead, weeks, gridStart, gridEnd,
    days,
    items,
    upcoming,
  };
}

module.exports = { buildMonth, classifyEvent, goalDeadlines, parseTargetDates, MONTHS_HE, ANNUAL_END };
