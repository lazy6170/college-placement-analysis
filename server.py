"""Backend for the College Placement dashboard.

On start-up it loads data/data.json into a SQLite database, then serves:
  /                 the dashboard page
  /api/health       is the server running?
  /api/dashboard    everything the dashboard needs
  /api/colleges     the colleges in the data
  /api/search       find colleges, branches, companies and years   (?q=)
  /api/summary      placement %, packages and counts
  /api/companies    company drives                     (also &search=)
  /api/placements   placement records, page by page    (also &page= &per_page=)

summary, companies and placements all accept ?college= &year= &branch= &company=
"""
import json
import os
import sqlite3
import statistics
import tempfile
from pathlib import Path

from flask import Flask, abort, g, jsonify, request, send_from_directory

BASE = Path(__file__).resolve().parent
DATA_FILE = BASE / "data" / "data.json"
TABLES = ["colleges", "years_summary", "branch_cohorts", "companies", "placements", "data_notes"]
LIST_COLUMNS = {"branches_targeted", "branches_offered", "branches_recruited"}

app = Flask(__name__, static_folder=None)
app.json.sort_keys = False


# ---------------------------------------------------------------- database
def build_database():
    """Create a fresh SQLite file from data.json and return its path."""
    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    handle, path = tempfile.mkstemp(suffix=".sqlite")
    os.close(handle)
    db = sqlite3.connect(path)
    db.execute("CREATE TABLE meta (json TEXT)")
    db.execute("INSERT INTO meta VALUES (?)", [json.dumps(data["meta"])])
    for table in TABLES:
        rows = data[table]
        columns = list(rows[0])
        db.execute(f"CREATE TABLE {table} ({', '.join(columns)})")
        marks = ", ".join("?" for _ in columns)
        db.executemany(
            f"INSERT INTO {table} VALUES ({marks})",
            [[json.dumps(r[c]) if c in LIST_COLUMNS else r[c] for c in columns] for r in rows],
        )
    db.execute("CREATE INDEX idx_placements ON placements (academic_year, branch_code)")
    db.commit()
    db.close()
    return path


DB_PATH = build_database()


def query(sql, params=()):
    """Run a SELECT and return a list of dictionaries."""
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
    rows = []
    for row in g.db.execute(sql, params):
        item = dict(row)
        for col in LIST_COLUMNS & item.keys():
            item[col] = json.loads(item[col])
        if "visited" in item:
            item["visited"] = bool(item["visited"])
        rows.append(item)
    return rows


@app.teardown_appcontext
def close_db(_error):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def get_meta():
    return json.loads(query("SELECT json FROM meta")[0]["json"])


# ---------------------------------------------------------------- filters
def read_filters():
    """Read college/year/branch/company from the URL. Missing or ALL means no filter."""
    meta = get_meta()
    filters = {}
    for name in ("college", "year", "branch", "company"):
        value = request.args.get(name, "").strip()
        filters[name] = None if value.upper() in ("", "ALL") else value
    if filters["branch"]:
        filters["branch"] = filters["branch"].upper()
    if filters["college"]:
        filters["college"] = filters["college"].upper()
        ids = [c["college_id"] for c in query("SELECT college_id FROM colleges")]
        if filters["college"] not in ids:
            abort(400, f"Unknown college. Use one of: {', '.join(ids)}")
    if filters["year"] and filters["year"] not in meta["years"]:
        abort(400, f"Unknown year. Use one of: {', '.join(meta['years'])}")
    codes = [b["code"] for b in meta["branches"]]
    if filters["branch"] and filters["branch"] not in codes:
        abort(400, f"Unknown branch. Use one of: {', '.join(codes)}")
    return filters


def make_where(filters, columns):
    """Build a safe WHERE clause. Values go in as ? parameters, never as text."""
    parts, params = [], []
    for name, column in columns.items():
        if filters[name]:
            parts.append(f"{column} = ?")
            params.append(filters[name])
    return (" WHERE " + " AND ".join(parts) if parts else ""), params


PLACEMENT_COLUMNS = {"college": "college_id", "year": "academic_year", "branch": "branch_code", "company": "company_name"}


def find_companies(filters):
    where, params = make_where(
        filters, {"college": "college_id", "year": "academic_year", "company": "company_name"}
    )
    rows = query("SELECT * FROM companies" + where + " ORDER BY company_id", params)
    branch = filters["branch"]
    if branch:
        rows = [r for r in rows if any(branch in r[c] for c in LIST_COLUMNS)]
    return rows


def page_number(name, default, maximum):
    try:
        value = int(request.args.get(name, default))
    except ValueError:
        abort(400, f"{name} must be a whole number")
    if not 1 <= value <= maximum:
        abort(400, f"{name} must be between 1 and {maximum}")
    return value


