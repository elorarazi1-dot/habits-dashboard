'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const dns = require('dns');
try { dns.setDefaultResultOrder('ipv4first'); } catch {}
const demoSnapshot = require('./demo-data');
const family = require('./family');
const homeDraft = require('./home-draft');
const calendar = require('./calendar');

const PORT = process.env.PORT || 3000;
const TOKEN = process.env.NOTION_TOKEN || '';
const DAYS_DS = process.env.DAYS_DS || '42a0a0f3-96d9-8177-aa44-000bcfb3f529';
const GOALS_DS = process.env.GOALS_DS || '42a0a0f3-96d9-81bd-a264-000b03a3c8f6';
const TASKS_DS = process.env.TASKS_DS || '42b0a0f3-96d9-819e-a001-000b7fb745d2';
const EVENTS_DS = process.env.EVENTS_DS || '42b0a0f3-96d9-8158-8c0b-000b0f630eb4';
const BODY_DS = process.env.BODY_DS || '4320a0f3-96d9-81a1-99ce-000b9ac2917f'; // «מדדי גוף»
const WHOOP_DS = process.env.WHOOP_DS || '43c0a0f3-96d9-8112-89f5-000b3c3bf72c'; // «מדדי Whoop»
const TZ = 'Asia/Jerusalem';
const DEMO = !TOKEN;

// key -> Notion property name
const PROPS = {
  strength: '💪 אימון כוח ומדרגות',
  sauna: '🧖 סאונה',
  water: '💧 2.5 ליטר מים',
  protein: '🥩 120 גרם חלבון',
  steps: '👣 10,000 צעדים',
  omega: '💊 אומגה 3',
  creatine: '💊 קריאטין',
  magnesium: '💊 מגנזיום',
  lionsmane: '💊 רעמת אריה',
};
// items that count toward the daily completion % and the streak (all 9 existing items)
const DAILY = ['strength', 'sauna', 'water', 'protein', 'steps', 'omega', 'creatine', 'magnesium', 'lionsmane'];
const STREAK_MIN = 0.8;
const STRENGTH_WEEK_CAP = 3; // Sunday–Saturday; unchecking today is always allowed
const DATE_PROP = 'תאריך';
const DOW_PROP = 'יום בשבוע';
const IMG_PROP = 'תמונת היום';

// ---------- date helpers (Asia/Jerusalem) ----------
function todayISO() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function dow(iso) { return new Date(iso + 'T12:00:00Z').getUTCDay(); } // 0=Sunday
function weekStart(iso) { return addDays(iso, -dow(iso)); }
const HE_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

// ---------- Notion (serialized + short cache to avoid 429s) ----------
const notionCache = new Map();
const NOTION_TTL_MS = 45 * 1000;
let notionChain = Promise.resolve();
function cacheGet(key) {
  const hit = notionCache.get(key);
  if (hit && Date.now() - hit.at < NOTION_TTL_MS) return hit.data;
  return null;
}
function cacheSet(key, data) { notionCache.set(key, { at: Date.now(), data }); }
function bustNotionCache() { notionCache.clear(); }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
async function notion(method, url, body) {
  const run = async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const r = await fetch('https://api.notion.com' + url, {
        method,
        headers: {
          Authorization: 'Bearer ' + TOKEN,
          'Notion-Version': '2025-09-03',
          'Content-Type': 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 429) {
        const wait = Math.min(8000, 400 * Math.pow(2, attempt));
        await sleep(wait);
        continue;
      }
      if (!r.ok) { const e = new Error(j.message || 'Notion error'); e.status = r.status; throw e; }
      return j;
    }
    const e = new Error('You have been rate limited'); e.status = 429; throw e;
  };
  const pending = notionChain.then(run, run);
  notionChain = pending.catch(() => {});
  return pending;
}
async function queryAll(ds, body) {
  const key = 'q:' + ds + ':' + JSON.stringify(body || {});
  const cached = cacheGet(key);
  if (cached) return cached;
  let out = [], cursor;
  do {
    const j = await notion('POST', `/v1/data_sources/${ds}/query`, { ...body, page_size: 100, start_cursor: cursor });
    out = out.concat(j.results);
    cursor = j.has_more ? j.next_cursor : undefined;
  } while (cursor);
  cacheSet(key, out);
  return out;
}
function fileUrl(f) {
  if (!f) return null;
  return f.type === 'file' ? f.file.url : f.type === 'external' ? f.external.url : null;
}
function mapDay(page) {
  const p = page.properties;
  const checks = {};
  for (const [k, name] of Object.entries(PROPS)) checks[k] = !!(p[name] && p[name].checkbox);
  const files = (p[IMG_PROP] && p[IMG_PROP].files) || [];
  const img = fileUrl(files[0]) || fileUrl(page.cover);
  return { id: page.id, date: p[DATE_PROP].date && p[DATE_PROP].date.start.slice(0, 10), checks, image: img || null };
}
async function getDays(from, to) {
  if (DEMO) return demoDays(from, to);
  const pages = await queryAll(DAYS_DS, {
    filter: { and: [
      { property: DATE_PROP, date: { on_or_after: from } },
      { property: DATE_PROP, date: { on_or_before: to } },
    ] },
    sorts: [{ property: DATE_PROP, direction: 'ascending' }],
  });
  return pages.map(mapDay).filter(d => d.date);
}

