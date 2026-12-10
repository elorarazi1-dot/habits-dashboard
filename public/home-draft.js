/* Draft home renderer. Read-only: GET /api/home-draft only. */
(function(){
  const WD=['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
  const MO=['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];
  const HABITS=[['strength','💪','אימון כוח ומדרגות'],['sauna','🧖','סאונה'],['water','💧','2.5 ליטר מים'],['protein','🥩','120 גרם חלבון'],['steps','👣','10,000 צעדים']];
  const SUPS=[['omega','💊 אומגה 3'],['creatine','💊 קריאטין'],['magnesium','💊 מגנזיום'],['lionsmane','💊 רעמת אריה']];
  const AREAS=['משפחה','בריאות','הכנסה','התפתחות'];
  const $=id=>document.getElementById(id);
  const esc=t=>String(t==null?'':t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const parse=s=>{const [y,m,d]=s.split('-').map(Number);return new Date(Date.UTC(y,m-1,d));};
  const dm=s=>Number(s.slice(8,10))+'.'+Number(s.slice(5,7));
  const num=n=>n==null?'—':(Math.round(n*10)/10).toString();
  const bd=id=>$(id).querySelector('.bd');

  function evHtml(e){
    const fam=e.area==='משפחה';
    return `<div class="ev ${fam?'fam':''}">${e.time?`<span class="tm">${esc(e.time)}</span>`:''}<span class="tt">${esc(e.title)}${fam?' <span aria-label="משפחה">🧡</span>':''}</span></div>`;
  }

  function renderHeader(D){
    const t=parse(D.today), dow=t.getUTCDay();
    $('hdDate').textContent=(dow===6?'שבת':'יום '+WD[dow])+', '+t.getUTCDate()+' ב'+MO[t.getUTCMonth()]+' '+t.getUTCFullYear();
  }

  function renderHabits(D){
    const w=D.habits;
    if(!w||w.error||!w.days){bd('hdHabits').innerHTML='<div class="empty">לא הצלחנו לטעון את ההרגלים</div>';return;}
    const t=w.days.find(d=>d.isToday)||{checks:{}};
    const wk=k=>(w.days||[]).filter(d=>d.checks&&d.checks[k]).length;
    const done=HABITS.concat(SUPS).filter(([k])=>t.checks[k]).length;
    $('hdHabitCount').textContent=done+'/9';
    bd('hdHabits').innerHTML=HABITS.map(([k,e,l])=>`<div class="hb ${t.checks[k]?'on':''}"><span class="lbl"><bdi>${e} ${l}</bdi></span><span class="wk">${wk(k)}/7 השבוע</span><span class="box">${t.checks[k]?'✓':''}</span></div>`).join('')+
      `<div class="sup-title">תוספים</div><div class="sups">`+SUPS.map(([k,l])=>`<div class="sup ${t.checks[k]?'on':''}"><span>${l}</span><span>${t.checks[k]?'✓':''}</span></div>`).join('')+`</div>`;
  }

  function renderMeas(D){
    const b=D.body||{};
    if(!b.available){
      bd('hdMeas').innerHTML=`<div class="empty">${b.reason==='not_shared'?'מסד «מדדי גוף» עדיין לא שותף עם החיבור.':'אין כרגע נתוני מדידות.'}</div>`;
      return;
    }
    const es=(b.entries||[]).filter(e=>e.date).sort((a,b)=>a.date.localeCompare(b.date));
    const lastW=[...es].reverse().find(e=>e.weight!=null);
    const lastWa=[...es].reverse().find(e=>e.waist!=null);
    const prevW=lastW?[...es].reverse().find(e=>e.weight!=null&&e.date<lastW.date):null;
    const diff=lastW&&prevW?Math.round((lastW.weight-prevW.weight)*10)/10:null;
    const cell=(k,e,unit)=>`<div class="m"><div class="k">${k}</div><div class="v">${e?num(e[unit==='ק״ג'?'weight':'waist']):'—'} <small>${unit}</small></div><div class="d">${e?dm(e.date):'טרם נמדד'}</div></div>`;
    bd('hdMeas').innerHTML=`<div class="ms">${cell('משקל',lastW,'ק״ג')}${cell('היקף מותניים',lastWa,'ס״מ')}</div>`+
      (diff!=null?`<div class="d" style="font-size:12px;color:var(--muted);margin-top:6px;font-weight:600">שינוי מהשקילה הקודמת: <b dir="ltr">${diff>0?'+':''}${diff}</b> ק״ג</div>`:'');
  }

  function dayBlock(d){
    const cls=['day',d.isToday?'today':'',d.isPast?'past':''].filter(Boolean).join(' ');
    const evs=d.events||[];
    return `<div class="${cls}"><div class="dh"><span class="dn">${d.name}</span><span class="dd">${dm(d.date)}</span>${d.isToday?'<span class="tag">היום</span>':''}</div>`+
      (evs.length?`<div class="evlist">${evs.map(evHtml).join('')}</div>`:`<div class="none">—</div>`)+`</div>`;
  }
  function renderWeeks(D){
    $('hdWeekRange').textContent=dm(D.week.start)+' — '+dm(D.week.end);
    $('hdNextRange').textContent=dm(D.nextWeek.start)+' — '+dm(D.nextWeek.end);
    const note=D.eventsShared===false?'<div class="empty">מסד «לו״ז» עדיין לא שותף עם החיבור.</div>':'';
    $('hdWeekDays').innerHTML=note+D.week.days.map(dayBlock).join('');
    $('hdNextDays').innerHTML=note+D.nextWeek.days.map(dayBlock).join('');
    const t=D.week.days.find(d=>d.isToday);
    const evs=t?t.events:[];
    bd('hdTodayEv').innerHTML=evs.length?`<div class="evlist">${evs.map(evHtml).join('')}</div>`:'<div class="empty">אין אירועים להיום.</div>';
  }

  function weekHabitProg(D,title){
    const s=D.habits&&D.habits.summary; if(!s) return null;
    if(/אימוני כוח/.test(title)) return s.strength/3;
    if(/סאונה/.test(title)) return s.sauna/2;
    if(/חלבון/.test(title)) return s.protein/7;
    if(/ליטר מים/.test(title)) return s.water/5;
    if(/צעדים/.test(title)) return s.steps/7;
    return null;
  }
  function renderGoals(D){
    const gs=D.goals||[];
    if(!gs.length){bd('hdGoals').innerHTML='<div class="empty">אין מטרות להצגה</div>';return;}
    const areas=[...AREAS.filter(a=>gs.some(g=>g.area===a)),...new Set(gs.map(g=>g.area).filter(a=>a&&!AREAS.includes(a)))];
    const famAreas=areas.filter(a=>a==='משפחה'), rest=areas.filter(a=>a!=='משפחה');
    const areaHtml=(a,rowFn)=>`<div class="ga">${a==='משפחה'?'🧡 ':''}${esc(a)}</div>`+gs.filter(g=>g.area===a&&g.status!=='הושלם').map(rowFn).join('');
    const row=(g,a)=>{
      let pc=null, meta='';
      const fp=g.familyProgress;
      if(fp&&fp.auto!==false&&fp.annualTarget){
        pc=Math.round(Math.min(1,fp.yearCurrent/fp.annualTarget)*100);
        meta=`<span><b>${fp.yearCurrent} מתוך ${fp.annualTarget}</b> השנה</span>`+(fp.monthTarget?`<span>החודש ${fp.monthCurrent}/${fp.monthTarget}${fp.monthPlanned?' · מתוכנן +'+fp.monthPlanned:''}</span>`:(fp.freq?`<span>${esc(fp.freq)}</span>`:''));
      } else {
        const p=weekHabitProg(D,g.title);
        if(p!=null){pc=Math.round(Math.min(1,p)*100);meta='<span>השבוע</span>';}
        else if(g.targetNum&&g.current!=null){pc=Math.round(Math.min(1,g.current/g.targetNum)*100);}
      }
      return `<div class="gl ${a==='משפחה'?'fam':(pc==null?'other':'')}"><div class="t"><span>${esc(g.title)}</span>${pc==null?'<b class="na">—</b>':`<b>${pc}%</b>`}</div>`+
        `<div class="bar"><i style="width:${pc||0}%"></i></div>`+(meta?`<div class="m">${meta}</div>`:'')+`</div>`;
    };
    const compact=(g,a)=>{
      let pc=null; const p=weekHabitProg(D,g.title);
      if(p!=null) pc=Math.round(Math.min(1,p)*100); else if(g.targetNum&&g.current!=null) pc=Math.round(Math.min(1,g.current/g.targetNum)*100);
      return `<div class="cg"><span class="ct">${esc(g.title)}</span>${pc==null?'<b class="na">—</b>':`<b>${pc}%</b>`}</div>`;
    };
    const mob=areas.map(a=>areaHtml(a,g=>row(g,a))).join('');
    const desk=famAreas.map(a=>areaHtml(a,g=>row(g,a))).join('')+
      `<div class="rest">`+rest.map(a=>`<div class="rc"><div class="ga">${esc(a)}</div>`+gs.filter(g=>g.area===a&&g.status!=='הושלם').map(g=>compact(g,a)).join('')+`</div>`).join('')+`</div>`;
    bd('hdGoals').innerHTML=`<div class="g-mob">${mob}</div><div class="g-desk">${desk}</div>`;
  }

  async function load(){
    try{
      const r=await fetch('/api/home-draft',{cache:'no-store'});
      if(!r.ok) throw new Error('HTTP '+r.status);
      const D=await r.json();
      renderHeader(D);renderHabits(D);renderMeas(D);renderWeeks(D);renderGoals(D);
    }catch(e){
      $('hdDate').textContent='לא הצלחנו לטעון את הנתונים';
    }
  }
  load();
  setInterval(()=>{if(!document.hidden)load();},300000);
})();
