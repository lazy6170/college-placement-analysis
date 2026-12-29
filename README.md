# PlacementPulse: college placement analytics

A website for filtering and comparing college placement records from 2022-23 to 2026-27.

Live site: https://college-placement-analysis.onrender.com

> **The data is demo data.** It covers one unnamed college ("Demo College") and is not a verified placement record. The site says so on every page while `is_demo` is `true` in `data/data.json`.
#   
## What it does

| Section | What you can do there |
| --- | --- |
| Overview | See placement rate, packages, student counts and changes through the years |
| Colleges | Open a college's full record and compare colleges, years and branches |
| Branches | Compare up to four branch and year selections, and sort every record |
| Companies | See who visits, how many students they hire and what they offer |

The filter panel (academic year, engineering branch and company) works in every section. Filters are kept in the address, so a filtered page can be shared as a link.

## Files

```text
server.py            Flask backend: loads the data into SQLite and serves the site and API
data/data.json       All placement records
index.html           Page shell: navigation and page areas
styles.css           Design system (colours, spacing, components)
js/stats.js          Every calculation
js/components.js     Charts, tables and the compare tool
js/pages.js          The four sections and the detail pages
js/app.js            Start-up, page addresses and the filter panel
assets/              Chart.js 4.4.3 (MIT) and the Geist font (SIL OFL 1.1)
```

## How the backend works

| Part | What it does |
| --- | --- |
| Python + Flask (`server.py`) | Receives requests from the browser and sends back pages and data |
| SQLite | The database that holds the placement records |
| `data/data.json` | The original data, loaded into SQLite each time the server starts |
| Gunicorn | Runs the Flask app on Render |
| Render | Hosts the site online |

1. The browser asks for the page, and Flask sends the HTML, CSS and JavaScript.
2. The JavaScript asks for the data at `/api/dashboard`.
3. Flask reads the records from SQLite and returns them as JSON.
4. The JavaScript works out the figures and draws the charts and tables. Filters then run in the browser without contacting the server again.

The site is read-only. The database is rebuilt from `data/data.json` on every restart, so permanent changes are made in that file.

## Run it on your computer

```bash
pip install -r requirements.txt
python server.py
```

Open `http://localhost:5000/`.

## API

| Address | What it returns |
| --- | --- |
| `/api/health` | Whether the server is running |
| `/api/dashboard` | All data used by the site |
| `/api/colleges` | The colleges in the data |
| `/api/search?q=google` | Matching colleges, branches, companies and years |
| `/api/summary?year=2025-26&branch=CE` | Placement rate, packages and company counts |
| `/api/companies?search=google` | Company visits |
| `/api/placements?page=1&per_page=50` | Placement records, page by page |

`summary`, `companies` and `placements` accept `college`, `year`, `branch` and `company`.

## How figures are worked out

- **Placement rate** is students placed divided by eligible students. A branch with no records for a year is left out of both numbers.
- **Packages** are yearly CTC in lakhs of rupees (LPA). Undisclosed packages are left out of averages, but the student still counts as placed.
- **Companies** are counted in three separate ways: visited, made offers, and hired students.
- **Unknown values** show as N/A, never as zero.
- With a company picked, the rate becomes the share of eligible students that company hired.

## Use real data or add a college

Edit `data/data.json`:

1. In `colleges`, set `college_name`, `location` and `category`. Add one entry per college, each with its own `college_id`.
2. Add rows with that `college_id` to `years_summary`, `branch_cohorts`, `companies` and `placements`. Use `null` for anything unknown.
3. Set `is_demo` to `false` in `meta` only when every record is verified.

College comparison and a college filter appear by themselves once there is a second college.

## Deploy on Render

Create a Python **Web Service** from this repository:

- Build command: `pip install -r requirements.txt`
- Start command: `gunicorn server:app`
- Health check path: `/api/health`