// ---------- demo mode (in-memory) ----------
const demoState = {};
function demoDays(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (d < '2026-11-29' || d > '2026-12-31') continue;
    const base = { ...Object.fromEntries(Object.keys(PROPS).map(k => [k, false])), ...(demoSnapshot[d] || {}) };
    out.push({ id: 'demo-' + d, date: d, checks: { ...base, ...(demoState[d] || {}) }, image: null });
  }
  return out;
}

// ---------- API ----------
function summarize(days) {
  const c = k => days.filter(d => d.checks[k]).length;
  return Object.fromEntries(Object.keys(PROPS).map(k => [k, c(k)]));
}
async function apiWeek(offset) {
  const today = todayISO();
  const start = addDays(weekStart(today), offset * 7);
  const end = addDays(start, 6);
  const found = await getDays(start, end);
  const byDate = Object.fromEntries(found.map(d => [d.date, d]));
  const days = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(start, i);
    days.push({ ...(byDate[date] || { id: null, checks: Object.fromEntries(Object.keys(PROPS).map(k => [k, false])), image: null }), date, name: HE_DAYS[i], isToday: date === today });
  }
  const out = { start, end, today, days, summary: summarize(days), demo: DEMO };
  if (offset === 0) {
    // daily scores for the 60 days before this week, so the client can compute the streak live
    const prior = await getDays(addDays(start, -60), addDays(start, -1));
    out.prior = Object.fromEntries(prior.map(d => [d.date, DAILY.filter(k => d.checks[k]).length]));
  }
  return out;
}
function localDateParts(iso) {
  if (!iso) return { date: null, time: '' };
  if (iso.length <= 10) return { date: iso.slice(0, 10), time: '' };
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return { date, time };
}
function mapScheduleEvent(pg) {
  const d = pg.properties['מועד'] && pg.properties['מועד'].date;
  if (!d || !d.start) return null;
  const s = localDateParts(d.start);
  const e = d.end ? localDateParts(d.end) : null;
  const area = pg.properties['תחום'] && pg.properties['תחום'].select ? pg.properties['תחום'].select.name : null;
  const title = (pg.properties['אירוע'].title || []).map(t => t.plain_text).join('').trim();
  if (!title || !s.date) return null;
  return {
    id: pg.id,
    date: s.date,
    endDate: e && e.date && e.date !== s.date ? e.date : null,
    time: s.time,
    title,
    area,
  };
}
async function loadFamilyEvents() {
  if (DEMO) {
    return {
      eventsShared: true,
      events: JSON.parse(fs.readFileSync(path.join(__dirname, 'demo-family.json'), 'utf8'))
        .map((e, i) => ({ id: 'demo-e' + i, date: e.date, endDate: e.endDate || null, time: e.time || '', title: e.title, area: 'משפחה' })),
    };
  }
  let eventsShared = true;
  const pages = await queryAll(EVENTS_DS, { filter: { property: 'תחום', select: { equals: 'משפחה' } } })
    .catch(e => { if (/object_not_found|Could not find/i.test(e.message)) { eventsShared = false; return []; } throw e; });
  const events = pages.filter(pg => {
    const a = pg.properties['תחום'];
    return a && a.select && a.select.name === 'משפחה';
  }).map(mapScheduleEvent).filter(Boolean);
  return { events, eventsShared };
}
function parseGoalDate(p) {
  const d = p['תאריך יעד'] && p['תאריך יעד'].date;
  return d && d.start ? d.start.slice(0, 10) : null;
}
function sortGoals(goals) {
  const areaRank = { 'משפחה': 1, 'בריאות': 2, 'הכנסה': 3, 'התפתחות': 4 };
  return [...goals].sort((a, b) => {
    const ar = (areaRank[a.area] || 9) - (areaRank[b.area] || 9);
    if (ar) return ar;
    const ao = a.order, bo = b.order;
    if (ao != null && bo != null && ao !== bo) return ao - bo;
    if (ao != null && bo == null) {
      // Place unordered FL!P items just after the numbered FL!P close goal.
      if (/FL!P/.test(b.title) && ao <= 305) return -1;
      if (/FL!P/.test(b.title) && ao > 305) return 1;
      return -1;
    }
    if (ao == null && bo != null) {
      if (/FL!P/.test(a.title) && bo <= 305) return 1;
      if (/FL!P/.test(a.title) && bo > 305) return -1;
      return 1;
    }
    const ad = a.targetDate || '9999', bd = b.targetDate || '9999';
    if (ad !== bd) return ad.localeCompare(bd);
    return String(a.title).localeCompare(String(b.title), 'he');
  });
}
async function apiMonth(ym) {
  const today = todayISO();
  if (ym && !/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) ym = undefined;
  const [{ events, eventsShared }, goalsPayload] = await Promise.all([
    loadFamilyEvents(),
    apiGoals().catch(() => ({ goals: [] })),
  ]);
  const month = calendar.buildMonth({ events, goals: goalsPayload.goals || [], today, ym });
  return { ...month, demo: DEMO, eventsShared };
}
async function apiGoals() {
  if (DEMO) return { demo: true, source: 'default', goals: sortGoals(DEMO_GOALS) };
  const pages = await queryAll(GOALS_DS, { sorts: [{ property: 'סדר', direction: 'ascending' }] });
  const goals = pages.map(pg => {
    const p = pg.properties;
    const txt = x => (x && x.rich_text ? x.rich_text.map(t => t.plain_text).join('') : '');
    return {
      title: (p['מטרה'].title || []).map(t => t.plain_text).join(''),
      area: p['תחום'].select && p['תחום'].select.name,
      sub: p['תת-תחום'].select && p['תת-תחום'].select.name,
      status: p['סטטוס'].select && p['סטטוס'].select.name,
      target: txt(p['יעד']),
      targetNum: p['יעד מספרי'] ? p['יעד מספרי'].number : null,
      current: p['ערך נוכחי'] ? p['ערך נוכחי'].number : null,
      order: p['סדר'] ? p['סדר'].number : null,
      targetDate: parseGoalDate(p),
    };
  });
  const sorted = sortGoals(goals);
  // the canonical measurable list is the full one; use Notion only if it is at least as complete
  if (sorted.length < DEMO_GOALS.length) return { demo: false, source: 'default', goals: sortGoals(DEMO_GOALS), notionCount: sorted.length };
  return { demo: false, source: 'notion', goals: sorted };
}
async function apiToggle(body) {
  const { id, key, value, date } = body;
  if (!PROPS[key] || typeof value !== 'boolean') { const e = new Error('bad request'); e.status = 400; throw e; }
  const today = todayISO();
  if (date && date !== today) { const e = new Error('אפשר לעדכן רק את ההרגלים של היום'); e.status = 403; throw e; }
  if (key === 'strength' && value === true) {
    const start = weekStart(today);
    const weekDays = await getDays(start, addDays(start, 6));
    const todayOn = weekDays.some(d => d.date === today && d.checks.strength);
    const others = weekDays.filter(d => d.date !== today && d.checks.strength).length;
    if (!todayOn && others >= STRENGTH_WEEK_CAP) {
      const e = new Error('אפשר עד 3 אימוני כוח בשבוע');
      e.status = 403; e.code = 'strength_capped'; throw e;
    }
  }
  if (DEMO) { (demoState[today] = demoState[today] || {})[key] = value; return { ok: true, demo: true }; }
  if (!/^[0-9a-f-]{32,36}$/i.test(id || '')) { const e = new Error('bad id'); e.status = 400; throw e; }
  const page = await notion('GET', `/v1/pages/${id}`);
  const start = page.properties[DATE_PROP] && page.properties[DATE_PROP].date && page.properties[DATE_PROP].date.start;
  if (!start || start.slice(0, 10) !== today) { const e = new Error('אפשר לעדכן רק את ההרגלים של היום'); e.status = 403; throw e; }
  await notion('PATCH', `/v1/pages/${id}`, { properties: { [PROPS[key]]: { checkbox: value } } });
  bustNotionCache();
  return { ok: true };
}