# ---------------------------------------------------------------- API
@app.get("/api/health")
def health():
    return jsonify(status="ok", placements=query("SELECT COUNT(*) AS n FROM placements")[0]["n"])


@app.get("/api/dashboard")
def dashboard():
    result = {"meta": get_meta()}
    for table in TABLES:
        result[table] = query(f"SELECT * FROM {table} ORDER BY rowid")
    return jsonify(result)


@app.get("/api/colleges")
def colleges():
    rows = query("SELECT * FROM colleges ORDER BY college_name")
    return jsonify(count=len(rows), colleges=rows)


@app.get("/api/search")
def search():
    text = request.args.get("q", "").strip().lower()
    if not text:
        abort(400, "Add a search term, for example /api/search?q=google")
    meta = get_meta()
    names = [r["company_name"] for r in query("SELECT DISTINCT company_name FROM companies ORDER BY company_name")]
    return jsonify(
        query=text,
        colleges=[c for c in query("SELECT * FROM colleges") if text in c["college_name"].lower()],
        branches=[b for b in meta["branches"] if text in b["name"].lower() or text in b["code"].lower()],
        companies=[n for n in names if text in n.lower()],
        years=[y for y in meta["years"] if text in y],
    )


@app.get("/api/summary")
def summary():
    filters = read_filters()
    where, params = make_where(filters, PLACEMENT_COLUMNS)
    packages_all = [r["package_lpa"] for r in query("SELECT package_lpa FROM placements" + where, params)]
    packages = [p for p in packages_all if p is not None]

    where, params = make_where(
        filters, {"college": "college_id", "year": "academic_year", "branch": "branch_code"}
    )
    cohorts = query("SELECT * FROM branch_cohorts" + where, params)
    known = [c for c in cohorts if c["data_status"].upper() != "DATA NOT AVAILABLE"]
    # Missing cohorts are reported as null, never guessed.
    eligible = sum(c["eligible_students"] or 0 for c in known) if known else None
    placed = len(packages_all) if known else None

    companies = find_companies(filters)
    branch = filters["branch"]

    def count(test):
        return len({c["company_name"] for c in companies if test(c)})

    if branch:
        funnel = {
            "visited": count(lambda c: c["visited"] and branch in c["branches_targeted"]),
            "made_offers": count(lambda c: branch in c["branches_offered"]),
            "recruited": count(lambda c: branch in c["branches_recruited"]),
        }
    else:
        funnel = {
            "visited": count(lambda c: c["visited"]),
            "made_offers": count(lambda c: (c["offers_made"] or 0) > 0),
            "recruited": count(lambda c: (c["students_hired"] or 0) > 0),
        }

    return jsonify(
        filters=filters,
        is_demo=get_meta()["is_demo"],
        eligible_students=eligible,
        placed_students=placed,
        placement_percent=round(placed / eligible * 100, 1) if eligible else None,
        package_lpa={
            "highest": max(packages) if packages else None,
            "average": round(statistics.fmean(packages), 2) if packages else None,
            "median": round(statistics.median(packages), 2) if packages else None,
        },
        companies=funnel,
    )


@app.get("/api/companies")
def companies():
    rows = find_companies(read_filters())
    search = request.args.get("search", "").strip().lower()
    if search:
        rows = [r for r in rows if search in r["company_name"].lower() or search in r["sector"].lower()]
    return jsonify(count=len(rows), companies=rows)


@app.get("/api/placements")
def placements():
    where, params = make_where(read_filters(), PLACEMENT_COLUMNS)
    page = page_number("page", 1, 100000)
    per_page = page_number("per_page", 50, 200)
    total = query("SELECT COUNT(*) AS n FROM placements" + where, params)[0]["n"]
    rows = query(
        "SELECT * FROM placements" + where + " ORDER BY record_id LIMIT ? OFFSET ?",
        params + [per_page, (page - 1) * per_page],
    )
    return jsonify(total=total, page=page, per_page=per_page, placements=rows)


@app.errorhandler(400)
@app.errorhandler(404)
@app.errorhandler(500)
def show_error(error):
    return jsonify(error=error.description), error.code


# ---------------------------------------------------------------- website
@app.get("/")
def home():
    return send_from_directory(BASE, "index.html")


@app.get("/styles.css")
def styles():
    return send_from_directory(BASE, "styles.css")


@app.get("/js/<path:name>")
def scripts(name):
    return send_from_directory(BASE / "js", name)


@app.get("/assets/<path:name>")
def assets(name):
    return send_from_directory(BASE / "assets", name, max_age=60 * 60 * 24 * 30)


if __name__ == "__main__":
    app.run(port=int(os.environ.get("PORT", 5000)))
