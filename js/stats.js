/* All placement calculations live here. Nothing in this file touches the page.

   A "cohort" is one branch, at one college, in one academic year. Filters choose
   cohorts; placements and company drives then follow from the chosen cohorts. */

export const METRICS = {
  highest: { label: "Highest package", unit: "lpa" },
  average: { label: "Average package", unit: "lpa" },
  median: { label: "Median package", unit: "lpa" },
  pct: { label: "Placement rate", unit: "pct" },
  placed: { label: "Students placed", unit: "num" },
  eligible: { label: "Eligible students", unit: "num" },
  visited: { label: "Companies visited", unit: "num" },
};

export const emptyFilters = () => ({
  college: [], location: [], category: [], year: [], branch: [], company: [],
  internship: false,
  ranges: {}, // for example { average: { min: 8, max: null } }
});

const keyOf = (college, branch, year) => `${college}|${branch}|${year}`;
const isMissing = (cohort) => cohort.data_status.toUpperCase() === "DATA NOT AVAILABLE";
const unique = (list) => new Set(list).size;

/* ---------- load ---------- */
export function prepare(raw) {
  const collegeById = new Map(raw.colleges.map((c) => [c.college_id, c]));
  const branchByCode = new Map(raw.meta.branches.map((b) => [b.code, b]));
  const statusByYear = new Map(raw.years_summary.map((y) => [y.academic_year, y.cycle_status]));

  const cohorts = raw.branch_cohorts.map((c) => ({
    ...c,
    key: keyOf(c.college_id, c.branch_code, c.academic_year),
    college_name: collegeById.get(c.college_id).college_name,
    missing: isMissing(c),
  }));
  const placements = raw.placements.map((p) => ({ ...p, key: keyOf(p.college_id, p.branch_code, p.academic_year) }));
  const drives = raw.companies.map((d) => ({
    ...d,
    college_name: collegeById.get(d.college_id).college_name,
    targetKeys: d.branches_targeted.map((b) => keyOf(d.college_id, b, d.academic_year)),
    offerKeys: d.branches_offered.map((b) => keyOf(d.college_id, b, d.academic_year)),
    hireKeys: d.branches_recruited.map((b) => keyOf(d.college_id, b, d.academic_year)),
  }));

  const db = {
    meta: raw.meta, notes: raw.data_notes, colleges: raw.colleges, branches: raw.meta.branches,
    years: raw.meta.years, collegeById, branchByCode, statusByYear, cohorts, placements, drives,
    companyNames: [...new Set(drives.map((d) => d.company_name))].sort((a, b) => a.localeCompare(b)),
  };
  // Full figures for each cohort, used by the "at least / at most" filters.
  const all = { cohorts, placements, drives, narrowed: false };
  db.full = new Map(cohorts.map((c) => [c.key, summarise(slice(all, { college: c.college_id, branch: c.branch_code, year: c.academic_year }))]));
  return db;
}

export const isOngoing = (db, year) => db.statusByYear.get(year) === "Ongoing";

/* ---------- filter ---------- */
const accepts = (list, value) => !list.length || list.includes(value);

function pick(set, cohorts) {
  const keys = new Set(cohorts.map((c) => c.key));
  return {
    ...set,
    cohorts,
    keys,
    placements: set.placements.filter((p) => keys.has(p.key)),
    drives: set.drives.filter((d) => [...d.targetKeys, ...d.offerKeys, ...d.hireKeys].some((k) => keys.has(k))),
  };
}

export function applyFilters(db, f) {
  const cohorts = db.cohorts.filter((c) => {
    const college = db.collegeById.get(c.college_id);
    if (!accepts(f.college, c.college_id) || !accepts(f.year, c.academic_year) || !accepts(f.branch, c.branch_code)) return false;
    if (!accepts(f.location, college.location) || !accepts(f.category, college.category)) return false;
    return Object.entries(f.ranges).every(([metric, { min, max }]) => {
      const value = db.full.get(c.key)[metric];
      if (value === null) return false; // unknown figures cannot satisfy a limit
      return (min === null || value >= min) && (max === null || value <= max);
    });
  });

  const set = pick({ placements: db.placements, drives: db.drives, narrowed: false }, cohorts);
  if (f.company.length) {
    set.placements = set.placements.filter((p) => f.company.includes(p.company_name));
    set.drives = set.drives.filter((d) => f.company.includes(d.company_name));
    set.narrowed = true;
  }
  if (f.internship) {
    set.placements = set.placements.filter((p) => p.offer_type === "Internship+FTE");
    const seen = new Set(set.placements.map((p) => `${p.college_id}|${p.academic_year}|${p.company_name}`));
    set.drives = set.drives.filter((d) => seen.has(`${d.college_id}|${d.academic_year}|${d.company_name}`));
    set.narrowed = true;
  }
  return set;
}

/** Narrow a set to one college, branch and/or year. Leave a field out to keep all. */
export function slice(set, { college, branch, year }) {
  return pick(set, set.cohorts.filter((c) =>
    (!college || c.college_id === college) && (!branch || c.branch_code === branch) && (!year || c.academic_year === year)));
}

