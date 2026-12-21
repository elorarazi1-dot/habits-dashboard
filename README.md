# Habits dashboard (הלוח שלי)
Hebrew RTL tablet dashboard, reads/writes Notion DB «ימים». Node, zero dependencies.
Env: NOTION_TOKEN (Notion internal integration secret; without it the app runs in demo mode),
DAYS_DS / GOALS_DS / BODY_DS / WHOOP_DS (data source ids, defaults baked in).
`GET /api/whoop` is read-only and never writes to «מדדי Whoop».