// ---------- tasks & schedule (Notion DBs «משימות» and «לו״ז», demo fallback) ----------
const demoTasks = [
  { id: 'demo-t0', title: 'לשלוח מסמכים לרואה החשבון', done: false, carriedDaysAgo: 2 },
  { id: 'demo-t1', title: 'לסגור הצעת מחיר ללקוח', done: true },
  { id: 'demo-t2', title: 'לתאם דייט בבית השבוע', done: false },
  { id: 'demo-t3', title: 'להכין נקודות לסיכום השבועי', done: false },
  { id: 'demo-t4', title: 'להזמין תור לבדיקות דם', done: false },
];
const demoEvents = [
  { id: 'demo-e1', title: 'תכנון הבוקר', time: '07:30' },
  { id: 'demo-e2', title: 'פגישת עבודה', time: '09:00' },
  { id: 'demo-e3', title: 'ארוחת צהריים', time: '13:00' },
  { id: 'demo-e4', title: 'הכנה לשינה', time: '21:30' },
];
function hhmm(startStr) {
  if (!startStr || startStr.length <= 10) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(startStr));
}
async function apiToday() {
  const today = todayISO();
  if (DEMO) return { demo: true, today, tasks: demoTasks.map(({ carriedDaysAgo, ...t }) => carriedDaysAgo ? { ...t, carriedFrom: addDays(today, -carriedDaysAgo) } : t), events: demoEvents, nextEvent: null };
  const [tp, ep] = await Promise.all([
    // today's tasks + open (unchecked) tasks from earlier days ("carried over")
    queryAll(TASKS_DS, { filter: { or: [
      { property: 'תאריך', date: { equals: today } },
      { and: [{ property: 'תאריך', date: { before: today } }, { property: 'בוצע', checkbox: { equals: false } }] },
    ] } }).catch(e => { if (/object_not_found|Could not find/i.test(e.message)) return null; throw e; }),
    queryAll(EVENTS_DS, { filter: { and: [{ property: 'מועד', date: { on_or_after: today } }, { property: 'מועד', date: { on_or_before: today } }] } }).catch(e => { if (/object_not_found|Could not find/i.test(e.message)) return null; throw e; }),
  ]);
  const tasks = (tp || []).map(pg => {
    const td = pg.properties['תאריך'] && pg.properties['תאריך'].date;
    const date = td && td.start ? td.start.slice(0, 10) : '';
    const t = {
      id: pg.id,
      title: (pg.properties['משימה'].title || []).map(t => t.plain_text).join(''),
      done: !!pg.properties['בוצע'].checkbox,
    };
    if (date && date < today) t.carriedFrom = date;
    return t;
  }).filter(t => t.title && (!t.carriedFrom || !t.done))
    .sort((a, b) => (a.carriedFrom && b.carriedFrom) ? a.carriedFrom.localeCompare(b.carriedFrom) : a.carriedFrom ? -1 : b.carriedFrom ? 1 : 0);
  const events = (ep || []).map(pg => {
    const d = pg.properties['מועד'].date;
    return { id: pg.id, title: (pg.properties['אירוע'].title || []).map(t => t.plain_text).join(''), time: hhmm(d && d.start), start: d && d.start };
  }).filter(e => e.title).sort((a, b) => String(a.start).localeCompare(String(b.start)));
  let nextEvent = null;
  if (!events.length && ep !== null) {
    const upcoming = await queryAll(EVENTS_DS, {
      filter: { property: 'מועד', date: { on_or_after: today } },
      sorts: [{ property: 'מועד', direction: 'ascending' }],
    }).catch(() => []);
    const mapped = upcoming.map(mapScheduleEvent).filter(Boolean)
      .filter(e => e.date > today || (e.date === today && e.time))
      .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
    nextEvent = mapped[0] || null;
  }
  return { demo: false, today, tasks, events, nextEvent, tasksShared: tp !== null, eventsShared: ep !== null };
}
async function apiTaskAdd(body) {
  const title = String(body.title || '').trim().slice(0, 200);
  if (!title) { const e = new Error('חסר שם למשימה'); e.status = 400; throw e; }
  if (DEMO) { const t = { id: 'demo-t' + Date.now(), title, done: false }; demoTasks.push(t); return t; }
  const pg = await notion('POST', '/v1/pages', {
    parent: { type: 'data_source_id', data_source_id: TASKS_DS },
    properties: { 'משימה': { title: [{ text: { content: title } }] }, 'תאריך': { date: { start: todayISO() } } },
  });
  bustNotionCache();
  return { id: pg.id, title, done: false };
}
async function apiTaskToggle(body) {
  const { id, value } = body;
  if (typeof value !== 'boolean') { const e = new Error('bad request'); e.status = 400; throw e; }
  if (DEMO) { const t = demoTasks.find(x => x.id === id); if (t) t.done = value; return { ok: true, demo: true }; }
  if (!/^[0-9a-f-]{32,36}$/i.test(id || '')) { const e = new Error('bad id'); e.status = 400; throw e; }
  await notion('PATCH', `/v1/pages/${id}`, { properties: { 'בוצע': { checkbox: value } } });
  bustNotionCache();
  return { ok: true };
}