/* ---------- summarise ---------- */
export function percentile(sorted, p) {
  if (!sorted.length) return null;
  const at = (sorted.length - 1) * p;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  return low === high ? sorted[low] : sorted[low] * (high - at) + sorted[high] * (at - low);
}

export function summarise(set) {
  const known = set.cohorts.filter((c) => !c.missing);
  const packages = set.placements.map((p) => p.package_lpa).filter((v) => v !== null).sort((a, b) => a - b);
  const eligible = known.length ? known.reduce((sum, c) => sum + (c.eligible_students || 0), 0) : null;
  const placed = known.length ? set.placements.length : null;
  const touches = (list) => list.some((k) => set.keys.has(k));
  const count = (test) => {
    const n = unique(set.drives.filter(test).map((d) => d.company_name));
    return n === 0 && !known.length ? null : n; // no records is "not available", not zero
  };
  return {
    eligible,
    placed,
    pct: eligible ? (placed / eligible) * 100 : null,
    highest: packages.length ? packages[packages.length - 1] : null,
    average: packages.length ? packages.reduce((a, b) => a + b, 0) / packages.length : null,
    median: percentile(packages, 0.5),
    lowest: packages.length ? packages[0] : null,
    q1: percentile(packages, 0.25),
    q3: percentile(packages, 0.75),
    disclosed: packages.length,
    undisclosed: set.placements.length - packages.length,
    visited: count((d) => d.visited && touches(d.targetKeys)),
    offered: count((d) => touches(d.offerKeys)),
    recruited: count((d) => touches(d.hireKeys)),
    missing: set.cohorts.filter((c) => c.missing),
  };
}

export const yearsIn = (db, set) => db.years.filter((y) => set.cohorts.some((c) => c.academic_year === y));
export const branchesIn = (db, set) => db.branches.filter((b) => set.cohorts.some((c) => c.branch_code === b.code));
export const collegesIn = (db, set) => db.colleges.filter((c) => set.cohorts.some((x) => x.college_id === c.college_id));

/** One row per year, with the change from the year before it. */
export function byYear(db, set) {
  let previous = null;
  return yearsIn(db, set).map((year) => {
    const row = { year, ongoing: isOngoing(db, year), ...summarise(slice(set, { year })) };
    const follows = previous && db.years.indexOf(year) === db.years.indexOf(previous.year) + 1;
    const change = (m) => (follows && !row.ongoing && row[m] !== null && previous[m] !== null ? row[m] - previous[m] : null);
    row.change = Object.fromEntries(Object.keys(METRICS).map((m) => [m, change(m)]));
    previous = row;
    return row;
  });
}

export const byBranch = (db, set) =>
  branchesIn(db, set).map((b) => ({ ...b, ...summarise(slice(set, { branch: b.code })), statusText: status(db, slice(set, { branch: b.code })) }));

/** One row per company across everything in the set. */
export function byCompany(db, set) {
  const rows = new Map();
  for (const d of set.drives) {
    if (!rows.has(d.company_name)) {
      rows.set(d.company_name, { name: d.company_name, sector: d.sector, years: new Set(), colleges: new Set(), branches: new Set(), hires: null, received: null, advertised: null });
    }
    const row = rows.get(d.company_name);
    row.years.add(d.academic_year);
    row.colleges.add(d.college_id);
    d.branches_recruited.forEach((b, i) => { if (set.keys.has(d.hireKeys[i])) row.branches.add(b); });
    if (d.students_hired !== null) row.hires = row.hires ?? 0;
    if (d.offered_ctc_lpa !== null) row.advertised = Math.max(row.advertised ?? 0, d.offered_ctc_lpa);
  }
  for (const p of set.placements) {
    const row = rows.get(p.company_name);
    if (!row) continue;
    row.hires = (row.hires ?? 0) + 1;
    if (p.package_lpa !== null) row.received = Math.max(row.received ?? 0, p.package_lpa);
  }
  return [...rows.values()].map((r) => ({
    ...r,
    highest: r.received ?? r.advertised, // the advertised figure only stands in when no student package is known
    years: db.years.filter((y) => r.years.has(y)),
    branches: db.branches.map((b) => b.code).filter((b) => r.branches.has(b)),
    colleges: r.colleges.size,
  }));
}

/** Students this company hired from the cohorts in the set; null when not reported. */
export const hiresOf = (set, drive) =>
  drive.students_hired === null
    ? null
    : set.placements.filter((p) => p.company_name === drive.company_name && p.college_id === drive.college_id && p.academic_year === drive.academic_year).length;

export function status(db, set) {
  const missing = set.cohorts.filter((c) => c.missing).length;
  if (missing && missing === set.cohorts.length) return "Not available";
  if (set.placements.some((p) => p.package_lpa === null)) return "Some packages undisclosed";
  if (missing) return "Partly available";
  if (set.cohorts.some((c) => isOngoing(db, c.academic_year))) return "Includes ongoing year";
  return "Complete";
}
