# COLLEGE PLACEMENT DATA ANALYSIS

A production-ready, Web-Brutalist, multi-year and branch-wise interactive college placement analytics project (`2022-23` to `2026-27`). Converts raw Excel placement-cell records into a clean Python/Pandas pipeline, SQL analytical schema, Matplotlib/Seaborn static report charts, a Power BI reproduction guide, and a zero-backend Chart.js web dashboard.

> **IMPORTANT:** This repository ships with a clearly labeled **DEMO dataset** (`DEMO DATA, REPLACE WITH VERIFIED PLACEMENT-CELL RECORDS`) containing deliberate missing values (`N/A` / `DATA NOT AVAILABLE`) to verify zero-imputation handling. Follow Section 3 below to plug in your verified college placement-cell records.

---

## 1. Project Structure

```text
c:\Course Project 1\
├── index.html                      # Main web dashboard (Chart.js 4.4.3 via cdnjs)
├── styles.css                      # Brutalist design system (light & dark mode + print styles)
├── app.js                          # Interactive filtering, KPI, YoY, charts, sort/search & CSV export
├── standalone/
│   └── index.html                  # Single-file self-contained dashboard (CSS, JS & data inlined)
├── data/
│   ├── placement_template.xlsx     # 4-sheet Excel template (Years, Branches, Companies, Placements)
│   ├── cleaned_placements.csv      # Cleaned student-level export produced by Python pipeline
│   └── data.json                   # Dashboard JSON dataset consumed by app.js
├── python/
│   ├── requirements.txt            # pandas, openpyxl, matplotlib, seaborn
│   ├── bootstrap_demo_data.py      # Pure-stdlib demo generator for Excel + JSON + CSV
│   ├── clean_and_analyze.py        # Production Pandas/OpenPyXL cleaning & LPA normalization pipeline
│   ├── report_charts.py            # Matplotlib/Seaborn static PNG chart generator
│   └── build_standalone.py         # Bundles index.html + styles.css + app.js + data.json into 1 file
├── sql/
│   ├── schema.sql                  # Relational schema (years, branches, branch_cohorts, companies, placements)
│   └── queries.sql                 # Key analytical queries (placement %, median CTC, company funnel, top recruiters)
├── powerbi/
│   └── POWERBI_GUIDE.md            # Data model, relationships, DAX measures & slicer guide
└── README.md
```

---

## 2. Core Data Rules Implemented

1. **Annual CTC in LPA Everywhere**: All salary metrics are standardized to Annual Cost-to-Company in Lakhs Per Annum (`1.00 LPA = ₹1,00,000/yr`). `clean_and_analyze.py` automatically normalizes mixed raw units (`12.5 LPA`, `850000 INR`, `55000/month`) into LPA.
2. **Three Strictly Separate Company Counts**:
   - **(A) Visited**: Distinct organizations that conducted drives on campus.
   - **(B) Made Offers**: Distinct organizations that extended ≥ 1 formal job offer.
   - **(C) Actually Recruited**: Distinct organizations with ≥ 1 accepted student hire.
3. **Zero Imputation**: Missing cohorts (`DATA NOT AVAILABLE`), pending results, and undisclosed CTCs remain `null` (`N/A`) and are surfaced in the **08 Data Notes & Missing Data Audit** panel.

---

## 3. Replacing Demo Data with Verified Placement Records

1. Open `data/placement_template.xlsx` in Excel or LibreOffice Calc.
2. Fill in the four sheets using the exact existing header row:
   - **`Years`**: `academic_year`, `cycle_status`, `companies_visited`, `companies_offered`, `companies_recruited`, `notes`
   - **`Branches`**: `academic_year`, `branch_code`, `branch_name`, `intake_strength`, `eligible_students`, `data_status`, `notes`
     - Set `data_status` to `DATA NOT AVAILABLE` for any branch/year without verified numbers (leave `eligible_students` blank).
   - **`Companies`**: `company_id`, `academic_year`, `company_name`, `sector`, `tier`, `branches_targeted`, `branches_offered`, `branches_recruited`, `visited`, `offers_made`, `students_hired`, `offered_ctc_raw`, `offered_ctc_lpa`, `data_status`, `notes`
   - **`Placements`**: `record_id`, `academic_year`, `student_uid`, `branch_code`, `placement_status`, `company_name`, `offer_count`, `package_raw`, `package_lpa`, `job_role`, `offer_type`, `notes`
3. Install Python dependencies (Python 3.10+ recommended):
   ```bash
   pip install -r python/requirements.txt
   ```
4. Run the cleaning pipeline with `--verified` (removes the `DEMO DATA` warning banner) and `--rebuild-standalone` (updates `standalone/index.html`):
   ```bash
   python python/clean_and_analyze.py --input data/placement_template.xlsx --verified --rebuild-standalone
   ```
5. *(Optional)* Generate static high-resolution PNG charts for reports/presentations into `reports/charts/`:
   ```bash
   python python/report_charts.py
   ```

---

## 4. Running Locally

### With the backend (Flask + SQLite)

```bash
pip install -r requirements.txt
python server.py
```

Then open `http://localhost:5000/`. `server.py` loads `data/data.json` into SQLite when it starts.

| Address | What it returns |
| --- | --- |
| `/api/health` | Whether the server is running |
| `/api/dashboard` | All data used by the dashboard |
| `/api/summary?year=2025-26&branch=CE` | Placement %, packages and company counts |
| `/api/companies?search=google` | Company drives |
| `/api/placements?page=1&per_page=50` | Placement records, page by page |

`summary`, `companies` and `placements` all accept `year`, `branch` and `company`.

### Without the backend

Because browsers block `fetch('data/data.json')` over `file://`, choose either option:

- **Option A (Recommended for local preview with live `data.json`)**:
  ```bash
  python -m http.server 8000
  ```
  Then open `http://localhost:8000/`.
- **Option B (Zero-server single file)**:
  Open `standalone/index.html` directly in any browser.

---

## 5. Deployment Instructions

### Render (with the backend)
Create a **Web Service** from this repository with runtime **Python**:
- Build command: `pip install -r requirements.txt`
- Start command: `gunicorn server:app`
- Health check path: `/api/health`

### A. GitHub Pages
1. Push the repository to GitHub (ensure `index.html`, `styles.css`, `app.js`, and `data/data.json` are committed).
2. Go to **Repository Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
4. Choose branch `main` and folder `/ (root)`, then click **Save**.
5. Your dashboard will be live at `https://<username>.github.io/<repo-name>/`.

### B. Netlify (Drag-and-Drop)
1. Ensure you have run `python python/build_standalone.py` (or keep the full folder ready).
2. Log in to [app.netlify.com](https://app.netlify.com/) and open **Sites**.
3. Drag and drop **either**:
   - The entire project folder (must contain `index.html`, `styles.css`, `app.js`, and `data/data.json`), **OR**
   - Just the `standalone/` folder (which contains the self-contained `index.html`).
4. Netlify immediately publishes a live HTTPS URL with zero build steps required.

### C. Vercel
1. Install Vercel CLI (`npm i -g vercel`) or connect your GitHub repository at [vercel.com/new](https://vercel.com/new).
2. Framework Preset: **Other** (static site).
3. Build Command: *(leave empty)*; Output Directory: `.` (root).
4. Deploy with:
   ```bash
   vercel --prod
   ```