// ---------- family tab (read-only; לו״ז entries with תחום = משפחה only) ----------
async function apiFamily(ym) {
  const today = todayISO();
  if (ym && !/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) ym = undefined;
  const loaded = await loadFamilyEvents();
  const events = loaded.events;
  const eventsShared = loaded.eventsShared;
  let goals = family.DEFAULT_FAMILY_GOALS;
  if (!DEMO) {
    try {
      const g = await apiGoals();
      if (g.source === 'notion') goals = g.goals.filter(x => x.area === 'משפחה');
    } catch (e) { console.error('family goals:', e && e.message); }
  }
  return family.buildFamily({ events, goals, today, ym, eventsShared });
}

// ---------- body measurements «מדדי גוף» (upsert one row per date) ----------
const BODY_PROPS = { title: 'רשומה', date: 'תאריך', weight: 'משקל (ק״ג)', waist: 'היקף מותניים (ס״מ)', notes: 'הערות' };
const demoBody = [{ id: 'demo-b1', date: '2026-12-10', weight: 83, waist: null, notes: '' }];
function dmyTitle(iso) { return Number(iso.slice(8, 10)) + '.' + Number(iso.slice(5, 7)) + '.' + iso.slice(0, 4); }
function mapBody(pg) {
  const p = pg.properties, d = p[BODY_PROPS.date] && p[BODY_PROPS.date].date;
  const rt = x => (x && x.rich_text ? x.rich_text.map(t => t.plain_text).join('') : '');
  return { id: pg.id, date: d && d.start ? d.start.slice(0, 10) : null, weight: p[BODY_PROPS.weight] ? p[BODY_PROPS.weight].number : null, waist: p[BODY_PROPS.waist] ? p[BODY_PROPS.waist].number : null, notes: rt(p[BODY_PROPS.notes]) };
}
async function apiBody() {
  const today = todayISO();
  if (DEMO) return { demo: true, today, shared: true, entries: [...demoBody].sort((a, b) => a.date.localeCompare(b.date)) };
  try {
    const pages = await queryAll(BODY_DS, { sorts: [{ property: BODY_PROPS.date, direction: 'ascending' }] });
    return { demo: false, today, shared: true, entries: pages.map(mapBody).filter(e => e.date).sort((a, b) => a.date.localeCompare(b.date)) };
  } catch (e) {
    if (/object_not_found|Could not find/i.test(e.message)) {
      return { demo: false, today, shared: false, reason: 'not_shared', entries: [] };
    }
    throw e;
  }
}
function numOrNull(v, lo, hi, label) {
  if (v === undefined || v === null || v === '') return undefined; // not provided
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) { const e = new Error(label + ' לא תקין'); e.status = 400; throw e; }
  return Math.round(n * 10) / 10;
}
async function apiBodyLog(body) {
  const today = todayISO();
  const date = body.date ? String(body.date) : today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date !== today) { const e = new Error('אפשר לרשום מדדים רק להיום'); e.status = 403; throw e; }
  const weight = numOrNull(body.weight, 20, 300, 'משקל');
  const waist = numOrNull(body.waist, 30, 250, 'היקף מותניים');
  const notes = body.notes === undefined || body.notes === null ? undefined : String(body.notes).trim().slice(0, 500);
  if (weight === undefined && waist === undefined && notes === undefined) { const e = new Error('חסר משקל או היקף'); e.status = 400; throw e; }
  if (weight === undefined && waist === undefined && notes === '') { const e = new Error('חסר משקל או היקף'); e.status = 400; throw e; }
  if (DEMO) {
    let r = demoBody.find(x => x.date === date);
    if (!r) { r = { id: 'demo-b' + Date.now(), date, weight: null, waist: null, notes: '' }; demoBody.push(r); }
    if (weight !== undefined) r.weight = weight;
    if (waist !== undefined) r.waist = waist;
    if (notes !== undefined) r.notes = notes;
    return { ok: true, demo: true, entry: r };
  }
  const found = await queryAll(BODY_DS, { filter: { property: BODY_PROPS.date, date: { equals: date } } });
  const props = {};
  if (weight !== undefined) props[BODY_PROPS.weight] = { number: weight };
  if (waist !== undefined) props[BODY_PROPS.waist] = { number: waist };
  if (notes !== undefined) props[BODY_PROPS.notes] = { rich_text: notes ? [{ text: { content: notes } }] : [] };
  let pg;
  if (found.length) {
    pg = await notion('PATCH', `/v1/pages/${found[0].id}`, { properties: props });
  } else {
    pg = await notion('POST', '/v1/pages', {
      parent: { type: 'data_source_id', data_source_id: BODY_DS },
      properties: { [BODY_PROPS.title]: { title: [{ text: { content: dmyTitle(date) } }] }, [BODY_PROPS.date]: { date: { start: date } }, ...props },
    });
  }
  bustNotionCache();
  return { ok: true, updated: found.length > 0, entry: mapBody(pg) };
}

