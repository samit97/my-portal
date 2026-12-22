# My Research Portal

A private, single-person web app for a postdoctoral researcher: daily notes, reminders, applications, research progress,
reading, meetings, papers, goals and a monthly report, on one dashboard. Same look as the STARC Lab portal (dashboard
cards, dark mode, phone-friendly) but with **one login only**: no admin, PI, students or approvals.

**Run it, three ways:**
- **GitHub Pages (no server, free):** [GITHUB-PAGES.md](GITHUB-PAGES.md). Data stays encrypted in your browser, optional sync through a private GitHub repository.
- **Your own PC with Docker:** [LOCAL-INSTALL.md](LOCAL-INSTALL.md).
- **A cloud server (Oracle):** [ORACLE-DEPLOYMENT.md](ORACLE-DEPLOYMENT.md).

## What is new in v3

* The Applications table, form, import and export use the columns of a typical application spreadsheet (see below). Entries you already have stay as they are.
* Fixed: the Docker image of the previous download did not build ("Could not resolve ... kinds.js"). It builds again.

## Tabs

| Tab | What it does |
|---|---|
| 🏠 Home | Greeting, 5 tiles (applications, tasks, note streak, reading, papers), *Coming up* (next 30 days of tasks, application deadlines, meetings, paper and goal dates), quick note for today, application pipeline, to-do with tick boxes, goal rings, 12-week activity strip, recent progress, next meetings, reading now. |
| 📓 Daily notes | One page per day, saves as you type; week strip, any date, mood, tags, search, export. |
| ✅ Reminders & tasks | Due dates, priority, category (application / research / writing / admin / personal); quick add; overdue in red; badge in the menu. |
| 🧳 Applications | Institution, position / fellowship, country, region, deadline, date submitted / updated, status, ref. / app ID, contact / PI, source, action / notes (plus next step, link, funding, documents). Stages: planned → preparing → submitted → under review → interview → offer → accepted / not selected / withdrawn, with an optional status in your own words and deadlines such as "Dec 2026" or "Rolling". **Board** (drag between stages) or **table** (click a heading to sort). **Import** your Excel/CSV as it is (title rows skipped, preview first, matched by position + institution and ref., so re-importing updates), **export** to Excel/CSV in the same column order, a button to **your own Excel/Google Sheet**, and optional **daily sync** from a sheet published as CSV. |
| 🔬 Research progress | Dated entries per project: what happened, status (on track / milestone / blocked / done), hours, next steps. |
| 📚 Reading list | To read / reading / done, priority stars, tags, link, notes; import/export. |
| 🤝 Meetings | Date, time, with whom, place or video link, agenda, notes, action items. |
| 📄 My papers | Your own papers from idea to published, next deadline (revision etc.); **Import from ORCID**; BibTeX export. |
| 🎯 Goals | 6-month, 1-year and long-term goals with area, target date, progress ring and tick-able steps. |
| 🗓 Monthly report | Collects the month automatically (notes, progress, meetings, papers read, tasks done, applications, goals) + your reflection (summary, highlights, challenges, plan); ✨ draft highlights; save, Markdown, print/PDF; past reports. |
| ⚙️ Settings & security | Profile, ORCID, spreadsheet links, password, optional 2-step sign-in, signed-in devices, sign-in activity, full backup download/restore. |

Everywhere: search (`/`), quick add (`N`, or the ＋ button on phones), dark mode (🌙), Add to Home screen on phones.

## How it is built

* `server/` Node 22 + Express 5 + SQLite (better-sqlite3). One table per list, defined in `server/src/kinds.js`
  (new fields there become columns automatically). `auth.js` = sign-in, sessions, 2-step; `api.js` = lists, dashboard,
  report, import/sync, ORCID, backup; `cli.js` = password reset on the server; `backup.js` = safe database copy.
* `web/` React 18 + Vite + TypeScript. `src/kinds.ts` = labels and form fields for each list; `src/pages/` = the tabs.
  Excel files are read and written in the browser without extra libraries (`lib/sheet.ts`, `lib/xlsx.ts`).
* `Dockerfile` builds one image (web + API); `docker-compose.yml` adds Caddy for HTTPS. Data lives in the `portal-data`
  volume (`/data/portal.db`).

## Run on your laptop (optional)

```bash
cd server && npm install && PORTAL_DEV=1 COOKIE_SECURE=false node src/index.js     # prints the set-up code
cd web && npm install && npm run dev                                               # http://localhost:5173
```
