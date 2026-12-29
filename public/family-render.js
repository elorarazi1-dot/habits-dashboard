/* Family view renderer, shared by the «המשפחה» tab and the standalone /family page.
   Read-only: wall calendar + family goals from Notion current values. */
(function(){
  const WD = ['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
  const MONTHS = ['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];
  const parse = s => { const [y,m,d] = s.split('-').map(Number); return new Date(Date.UTC(y,m-1,d)); };
  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const fmt = iso => Number(iso.slice(8,10)) + '.' + Number(iso.slice(5,7));

  function metric(g){
    const cur = g.current != null ? g.current : (g.yearCurrent != null ? g.yearCurrent : null);
    const tgt = g.annualTarget != null ? g.annualTarget : g.targetNum;
    if (cur == null && tgt == null) return '—';
    if (cur == null) return 'יעד ' + tgt;
    if (tgt == null) return String(cur);
    return cur + ' מתוך ' + tgt;
  }

  function shell(variant){
    const noy = variant === 'noy';
    return `<div class="hero fam-hero"><div class="wchip">🧡 ${noy ? 'נוי, אלאור והילדים' : 'אלאור · נוי · והילדים'}</div>` +
      `<div class="greet"><h1>${noy ? 'המשפחה שלנו' : 'המשפחה'}</h1><p data-f="hdate"></p></div></div>` +
      `<section class="fam-main"><div class="fam-cal-wrap"><div data-f="calmount"></div>` +
      `<article class="card fam-card fam-up-card"><h3>אירועים מתוכננים</h3><div class="fam-up" data-f="upcoming"></div></article></div>` +
      `<aside class="card fam-card fam-goals-card"><h3><span>🧡 ${noy ? 'המטרות שלנו' : 'מטרות המשפחה'}</span><span class="badge" data-f="gbadge">עד 26.8.27</span></h3><div class="fam-glist" data-f="goals"></div></aside></section>`;
  }

  function paintGoals(root, D){
    const f = n => root.querySelector('[data-f="' + n + '"]');
    const t = parse(D.today);
    const day = WD[t.getUTCDay()];
    f('hdate').textContent = (day === 'שבת' ? 'שבת' : 'יום ' + day) + ', ' + t.getUTCDate() + ' ב' + MONTHS[t.getUTCMonth()] + ' ' + t.getUTCFullYear();
    const ye = D.yearEnd.split('-'); f('gbadge').textContent = 'עד ' + Number(ye[2]) + '.' + Number(ye[1]) + '.' + ye[0].slice(2);
    const upcoming = D.upcoming || [];
    f('upcoming').innerHTML = upcoming.length ? upcoming.map(e => {
      const span = e.endDate && e.endDate !== e.date ? fmt(e.date) + '–' + fmt(e.endDate) : fmt(e.date);
      return `<div class="ag-day"><div><div class="dn">${span}</div></div><div><div class="ag-ev fam">${e.time ? `<span class="tm">${esc(e.time)}</span>` : ''}<span class="tt">${esc(e.title)}</span></div></div></div>`;
    }).join('') : `<div class="fam-empty">${D.eventsShared === false ? 'לא ניתן לטעון את הלו״ז כרגע' : 'אין אירועים מתוכננים קרובים.'}</div>`;

    const subs = [...new Set((D.goals || []).map(g => g.sub))];
    f('goals').innerHTML = subs.map(s => `<div class="fam-sub">${esc(s)}</div>` + D.goals.filter(g => g.sub === s).map(g => {
      const cur = g.current != null ? g.current : g.yearCurrent;
      const tgt = g.annualTarget || g.targetNum || 1;
      const pc = cur == null ? 0 : Math.round(Math.min(1, cur / tgt) * 100);
      const planned = g.planned ? `<span>מתוכנן ${g.planned}</span>` : `<span>${esc(g.freq || '')}</span>`;
      return `<div class="fam-g ${pc>=100?'done':''}"><div class="t"><span>${esc(g.title)}</span><span class="pc">${esc(metric(g))}</span></div>` +
        `<div class="bar"><i style="width:${pc}%"></i></div>` +
        `<div class="meta"><span><b>${esc(metric(g))}</b></span>${planned}</div>` +
        (g.note ? `<div class="nt">${esc(g.note)}</div>` : '') + `</div>`;
    }).join('')).join('');
  }

  function mount(root, opts){
    opts = opts || {};
    root.classList.add('fam-root');
    root.innerHTML = shell(opts.variant);
    const calRoot = root.querySelector('[data-f="calmount"]');
    if (window.WallCal) WallCal.mount(calRoot, { refreshMs: opts.refreshMs, endpoint: '/api/month' });
    let busy = false;
    async function load(){
      if (busy) return; busy = true;
      try {
        const r = await fetch('/api/family', { cache: 'no-store' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        paintGoals(root, await r.json());
      } catch (e) {
        const u = root.querySelector('[data-f="upcoming"]');
        if (u) u.innerHTML = '<div class="fam-empty">לא הצלחנו לרענן את הנתונים</div>';
      } finally { busy = false; }
    }
    load();
    const refreshMs = opts.refreshMs || (new URLSearchParams(location.search).get('display')==='1' ? 180000 : 0);
    if (refreshMs) {
      setInterval(() => { if (!document.hidden) load(); }, refreshMs);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
    }
    return { load };
  }
  window.FamilyView = { mount };
})();