// ---------- Whoop metrics «מדדי Whoop» (read-only) ----------
const WHOOP_PROPS = {
  title: 'רשומה', date: 'תאריך', recovery: 'התאוששות (%)', sleep: 'שינה נטו (שעות)',
  bedtime: 'שעת הירדמות', efficiency: 'יעילות שינה (%)', strain: 'מאמץ יומי (Strain)',
  rhr: 'דופק מנוחה', hrv: 'HRV (ms)', workouts: 'אימונים', sauna: 'סאונה', strength: 'אימון כוח',
};
const demoWhoop = [
  { date: '2026-12-20', recovery: 43, sleep: 5.37, bedtime: '10:26', efficiency: 60.8, strain: 1.5, rhr: 66, hrv: 41.4, workouts: '', sauna: false, strength: false },
  { date: '2026-12-19', recovery: 11, sleep: 6.56, bedtime: '01:05', efficiency: 94.8, strain: 5.1, rhr: 84, hrv: 10.3, workouts: '', sauna: false, strength: false },
  { date: '2026-12-18', recovery: 33, sleep: 6.12, bedtime: '01:10', efficiency: 97.3, strain: 12.5, rhr: 74, hrv: 22.4, workouts: 'yoga (60m), sauna (14m)', sauna: true, strength: false },
  { date: '2026-12-17', recovery: 50, sleep: 6.65, bedtime: '00:11', efficiency: 96.8, strain: 11.2, rhr: 68, hrv: 29.8, workouts: 'yoga (60m)', sauna: false, strength: false },
  { date: '2026-12-16', recovery: 16, sleep: 5.78, bedtime: '01:04', efficiency: 94.9, strain: 13.8, rhr: 78, hrv: 17.7, workouts: 'yoga (60m), sauna (15m)', sauna: true, strength: false },
  { date: '2026-12-15', recovery: 38, sleep: 6.68, bedtime: '23:54', efficiency: 96, strain: 12.9, rhr: 74, hrv: 27.5, workouts: 'yoga (60m), sauna (10m), activity (16m)', sauna: true, strength: false },
  { date: '2026-12-14', recovery: 41, sleep: 4.83, bedtime: '22:42', efficiency: 96.2, strain: 6.6, rhr: 68, hrv: 33.9, workouts: '', sauna: false, strength: false },
  { date: '2026-12-13', recovery: 50, sleep: 6.51, bedtime: '23:05', efficiency: 96.2, strain: 2.3, rhr: 64, hrv: 36.7, workouts: '', sauna: false, strength: false },
  { date: '2026-12-12', recovery: 63, sleep: 6.29, bedtime: '23:53', efficiency: 84, strain: 7.6, rhr: 60, hrv: 48.4, workouts: 'powerlifting (23m)', sauna: false, strength: true },
  { date: '2026-12-11', recovery: 16, sleep: 5.56, bedtime: '23:58', efficiency: 96.9, strain: 5.6, rhr: 78, hrv: 17.6, workouts: '', sauna: false, strength: false },
];
function notionText(x) {
  if (!x) return '';
  if (Array.isArray(x.rich_text)) return x.rich_text.map(t => t.plain_text).join('');
  if (Array.isArray(x.title)) return x.title.map(t => t.plain_text).join('');
  if (typeof x.plain_text === 'string') return x.plain_text;
  return '';
}
function mapWhoop(pg) {
  const p = pg.properties || {};
  const d = p[WHOOP_PROPS.date] && p[WHOOP_PROPS.date].date;
  const num = name => (p[name] && p[name].number != null ? p[name].number : null);
  return {
    id: pg.id,
    date: d && d.start ? d.start.slice(0, 10) : null,
    title: notionText(p[WHOOP_PROPS.title]),
    recovery: num(WHOOP_PROPS.recovery),
    sleep: num(WHOOP_PROPS.sleep),
    bedtime: notionText(p[WHOOP_PROPS.bedtime]),
    efficiency: num(WHOOP_PROPS.efficiency),
    strain: num(WHOOP_PROPS.strain),
    rhr: num(WHOOP_PROPS.rhr),
    hrv: num(WHOOP_PROPS.hrv),
    workouts: notionText(p[WHOOP_PROPS.workouts]),
    sauna: !!(p[WHOOP_PROPS.sauna] && p[WHOOP_PROPS.sauna].checkbox),
    strength: !!(p[WHOOP_PROPS.strength] && p[WHOOP_PROPS.strength].checkbox),
  };
}
function whoopPayload(entries, extra) {
  const list = entries.filter(e => e.date).sort((a, b) => b.date.localeCompare(a.date));
  return { today: todayISO(), entries: list, latest: list[0] || null, ...extra };
}
async function apiWhoop() {
  if (DEMO) return whoopPayload(demoWhoop.map((e, i) => ({ id: 'demo-w' + i, title: dmyTitle(e.date), ...e })), { demo: true, shared: true });
  try {
    const pages = await queryAll(WHOOP_DS, { sorts: [{ property: WHOOP_PROPS.date, direction: 'descending' }] });
    return whoopPayload(pages.map(mapWhoop), { demo: false, shared: true });
  } catch (e) {
    const notShared = /object_not_found|Could not find/i.test(e.message);
    console.error('whoop:', e && e.message);
    return whoopPayload([], {
      demo: false,
      shared: notShared ? false : true,
      reason: notShared ? 'not_shared' : 'error',
      error: notShared
        ? 'מסד «מדדי Whoop» עדיין לא שותף עם החיבור Dashboard.'
        : 'לא הצלחנו לטעון את מדדי Whoop כרגע.',
    });
  }
}

