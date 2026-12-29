/* Shared family wall calendar for the month tab, family tab, and /family. */
(function(){
  const WD = ['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
  const TYPE_HE = { goal: 'יעד', date: 'דייט עם נוי', trip: 'חופשה / טיול', family: 'אירוע משפחתי', holiday: 'חג', school: 'חופשת בית ספר' };
  const parse = s => { const [y,m,d] = s.split('-').map(Number); return new Date(Date.UTC(y,m-1,d)); };
  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const fmt = iso => Number(iso.slice(8,10)) + '.' + Number(iso.slice(5,7));
  const DISPLAY = new URLSearchParams(location.search).get('display') === '1';

  function chipHtml(it, bar){
    if (it.type === 'school') return '';
    const cls = (bar ? 'wall-bar' : 'wall-chip') + ' ' + (it.type || 'family') + (it.start ? ' start' : '') + (it.end ? ' end' : '');
    const label = (it.multi && !it.start) ? '' : ((it.time ? it.time + ' · ' : '') + it.title);
    return `<div class="${cls}" title="${esc(it.title)}">${it.time && it.start !== false && !it.multi ? `<span class="tm">${esc(it.time)}</span>` : ''}<span class="ttl">${esc(label || it.title)}</span></div>`;
  }

  function shell(){
    return `<div class="wall wall-shell">
      <div class="wall-top">
        <div><h2 data-w="title">לוח המשפחה</h2><div class="wall-sub" data-w="sub"></div></div>
        <div class="wall-nav">
          <button type="button" class="nav" data-wall-nav="-1" aria-label="החודש הקודם">›</button>
          <button type="button" class="pill-btn" data-wall-now>החודש הנוכחי</button>
          <button type="button" class="nav" data-wall-nav="1" aria-label="החודש הבא">‹</button>
        </div>
      </div>
      <div class="wall-legend">
        <span class="family"><i></i>משפחה</span>
        <span class="date"><i></i>דייט עם נוי</span>
        <span class="trip"><i></i>חופשה / טיול</span>
        <span class="goal"><i></i>יעד / דדליין</span>
        <span class="holiday"><i></i>חג</span>
        <span class="school"><i></i>חופשת בית ספר</span>
      </div>
      <div class="wall-body">
        <div class="wall-grid-wrap"><div class="wall-grid" data-w="grid"></div></div>
        <aside class="wall-side" data-w="side"><h3>פרטי היום</h3><div class="empty">לחצו על יום כדי לראות את הפרטים.</div></aside>
      </div>
    </div>`;
  }

  function paintSide(root, D, iso){
    const side = root.querySelector('[data-w="side"]');
    const day = (D.days || []).find(d => d.date === iso);
    const dt = parse(iso);
    const items = (day && day.items) || [];
    side.innerHTML = `<h3>${WD[dt.getUTCDay()]} · ${fmt(iso)}.${iso.slice(0,4)}</h3>` +
      `<div class="when">${day && day.today ? 'היום' : (iso < D.today ? 'עבר' : 'קרוב')}</div>` +
      (items.length ? items.map(it => `<div class="item ${esc(it.type)}"><div class="k">${TYPE_HE[it.type] || 'אירוע'}${it.time ? ' · ' + esc(it.time) : ''}${it.multi ? ' · כמה ימים' : ''}</div><div class="t">${esc(it.title)}</div></div>`).join('')
        : '<div class="empty">אין אירועים ביום הזה.</div>');
  }

  function paint(root, D, selected){
    root.querySelector('[data-w="title"]').textContent = D.label || 'לוח המשפחה';
    root.querySelector('[data-w="sub"]').textContent = D.eventsShared === false ? 'לא ניתן לטעון את הלו״ז כרגע' : (D.range || '');
    const weeks = D.weeks || Math.ceil((D.days || []).length / 7) || 5;
    const grid = root.querySelector('[data-w="grid"]');
    grid.style.setProperty('--weeks', String(weeks));
    const days = D.days || [];
    const heads = `<div class="wall-heads">${WD.map(n => `<div class="wall-wd">${n}</div>`).join('')}</div>`;
    let html = heads;
    for (let w = 0; w < weeks; w++) {
      const slice = days.slice(w * 7, w * 7 + 7);
      const weekStart = slice[0] && slice[0].date;
      const weekEnd = slice[6] && slice[6].date;
      const spanItems = [];
      const seen = new Set();
      slice.forEach(d => (d.items || []).forEach(it => {
        if (!it.multi || it.type === 'holiday' || it.type === 'school' || seen.has(it.id)) return;
        seen.add(it.id);
        spanItems.push(it);
      }));
      const bars = spanItems.slice(0, 2).map(it => {
        const startIdx = slice.findIndex(d => d.date >= weekStart && ((d.items || []).some(x => x.id === it.id)));
        let endIdx = startIdx;
        slice.forEach((d, i) => { if ((d.items || []).some(x => x.id === it.id)) endIdx = i; });
        const colStart = startIdx + 1, colEnd = endIdx + 2;
        return `<div class="wall-bar ${esc(it.type)} start end" style="grid-column:${colStart} / ${colEnd}" title="${esc(it.title)}"><span class="ttl">${esc(it.title)}</span></div>`;
      }).join('');
      const cells = slice.map(d => {
        const dt = parse(d.date);
        const dow = dt.getUTCDay();
        const items = (d.items || []).filter(it => it.type !== 'holiday' && it.type !== 'school' && !it.multi);
        const shownChips = items.slice(0, 2);
        const extra = items.length - shownChips.length;
        const cls = ['wall-cell', d.today ? 'today' : '', d.inMonth ? '' : 'out', dow === 6 ? 'shab' : '', d.holiday ? 'hol' : '', d.school ? 'sch' : '', selected === d.date ? 'sel' : ''].filter(Boolean).join(' ');
        const num = d.inMonth ? dt.getUTCDate() : dt.getUTCDate() + '.' + (dt.getUTCMonth()+1);
        return `<button type="button" class="${cls}" data-day="${d.date}">
          <div class="wall-dh">${d.today ? '<span class="tag">היום</span>' : '<span></span>'}<span class="num">${num}</span></div>
          ${d.holiday ? `<div class="wall-hol">${esc(d.holiday)}</div>` : ''}
          ${d.school && d.school !== d.holiday ? `<div class="wall-sch">${esc(d.school)}</div>` : ''}
          ${bars ? '<div style="height:18px"></div>' : ''}
          ${shownChips.map(it => chipHtml(it, false)).join('')}
          ${extra > 0 ? `<div class="wall-more">+${extra} עוד</div>` : ''}
          <div class="wall-dots">${(d.items||[]).slice(0,4).map(it => `<i class="${esc(it.type)}"></i>`).join('')}</div>
        </button>`;
      }).join('');
      html += `<div class="wall-week">${cells}${bars ? `<div class="wall-week-bars">${bars}</div>` : ''}</div>`;
    }
    grid.innerHTML = html;
    paintSide(root, D, selected || D.today);
  }

  function monthShift(ym, delta){
    const [y,m] = ym.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth()+1).padStart(2,'0');
  }

  function mount(root, opts){
    opts = opts || {};
    if (DISPLAY) document.body.classList.add('display');
    root.classList.add('wall-root');
    root.innerHTML = (opts.prefix || '') + shell() + (opts.suffix || '');
    let ym = opts.ym || new URLSearchParams(location.search).get('ym') || '';
    let selected = '';
    let data = null;
    let busy = false;
    const endpoint = opts.endpoint || '/api/month';
    const refreshMs = opts.refreshMs || (DISPLAY ? 180000 : 0);

    async function load(){
      if (busy) return; busy = true;
      try {
        const q = ym ? ('?ym=' + encodeURIComponent(ym)) : '';
        const r = await fetch(endpoint + q, { cache: 'no-store' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        data = await r.json();
        ym = data.ym || ym;
        if (!selected) selected = data.today;
        paint(root, data, selected);
        if (opts.onLoad) opts.onLoad(data);
      } catch (e) {
        const sub = root.querySelector('[data-w="sub"]');
        if (sub) sub.textContent = 'לא הצלחנו לרענן את לוח המשפחה';
      } finally { busy = false; }
    }

    root.addEventListener('click', e => {
      const nav = e.target.closest('[data-wall-nav]');
      if (nav) { ym = monthShift(ym || (data && data.ym) || new Date().toISOString().slice(0,7), parseInt(nav.getAttribute('data-wall-nav'),10) || 0); selected = ''; load(); return; }
      if (e.target.closest('[data-wall-now]')) { ym = ''; selected = ''; load(); return; }
      const day = e.target.closest('[data-day]');
      if (day && data) { selected = day.getAttribute('data-day'); paint(root, data, selected); }
    });

    load();
    if (refreshMs) {
      setInterval(() => { if (!document.hidden) load(); }, refreshMs);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
    }
    return { load, get data(){ return data; } };
  }

  window.WallCal = { mount, paint };
})();
