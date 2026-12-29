'use strict';
// Static Israeli/Jewish holidays + school vacations for the family calendar.
// Not written to Notion.
//
// Holiday dates (Israel): Hebcal, Israel schedule
//   https://www.hebcal.com/holidays/2026?i=on
//   https://www.hebcal.com/holidays/2027?i=on
//   https://www.hebcal.com/holidays/2028?i=on
//   Civil daytime dates: Yom HaZikaron 11 May 2027, Yom HaAtzmaut 12 May 2027
//   (Hebcal: begins sundown the evening before).
//
// School vacations, official Jewish state schools, year תשפ״ז:
//   Ministry of Education director-general circular, notice 0363, 30 Mar 2026,
//   reproduced at https://edudata.org.il/policy/document/-362
//   Cross-checked with Hebcal holiday days.
//
// תשפ״ח: circular 0363 states the school year starts 1 Sep 2027.
// The full תשפ״ח vacation circular was not published as of 29 Dec 2026,
// so those vacation ranges are omitted.

const HOLIDAYS = [
  // 5787 / late 2026
  { title: 'חנוכה', date: '2026-12-04', endDate: '2026-12-12', kind: 'holiday' },
  { title: 'עשרה בטבת', date: '2026-12-20', kind: 'holiday' },
  // 2027
  { title: 'ט״ו בשבט', date: '2027-01-23', kind: 'holiday' },
  { title: 'פורים', date: '2027-03-23', kind: 'holiday' },
  { title: 'שושן פורים', date: '2027-03-24', kind: 'holiday' },
  { title: 'ערב פסח', date: '2027-04-21', kind: 'holiday' },
  { title: 'פסח', date: '2027-04-22', endDate: '2027-04-28', kind: 'holiday' },
  { title: 'יום השואה', date: '2027-05-04', kind: 'holiday' },
  { title: 'יום הזיכרון', date: '2027-05-11', kind: 'holiday' },
  { title: 'יום העצמאות', date: '2027-05-12', kind: 'holiday' },
  { title: 'ל״ג בעומר', date: '2027-05-25', kind: 'holiday' },
  { title: 'יום ירושלים', date: '2027-06-04', kind: 'holiday' },
  { title: 'ערב שבועות', date: '2027-06-10', kind: 'holiday' },
  { title: 'שבועות', date: '2027-06-11', kind: 'holiday' },
  { title: 'תשעה באב', date: '2027-08-12', kind: 'holiday' },
  { title: 'ערב ראש השנה', date: '2027-10-01', kind: 'holiday' },
  { title: 'ראש השנה', date: '2027-10-02', endDate: '2027-10-03', kind: 'holiday' },
  { title: 'ערב יום כיפור', date: '2027-10-10', kind: 'holiday' },
  { title: 'יום כיפור', date: '2027-10-11', kind: 'holiday' },
  { title: 'ערב סוכות', date: '2027-10-15', kind: 'holiday' },
  { title: 'סוכות', date: '2027-10-16', endDate: '2027-10-22', kind: 'holiday' },
  { title: 'שמחת תורה', date: '2027-10-23', kind: 'holiday' },
  { title: 'חנוכה', date: '2027-12-25', endDate: '2028-01-01', kind: 'holiday' },
  // early 5788 / 2028 — holiday dates only; school vacations unpublished
  { title: 'ט״ו בשבט', date: '2028-02-12', kind: 'holiday' },
  { title: 'פורים', date: '2028-03-12', kind: 'holiday' },
  { title: 'שושן פורים', date: '2028-03-13', kind: 'holiday' },
  { title: 'פסח', date: '2028-04-11', endDate: '2028-04-17', kind: 'holiday' },
];

const SCHOOL = [
  { title: 'חופשת חנוכה', date: '2026-12-06', endDate: '2026-12-12', kind: 'school' },
  { title: 'חופשת פורים', date: '2027-03-23', endDate: '2027-03-24', kind: 'school' },
  { title: 'חופשת פסח', date: '2027-04-13', endDate: '2027-04-28', kind: 'school' },
  { title: 'יום העצמאות — אין לימודים', date: '2027-05-12', kind: 'school' },
  { title: 'חופשת שבועות', date: '2027-06-10', endDate: '2027-06-11', kind: 'school' },
  { title: 'סיום שנה — חטיבה ותיכון', date: '2027-06-20', kind: 'school' },
  { title: 'סיום שנה — גנים ויסודי', date: '2027-06-30', kind: 'school' },
  { title: 'החופש הגדול', date: '2027-07-01', endDate: '2027-08-31', kind: 'school' },
  { title: 'פתיחת שנת הלימודים תשפ״ח', date: '2027-09-01', kind: 'school' },
];

function overlaps(item, from, to) {
  const end = item.endDate && item.endDate > item.date ? item.endDate : item.date;
  return item.date <= to && end >= from;
}

function itemsForRange(from, to) {
  return [...HOLIDAYS, ...SCHOOL]
    .filter(it => overlaps(it, from, to))
    .map((it, i) => ({
      id: it.kind + '-' + i + '-' + it.date,
      title: it.title,
      date: it.date,
      endDate: it.endDate && it.endDate > it.date ? it.endDate : it.date,
      time: '',
      type: it.kind,
      area: '',
    }));
}

function labelsOn(iso) {
  const hit = [...HOLIDAYS, ...SCHOOL].filter(it => overlaps(it, iso, iso));
  return {
    holiday: (hit.find(x => x.kind === 'holiday') || {}).title || '',
    school: (hit.find(x => x.kind === 'school') || {}).title || '',
  };
}

module.exports = { HOLIDAYS, SCHOOL, itemsForRange, labelsOn };
