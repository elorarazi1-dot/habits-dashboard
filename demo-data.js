// Snapshot of the «ימים» DB (week 29.11–5.12.2026) fetched via Notion MCP. Used only when NOTION_TOKEN is not set.
const P = ['strength','sauna','water','protein','steps','omega','creatine','magnesium','lionsmane'];
const row = (s) => Object.fromEntries(P.map((k, i) => [k, s[i] === '1']));
module.exports = {
  '2026-11-29': row('000000000'),
  '2026-11-30': row('110111101'),
  '2026-12-01': row('000111111'),
  '2026-12-02': row('111111101'),
};
