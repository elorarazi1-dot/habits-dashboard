'use strict';
// Family tab / /family page: read-only data + goal progress from Notion current values.

const YEAR_START = '2026-08-27';
const YEAR_END = '2027-08-26';
const MONTHS_HE = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

const EVENT_RULES = [
  { id: 'planning', re: /תכנון|נעילת תאריכים/ },
  { id: 'couple-trip', re: /חופשה זוגית/ },
  { id: 'season-weekend', re: /סוף שבוע|סופ["״'׳]?ש|צימר/ },
  { id: 'family-trips', re: /חופשה משפחתית|קמפינג|בקתה|וילה/ },
  { id: 'home-dates', re: /דייט בבית|ערב זוגי בבית/ },
  { id: 'out-dates', re: /דייט בחוץ|קפה עם נוי|מסעדה/ },
];
const GOAL_RULES = [
  { id: 'home-dates', re: /דייט\S*\s+בבית/ },
  { id: 'out-dates', re: /דייט\S*\s+בחוץ/ },
  { id: 'couple-trip', re: /חופשה זוגית/ },
  { id: 'family-trips', re: /חופש\S*\s+משפחתי/ },
  { id: 'season-weekend', re: /סוף שבוע|סופ["״'׳]?ש/ },
  { id: 'planning', re: /תכנון/ },
];
const META = {
  'home-dates': { monthly: true, freq: 'חודשי', kind: 'date-home' },
  'out-dates': { monthly: true, freq: 'חודשי', kind: 'date-out' },
  'couple-trip': { freq: 'חד-פעמי', kind: 'date', minNights: 2 },
  'family-trips': { freq: 'חד-פעמי', kind: '' },
  'season-weekend': { freq: 'חודשי', kind: '', minNights: 1 },
  'planning': { freq: 'רבעוני', kind: '' },
};
const DEFAULT_FAMILY_GOALS = [
  { title: '2 דייטים בבית בכל חודש', sub: 'זוגיות', targetNum: 2, target: '2 בחודש', current: null },
  { title: '2 דייטים בחוץ בכל חודש', sub: 'זוגיות', targetNum: 2, target: '2 בחודש', current: null },
  { title: 'חופשה זוגית אחת בשנה של לפחות 2 לילות', sub: 'זוגיות', targetNum: 1, target: '1 בשנה, לפחות 2 לילות', current: null },
  { title: '2 חופשות משפחתיות גדולות בשנה', sub: 'חוויות', targetNum: 2, target: 'קמפינג בטבע + בקתה או וילה עם בריכה', current: null },
  { title: 'סוף שבוע משפחתי מחוץ לבית פעם בחודש', sub: 'חוויות', targetNum: 12, target: '12 בשנה', current: 4 },
  { title: 'תכנון ונעילת תאריכים פעם ברבעון', sub: 'חוויות', targetNum: 4, target: 'פעם ברבעון', current: null },
];

function addDays(iso, n) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function dayDiff(a, b) { return Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 86400000); }
function dow(iso) { return new Date(iso + 'T12:00:00Z').getUTCDay(); }
const dm = iso => Number(iso.slice(8, 10)) + '.' + Number(iso.slice(5, 7));

function classify(title) {
  const r = EVENT_RULES.find(x => x.re.test(title || ''));
  return r ? r.id : null;
}
function goalRule(title) {
  const r = GOAL_RULES.find(x => x.re.test(title || ''));
  return r ? r.id : null;
}
function qualifies(ruleId, ev) {
  const m = META[ruleId];
  if (!m || !m.minNights) return true;
  return dayDiff(ev.date, ev.endDate || ev.date) >= m.minNights;
}

function eventKind(title) {
  const id = classify(title);
  if (id && META[id] && META[id].kind) return META[id].kind;
  if (/חופשה|טיול|קמפינג|צימר|פסח|סוף שבוע|סופ["״'׳]?ש/.test(title || '')) return 'trip';
  return '';
}

function buildFamily({ events, goals, today, ym, eventsShared = true }) {
  const [y, m] = (ym || today.slice(0, 7)).split('-').map(Number);
  const first = `${y}-${String(m).padStart(2, '0')}-01`;
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const last = `${y}-${String(m).padStart(2, '0')}-${String(dim).padStart(2, '0')}`;
  const gridStart = addDays(first, -dow(first));
  const weeks = Math.ceil((dow(first) + dim) / 7);
  const gridEnd = addDays(gridStart, weeks * 7 - 1);

  const evs = events.map(e => ({ ...e, rule: classify(e.title), kind: eventKind(e.title) }))
    .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));

  const byDate = {};
  for (const e of evs) {
    const end = e.endDate && e.endDate > e.date ? e.endDate : e.date;
    const from = e.date > gridStart ? e.date : gridStart;
    const to = end < gridEnd ? end : gridEnd;
    for (let d = from, n = 0; d <= to && n < 62; d = addDays(d, 1), n++) {
      (byDate[d] = byDate[d] || []).push({
        time: d === e.date ? (e.time || '') : '',
        title: e.title,
        kind: e.kind,
        type: e.kind === 'date-home' || e.kind === 'date-out' || e.kind === 'date' ? 'date' : (e.kind === 'trip' ? 'trip' : 'family'),
        multi: end > e.date,
      });
    }
  }
  const days = [];
  for (let d = gridStart; d <= gridEnd; d = addDays(d, 1)) days.push({ date: d, events: byDate[d] || [] });

  const todayMonth = today.slice(0, 7);
  const counted = id => evs.filter(e => e.rule === id && qualifies(id, e) && e.date >= YEAR_START && e.date <= YEAR_END);
  const out = goals.map(g => {
    const id = goalRule(g.title);
    const meta = id ? META[id] : null;
    const tn = g.targetNum != null ? g.targetNum : null;
    const notionCurrent = g.current != null ? g.current : null;
    const base = {
      id: id || 'goal-' + (g.order || g.title),
      title: g.title,
      sub: g.sub || 'כללי',
      target: g.target || '',
      targetNum: tn,
      current: notionCurrent,
      targetDate: g.targetDate || YEAR_END,
    };
    if (!meta) {
      return { ...base, auto: false, freq: '', annualTarget: tn || 1, yearCurrent: notionCurrent != null ? notionCurrent : 0 };
    }
    const annualTarget = meta.monthly && tn && tn <= 4 ? tn * 12 : (tn || 1);
    const list = counted(id);
    const done = list.filter(e => e.date <= today);
    const planned = list.filter(e => e.date > today);
    const yearCurrent = notionCurrent != null ? notionCurrent : done.length;
    const r = { ...base, auto: true, freq: meta.freq, annualTarget, yearCurrent, planned: planned.length };
    if (meta.monthly) {
      r.monthTarget = tn && tn <= 4 ? tn : 1;
      r.monthCurrent = done.filter(e => e.date.slice(0, 7) === todayMonth).length;
      r.monthPlanned = list.filter(e => e.date > today && e.date.slice(0, 7) === todayMonth).length;
    }
    if (id === 'family-trips' && g.target) r.note = g.target;
    return r;
  });

  const upcoming = evs
    .filter(e => (e.endDate && e.endDate > e.date ? e.endDate : e.date) >= today)
    .slice(0, 10)
    .map(e => ({ date: e.date, endDate: e.endDate || null, time: e.time || '', title: e.title, kind: e.kind, type: e.kind === 'trip' ? 'trip' : (String(e.kind).startsWith('date') ? 'date' : 'family') }));

  return {
    today, yearStart: YEAR_START, yearEnd: YEAR_END, eventsShared,
    month: { year: y, month: m, label: `${MONTHS_HE[m - 1]} ${y}`, range: `${dm(first)} — ${dm(last)}` },
    weeks, days, goals: out, upcoming,
  };
}

module.exports = { buildFamily, classify, goalRule, qualifies, DEFAULT_FAMILY_GOALS, YEAR_START, YEAR_END };
