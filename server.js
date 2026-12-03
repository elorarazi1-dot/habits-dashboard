'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const demoSnapshot = require('./demo-data');

const PORT = process.env.PORT || 3000;
const TOKEN = process.env.NOTION_TOKEN || '';
const ACCESS_KEY = process.env.ACCESS_KEY || '';
const DAYS_DS = process.env.DAYS_DS || '42a0a0f3-96d9-8177-aa44-000bcfb3f529';
const GOALS_DS = process.env.GOALS_DS || '42a0a0f3-96d9-81bd-a264-000b03a3c8f6';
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

// ---------- Notion ----------
async function notion(method, url, body) {
  const r = await fetch('https://api.notion.com' + url, {
    method,
    headers: {
      Authorization: 'Bearer ' + TOKEN,
      'Notion-Version': '2025-09-03',
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json();
  if (!r.ok) { const e = new Error(j.message || 'Notion error'); e.status = r.status; throw e; }
  return j;
}
async function queryAll(ds, body) {
  let out = [], cursor;
  do {
    const j = await notion('POST', `/v1/data_sources/${ds}/query`, { ...body, page_size: 100, start_cursor: cursor });
    out = out.concat(j.results);
    cursor = j.has_more ? j.next_cursor : undefined;
  } while (cursor);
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
async function apiMonth(ym) {
  const today = todayISO();
  const [y, m] = (ym || today.slice(0, 7)).split('-').map(Number);
  const first = `${y}-${String(m).padStart(2, '0')}-01`;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
  const days = (await getDays(first, end)).map(d => ({ date: d.date, id: d.id, checks: d.checks }));
  return { first, end, lead: dow(first), today, days, demo: DEMO };
}
async function apiGoals() {
  if (DEMO) return { demo: true, goals: DEMO_GOALS };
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
      targetNum: p['יעד מספרי'].number,
      current: p['ערך נוכחי'].number,
      order: p['סדר'].number,
    };
  });
  return { demo: false, goals };
}
async function apiToggle(body) {
  const { id, key, value, date } = body;
  if (!PROPS[key] || typeof value !== 'boolean') { const e = new Error('bad request'); e.status = 400; throw e; }
  if (DEMO) { (demoState[date] = demoState[date] || {})[key] = value; return { ok: true, demo: true }; }
  if (!/^[0-9a-f-]{32,36}$/i.test(id || '')) { const e = new Error('bad id'); e.status = 400; throw e; }
  await notion('PATCH', `/v1/pages/${id}`, { properties: { [PROPS[key]]: { checkbox: value } } });
  return { ok: true };
}

let weatherCache = { at: 0, data: null };
async function apiWeather() {
  if (weatherCache.data && Date.now() - weatherCache.at < 15 * 60 * 1000) return weatherCache.data;
  const r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=32.33&longitude=34.86&current=temperature_2m,weather_code&timezone=Asia%2FJerusalem');
  const j = await r.json();
  weatherCache = { at: Date.now(), data: { temp: Math.round(j.current.temperature_2m), code: j.current.weather_code } };
  return weatherCache.data;
}

const DEMO_GOALS = JSON.parse(fs.readFileSync(path.join(__dirname, 'demo-goals.json'), 'utf8'));

// ---------- HTTP ----------
function parseCookies(h) { return Object.fromEntries((h || '').split(';').map(s => s.trim().split('=')).filter(a => a[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))])); }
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
    // optional access key: open https://host/?key=SECRET once, a cookie remembers it
    if (ACCESS_KEY) {
      const cookies = parseCookies(req.headers.cookie);
      if (u.searchParams.get('key') === ACCESS_KEY) {
        res.writeHead(302, { Location: '/', 'Set-Cookie': `k=${encodeURIComponent(ACCESS_KEY)}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax` });
        return res.end();
      }
      if (cookies.k !== ACCESS_KEY) return send(res, 401, '<meta charset=utf-8><body dir=rtl style="font-family:sans-serif;padding:40px">נדרש קישור גישה</body>', 'text/html; charset=utf-8');
    }
    if (u.pathname === '/api/week') return send(res, 200, await apiWeek(parseInt(u.searchParams.get('offset') || '0', 10) || 0));
    if (u.pathname === '/api/month') return send(res, 200, await apiMonth(u.searchParams.get('ym')));
    if (u.pathname === '/api/weather') return send(res, 200, await apiWeather().catch(() => ({ temp: null, code: null })));
    if (u.pathname === '/api/goals') return send(res, 200, await apiGoals());
    if (u.pathname === '/api/toggle' && req.method === 'POST') return send(res, 200, await apiToggle(await readBody(req)));
    if (u.pathname === '/' || u.pathname === '/index.html') return send(res, 200, fs.readFileSync(path.join(__dirname, 'public/index.html')), 'text/html; charset=utf-8');
    if (u.pathname.startsWith('/img/')) {
      const fp = path.join(__dirname, 'public', path.normalize(u.pathname).replace(/^(\.\.[/\\])+/, ''));
      if (!fp.startsWith(path.join(__dirname, 'public') + path.sep) || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) return send(res, 404, { error: 'not found' });
      const ext = path.extname(fp).toLowerCase();
      const types = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
      return send(res, 200, fs.readFileSync(fp), types[ext] || 'application/octet-stream', { 'Cache-Control': 'public, max-age=86400' });
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    let msg = e.message || 'שגיאה';
    const notFound = /object_not_found|Could not find (data_source|page|database)/i.test(msg);
    if (notFound) {
      msg = 'החיבור לנושן פעיל, אבל הדפים עדיין לא שותפו עם החיבור Dashboard. צריך לשתף את «הלוח שלי» (כולל מסד «ימים») ואת מסד «מטרות».';
    }
    send(res, e.status && e.status < 600 ? e.status : 500, { error: msg, code: notFound ? 'not_shared' : undefined });
  }
});
server.listen(PORT, () => console.log(`habits dashboard on :${PORT} (${DEMO ? 'DEMO mode' : 'live Notion'})`));