let weatherCache = { at: 0, data: null };
const WUA = 'habits-dashboard/1.0 (+https://elor-habits-dashboard.onrender.com)';
const WCODE_HE = [[0,'שמיים בהירים'],[1,'בהיר ברובו'],[2,'מעונן חלקית'],[3,'מעונן'],[45,'ערפל'],[48,'ערפל'],[51,'טפטוף'],[53,'טפטוף'],[55,'טפטוף'],[56,'טפטוף'],[57,'טפטוף'],[61,'גשם'],[63,'גשם'],[65,'גשם'],[66,'גשם קפוא'],[67,'גשם קפוא'],[71,'שלג'],[73,'שלג'],[75,'שלג'],[77,'שלג'],[80,'ממטרים'],[81,'ממטרים'],[82,'ממטרים'],[85,'שלג'],[86,'שלג'],[95,'סופת רעמים'],[96,'סופת רעמים'],[99,'סופת רעמים']];
function wordForCode(code) {
  const hit = WCODE_HE.find(([c]) => c === code);
  return hit ? hit[1] : 'מזג אוויר';
}
function wordFromText(desc) {
  const d = String(desc || '').toLowerCase();
  if (/thunder|ברק/.test(d)) return 'סופת רעמים';
  if (/snow|sleet|שלג/.test(d)) return 'שלג';
  if (/drizzle|טפטוף/.test(d)) return 'טפטוף';
  if (/shower|rain|גשם/.test(d)) return 'גשם';
  if (/fog|mist|ערפל/.test(d)) return 'ערפל';
  if (/overcast|cloudy|מעונן/.test(d) && /partly|חלק/.test(d)) return 'מעונן חלקית';
  if (/overcast|cloudy|מעונן/.test(d)) return 'מעונן';
  if (/clear|sunny|בהיר/.test(d)) return 'שמיים בהירים';
  return 'מזג אוויר';
}
async function fetchOpenMeteo() {
  const url = 'https://api.open-meteo.com/v1/forecast?latitude=32.33&longitude=34.86&current=temperature_2m,weather_code&timezone=Asia%2FJerusalem';
  const r = await fetch(url, { headers: { 'User-Agent': WUA, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('open-meteo ' + r.status);
  const j = await r.json();
  if (!j.current || j.current.temperature_2m == null) throw new Error('open-meteo bad payload');
  const code = j.current.weather_code;
  return { temp: Math.round(j.current.temperature_2m), code, word: wordForCode(code) };
}
async function fetchWttr() {
  const r = await fetch('https://wttr.in/32.33,34.86?format=j1&lang=he', { headers: { 'User-Agent': WUA, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('wttr ' + r.status);
  const j = await r.json();
  const c = (j.current_condition && j.current_condition[0]) || {};
  if (c.temp_C == null) throw new Error('wttr bad payload');
  const desc = (c.lang_he && c.lang_he[0] && c.lang_he[0].value) || (c.weatherDesc && c.weatherDesc[0] && c.weatherDesc[0].value) || '';
  return { temp: Math.round(Number(c.temp_C)), code: null, word: wordFromText(desc) };
}
async function apiWeather() {
  if (weatherCache.data && Date.now() - weatherCache.at < 15 * 60 * 1000) return weatherCache.data;
  let lastErr;
  for (const fn of [fetchOpenMeteo, fetchWttr]) {
    try {
      const data = await fn();
      weatherCache = { at: Date.now(), data };
      return data;
    } catch (e) {
      lastErr = e;
      console.error('weather:', fn.name, e && e.message);
    }
  }
  throw lastErr || new Error('weather failed');
}
apiWeather().catch(() => {});

const DEMO_GOALS = JSON.parse(fs.readFileSync(path.join(__dirname, 'demo-goals.json'), 'utf8'));

// ---------- HTTP ----------
function send(res, code, obj, type = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(typeof obj === 'string' || Buffer.isBuffer(obj) ? obj : JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((ok, no) => { let b = ''; req.on('data', c => { b += c; if (b.length > 1e5) req.destroy(); }); req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch (e) { no(e); } }); });
}
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/health') return send(res, 200, 'ok', 'text/plain');
    if (u.pathname === '/api/week') return send(res, 200, await apiWeek(parseInt(u.searchParams.get('offset') || '0', 10) || 0));
    if (u.pathname === '/api/month' || u.pathname === '/api/calendar') return send(res, 200, await apiMonth(u.searchParams.get('ym')));
    if (u.pathname === '/api/weather') return send(res, 200, await apiWeather().catch(() => ({ temp: null, code: null })));
    if (u.pathname === '/api/goals') return send(res, 200, await apiGoals());
    if (u.pathname === '/api/family') return send(res, 200, await apiFamily(u.searchParams.get('ym')));
    if (u.pathname === '/family' || u.pathname === '/family/') return send(res, 200, fs.readFileSync(path.join(__dirname, 'public/family.html'), 'utf8'), 'text/html; charset=utf-8');
    if (u.pathname === '/api/body' && req.method === 'GET') return send(res, 200, await apiBody());
    if (u.pathname === '/api/body' && req.method === 'POST') return send(res, 200, await apiBodyLog(await readBody(req)));
    if (u.pathname === '/api/whoop' && req.method === 'GET') return send(res, 200, await apiWhoop());
    if (u.pathname === '/api/whoop') { const e = new Error('הנתונים לקריאה בלבד'); e.status = 405; throw e; }
    if (u.pathname === '/api/today') return send(res, 200, await apiToday());
    if (u.pathname === '/api/task' && req.method === 'POST') return send(res, 200, await apiTaskAdd(await readBody(req)));
    if (u.pathname === '/api/task/toggle' && req.method === 'POST') return send(res, 200, await apiTaskToggle(await readBody(req)));
    if (u.pathname === '/api/toggle' && req.method === 'POST') return send(res, 200, await apiToggle(await readBody(req)));
    if (u.pathname === '/api/home-draft') {
      const wo = parseInt(u.searchParams.get('w') || '0', 10) || 0;
      return send(res, 200, await homeDraft.apiHomeDraft({ DEMO, queryAll, EVENTS_DS, apiWeek, apiGoals, apiBody, apiFamily, todayISO }, wo));
    }
    if (u.pathname === '/home-draft' || u.pathname === '/home-draft/' || ((u.pathname === '/' || u.pathname === '/index.html') && u.searchParams.get('v') === 'home-draft')) {
      res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (u.pathname === '/' || u.pathname === '/index.html') {
      let html = fs.readFileSync(path.join(__dirname, 'public/index.html'), 'utf8');
      const w = weatherCache.data && weatherCache.data.temp != null ? weatherCache.data : null;
      html = html.replace('window.__WEATHER=null', 'window.__WEATHER=' + JSON.stringify(w));
      return send(res, 200, html, 'text/html; charset=utf-8');
    }
    const pub = path.join(__dirname, 'public');
    const rel = path.normalize(u.pathname).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
    const fp = path.join(pub, rel);
    if (rel && fp.startsWith(pub + path.sep) && fs.existsSync(fp) && fs.statSync(fp).isFile()) {
      const ext = path.extname(fp).toLowerCase();
      const types = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json' };
      return send(res, 200, fs.readFileSync(fp), types[ext] || 'application/octet-stream', { 'Cache-Control': /\.(css|js|html)$/.test(fp) ? 'no-cache' : 'public, max-age=86400' });
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    let msg = e.message || 'שגיאה';
    const notFound = /object_not_found|Could not find (data_source|page|database)/i.test(msg);
    if (notFound) {
      msg = 'החיבור לנושן פעיל, אבל הדפים עדיין לא שותפו עם החיבור Dashboard. צריך לשתף את «הלוח שלי» (כולל מסד «ימים») ואת מסד «מטרות».';
    }
    send(res, e.status && e.status < 600 ? e.status : 500, { error: msg, code: e.code || (notFound ? 'not_shared' : undefined) });
  }
});
server.listen(PORT, () => console.log(`habits dashboard on :${PORT} (${DEMO ? 'DEMO mode' : 'live Notion'})`));
