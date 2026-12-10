'use strict';
// Draft home (?v=home-draft / /home-draft): read-only aggregate of existing Notion data.
// Does not change any Notion schema or data.
const fs = require('fs');
const path = require('path');
const family = require('./family');

const TZ = 'Asia/Jerusalem';
const HE_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

function localParts(iso) {
  // iso: 'YYYY-MM-DD' (date only) or full datetime
  if (!iso) return { date: null, time: '' };
  if (iso.length <= 10) return { date: iso, time: '' };
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return { date, time };
}
function addDays(iso, n) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function dow(iso) { return new Date(iso + 'T12:00:00Z').getUTCDay(); }

function mapEvent(pg) {
  const p = pg.properties || {};
  const d = p['מועד'] && p['מועד'].date;
  if (!d || !d.start) return null;
  const s = localParts(d.start);
  const e = d.end ? localParts(d.end) : null;
  const area = p['תחום'] && p['תחום'].select ? p['תחום'].select.name : null;
  const title = ((p['אירוע'] && p['אירוע'].title) || []).map(t => t.plain_text).join('').trim();
  if (!title) return null;
  return { id: pg.id, title, date: s.date, time: s.time, endDate: e && e.date && e.date !== s.date ? e.date : null, endTime: e ? e.time : '', area };
}

function weekDays(start, today, events) {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(start, i);
    const evs = events.filter(e => {
      const end = e.endDate && e.endDate > e.date ? e.endDate : e.date;
      return e.date <= date && end >= date;
    }).map(e => ({ title: e.title, time: e.date === date ? e.time : '', area: e.area, multiDay: !!(e.endDate && e.endDate > e.date), startDate: e.date, endDate: e.endDate }));
    out.push({ date, name: HE_DAYS[i], isToday: date === today, isPast: date < today, events: evs });
  }
  return out;
}

// deps: { DEMO, queryAll, EVENTS_DS, apiWeek, apiGoals, apiBody, todayISO }
async function apiHomeDraft(deps, weekOffset) {
  const today = deps.todayISO();
  const thisStart = addDays(today, -dow(today));
  const off = Number.isFinite(weekOffset) ? weekOffset : 0;
  const w1 = addDays(thisStart, off * 7);
  const w2 = addDays(w1, 7);
  const rangeEnd = addDays(w2, 6);

  let events = [], eventsShared = true;
  if (deps.DEMO) {
    events = JSON.parse(fs.readFileSync(path.join(__dirname, 'demo-family.json'), 'utf8'))
      .map((e, i) => ({ id: 'demo-' + i, title: e.title, date: e.date, time: e.time || '', endDate: e.endDate || null, area: 'משפחה' }));
  } else {
    try {
      const pages = await deps.queryAll(deps.EVENTS_DS, {});
      events = pages.map(mapEvent).filter(Boolean);
    } catch (e) {
      if (/object_not_found|Could not find/i.test(e.message)) eventsShared = false; else throw e;
    }
  }
  events.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));

  const [week, goalsAll, body, fam] = await Promise.all([
    deps.apiWeek(0).catch(e => ({ error: e.message })),
    deps.apiGoals().catch(e => ({ error: e.message, goals: [] })),
    deps.apiBody().then(b => ({ available: true, ...b })).catch(e => ({ available: false, reason: /object_not_found|Could not find|שותף/.test(e.message) ? 'not_shared' : 'error' })),
    deps.apiFamily().catch(e => ({ error: e.message })),
  ]);

  const famGoals = (fam && fam.goals) || [];
  const goals = (goalsAll.goals || []).map(g => {
    const fg = g.area === 'משפחה' ? famGoals.find(x => x.title === g.title) : null;
    return { ...g, familyProgress: fg ? { auto: fg.auto, annualTarget: fg.annualTarget, yearCurrent: fg.yearCurrent, monthTarget: fg.monthTarget, monthCurrent: fg.monthCurrent, monthPlanned: fg.monthPlanned, freq: fg.freq } : null };
  });

  return {
    today, demo: deps.DEMO, eventsShared,
    week: { start: w1, end: addDays(w1, 6), days: weekDays(w1, today, events) },
    nextWeek: { start: w2, end: rangeEnd, days: weekDays(w2, today, events) },
    eventsTotal: events.length,
    habits: week,
    body,
    goals,
    goalsSource: goalsAll.source || null,
  };
}

module.exports = { apiHomeDraft };
