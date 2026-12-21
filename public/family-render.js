/* Family view renderer, shared by the «המשפחה» tab and the standalone /family page.
   Read-only: renders data from /api/family; month navigation only, no writes. */
(function(){
  const WD = ['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
  const MONTHS = ['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];
  const parse = s => { const [y,m,d] = s.split('-').map(Number); return new Date(Date.UTC(y,m-1,d)); };
  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const isDateKind = k => k === 'date-home' || k === 'date-out' || k === 'date';

  function shell(variant){
    const noy = variant === 'noy';
    return `<div class="hero fam-hero"><div class="wchip">🧡 ${noy ? 'נוי, אלאור והילדים' : 'אלאור · נוי · והילדים'}</div>` +
      `<div class="greet"><h1>${noy ? 'המשפחה שלנו' : 'המשפחה'}</h1><p data-f="hdate"></p></div></div>` +
      `<section class="fam-main"><div class="fam-cal-wrap"><article class="card fam-card fam-cal">` +
      `<h3><span data-f="mtitle"></span><span class="rng" data-f="mrange"></span></h3>` +
      `<div class="body" data-f="cal"></div>` +
      `<div class="fam-agenda" data-f="agenda"></div>` +
      `<div class="fam-legend"><span><i></i>אירוע משפחתי</span><span><i class="d"></i>זמן זוגי</span><span data-f="legend">מתעדכן אוטומטית מהלו״ז · צפייה בלבד</span></div>` +
      `</article></div>` +
      `<aside class="card fam-card fam-goals-card"><h3><span>🧡 ${noy ? 'המטרות שלנו' : 'מטרות המשפחה'}</span><span class="badge" data-f="gbadge">עד 26.8.27</span></h3><div class="fam-glist" data-f="goals"></div></aside></section>`;
  }

  function paint(root, D){
    const f = n => root.querySelector('[data-f="' + n + '"]');
    const t = parse(D.today);
    const day = WD[t.getUTCDay()];
    f('hdate').textContent = (day === 'שבת' ? 'שבת' : 'יום ' + day) + ', ' + t.getUTCDate() + ' ב' + MONTHS[t.getUTCMonth()] + ' ' + t.getUTCFullYear();
    f('mtitle').innerHTML = '<span class="fam-nav"><button type="button" class="nav" data-fam-nav="-1" aria-label="החודש הקודם">›</button><span>' + MONTHS[D.month.month-1] + ' ' + D.month.year + '</span><button type="button" class="nav" data-fam-nav="1" aria-label="החודש הבא">‹</button></span>';
    f('mrange').textContent = D.month.range;
    f('legend').textContent = D.eventsShared === false ? 'לא ניתן לטעון את הלו״ז כרגע' : 'מתעדכן אוטומטית מהלו״ז · צפייה בלבד';
    const ye = D.yearEnd.split('-'); f('gbadge').textContent = 'עד ' + Number(ye[2]) + '.' + Number(ye[1]) + '.' + ye[0].slice(2);

    const rows = D.days.length / 7, MAX = rows > 5 ? 1 : 2;
    const heads = WD.map(n => `<div class="fam-wd">${n}</div>`).join('');
    const cells = D.days.map(d => {
      const dt = parse(d.date), dow = dt.getUTCDay();
      const inMonth = dt.getUTCMonth()+1 === D.month.month && dt.getUTCFullYear() === D.month.year;
      const today = d.date === D.today, past = d.date < D.today && inMonth;
      const cls = ['fam-cell', today ? 'today' : '', past ? 'past' : '', !inMonth ? 'out' : '', dow === 6 ? 'shab' : ''].filter(Boolean).join(' ');
      const num = inMonth ? dt.getUTCDate() : dt.getUTCDate() + '.' + (dt.getUTCMonth()+1);
      const shown = d.events.slice(0, MAX), extra = d.events.length - shown.length;
      const chips = shown.map(e => `<div class="fam-chip ${isDateKind(e.kind) ? 'date' : ''}"><span class="tm">${esc(e.time)}</span><span class="ttl">${esc(e.title)}</span></div>`).join('') +
        (extra > 0 ? `<div class="fam-more">+${extra}</div>` : '');
      return `<div class="${cls}"><div class="fam-dh">${today ? '<span class="tag">היום</span>' : ''}<span class="num">${num}</span></div>${chips}</div>`;
    }).join('');
    f('cal').innerHTML = `<div class="fam-cal-grid" style="grid-template-rows:auto repeat(${rows},minmax(0,1fr))">${heads}${cells}</div>`;
    const monthDays = D.days.filter(d => {
      const dt = parse(d.date);
      return dt.getUTCMonth()+1 === D.month.month && dt.getUTCFullYear() === D.month.year;
    });
    const agendaDays = monthDays.filter(d => d.date === D.today || (d.events && d.events.length));
    f('agenda').innerHTML = agendaDays.length ? agendaDays.map(d => {
      const dt = parse(d.date), dow = dt.getUTCDay();
      const today = d.date === D.today, past = d.date < D.today;
      const evs = (d.events || []).map(e => `<div class="fam-ag-ev ${isDateKind(e.kind) ? 'date' : ''}">${e.time ? `<span class="tm">${esc(e.time)}</span>` : ''}<span class="ttl">${esc(e.title)}</span></div>`).join('')
        || '<div class="fam-empty">אין אירועים להיום.</div>';
      return `<div class="fam-ag-day ${today ? 'today' : ''} ${past ? 'past' : ''}"><div><div class="dn">${WD[dow]}</div><div class="dd">${dt.getUTCDate()}.${dt.getUTCMonth()+1}</div></div><div class="fam-ag-evs">${evs}</div></div>`;
    }).join('') : '<div class="fam-empty">אין אירועי משפחה בחודש הזה.</div>';

    const subs = [...new Set(D.goals.map(g => g.sub))];
    f('goals').innerHTML = subs.map(s => `<div class="fam-sub">${esc(s)}</div>` + D.goals.filter(g => g.sub === s).map(g => {
      if (g.auto === false) return `<div class="fam-g"><div class="t"><span>${esc(g.title)}</span><span class="pc">—</span></div><div class="bar"><i style="width:0"></i></div><div class="meta"><span>ללא מעקב אוטומטי</span></div></div>`;
      const pc = Math.round(Math.min(1, g.yearCurrent / g.annualTarget) * 100);
      const monthLine = g.monthTarget
        ? `<span>החודש <b>${g.monthCurrent}/${g.monthTarget}</b>${g.monthPlanned ? ' · מתוכנן +' + g.monthPlanned : ''}</span>`
        : `<span>${esc(g.freq)}</span>`;
      return `<div class="fam-g ${pc>=100?'done':''}"><div class="t"><span>${esc(g.title)}</span><span class="pc">${pc}<small>%</small></span></div>` +
        `<div class="bar"><i style="width:${pc}%"></i></div>` +
        `<div class="meta"><span><b>${g.yearCurrent} מתוך ${g.annualTarget}</b> השנה</span>${monthLine}</div>` +
        (g.note ? `<div class="nt">${esc(g.note)}</div>` : '') + `</div>`;
    }).join('')).join('');
  }

  /* mount(rootEl, {variant:'tab'|'noy', refreshMs}) — returns {load} */
  function mount(root, opts){
    opts = opts || {};
    root.classList.add('fam-root');
    root.innerHTML = shell(opts.variant);
    let busy = false;
    let ym = new URLSearchParams(location.search).get('ym') || '';
    function shiftMonth(delta){
      const base = ym && /^\d{4}-\d{2}$/.test(ym) ? ym : new Date().toISOString().slice(0, 7);
      const [y, m] = base.split('-').map(Number);
      const d = new Date(Date.UTC(y, m - 1 + delta, 1));
      ym = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
      load();
    }
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-fam-nav]');
      if (b) shiftMonth(parseInt(b.getAttribute('data-fam-nav'), 10) || 0);
    });
    async function load(){
      if (busy) return; busy = true;
      try {
        const r = await fetch('/api/family' + (ym ? '?ym=' + encodeURIComponent(ym) : ''), { cache: 'no-store' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        paint(root, await r.json());
      } catch (e) {
        const l = root.querySelector('[data-f="legend"]'); if (l) l.textContent = 'לא הצלחנו לרענן את הנתונים';
      } finally { busy = false; }
    }
    load();
    if (opts.refreshMs) {
      setInterval(() => { if (!document.hidden) load(); }, opts.refreshMs);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
    }
    return { load };
  }
  window.FamilyView = { mount };
})();
