/* The four sections and their detail pages. Each function returns the HTML for <main>. */
import { METRICS, slice, summarise, byYear, byBranch, byCompany, yearsIn, collegesIn, isOngoing, status, hiresOf, applyFilters } from "./stats.js";
import { html, href, chart, table, figures, yearSection, compareTool, metricColumns, options, plain, full, value, rateLabel } from "./components.js";

/* ---------- shared ---------- */
const newestFinished = (db, years) => [...years].reverse().find((y) => !isOngoing(db, y)) || years[years.length - 1];

/** The year shown in single-year figures: the reader's choice, or the latest finished year. */
export function periodOf({ db, set, period }) {
  const years = yearsIn(db, set);
  return period === "all" || years.includes(period) ? period : newestFinished(db, years);
}
const atPeriod = (ctx, set = ctx.set) => (periodOf(ctx) === "all" ? set : slice(set, { year: periodOf(ctx) }));

function heading(ctx, title, text, { back, period = true } = {}) {
  const { db, set } = ctx;
  const years = yearsIn(db, set);
  return html`${back && html`<nav class="crumb" aria-label="Breadcrumb"><a href="${href(back[0])}">${back[1]}</a></nav>`}
  <header class="page-head"><div><h1 tabindex="-1">${title}</h1>${text && html`<p>${text}</p>`}</div>
    ${period && years.length > 1 && html`<label class="period">Year shown<select id="period">${options([...years.map((y) => [y, isOngoing(db, y) ? `${y} (ongoing)` : y]), ["all", "All years combined"]], periodOf(ctx))}</select></label>`}
  </header>`;
}

function headline(ctx, set) {
  const period = periodOf(ctx);
  const part = atPeriod(ctx, set);
  // Use every year, not only the filtered ones, so the previous year can be found.
  const widened = applyFilters(ctx.db, { ...ctx.filters, year: [] });
  const keep = new Set(set.cohorts.map((c) => `${c.college_id}|${c.branch_code}`));
  const history = slice({ ...widened, cohorts: widened.cohorts.filter((c) => keep.has(`${c.college_id}|${c.branch_code}`)) }, {});
  const change = period === "all" ? {} : byYear(ctx.db, history).find((r) => r.year === period)?.change;
  return html`<section aria-label="Main figures">${figures(part, summarise(part), change)}${gapNote(ctx, part)}</section>`;
}

function gapNote({ db }, part) {
  const missing = part.cohorts.filter((c) => c.missing).map((c) => `${db.branchByCode.get(c.branch_code).name} ${c.academic_year}`);
  const hidden = part.placements.filter((p) => p.package_lpa === null).length;
  const live = db.years.filter((y) => isOngoing(db, y) && part.cohorts.some((c) => c.academic_year === y));
  const lines = [
    missing.length && `No records for ${missing.join(" or ")}, so ${missing.length > 1 ? "they are" : "it is"} left out of the placement rate.`,
    hidden && `${hidden} placed students have no disclosed package. They count as placed but not in package figures.`,
    live.length && `${live.join(", ")} is still in progress, so its figures will change.`,
  ].filter(Boolean);
  return lines.length ? html`<p class="hint">${lines.join(" ")}</p>` : "";
}

const branchLink = (code, name) => html`<a href="${href(`branches/${code}`)}">${name}</a>`;
const companyLink = (name) => html`<a href="${href(`companies/${encodeURIComponent(name)}`)}">${name}</a>`;
const collegeLink = (c) => html`<a href="${href(`colleges/${c.college_id}`)}">${c.college_name}</a>`;

function branchCharts(set, rows, id) {
  const labels = rows.map((r) => r.code);
  return html`<div class="grid">
    ${chart({ id: `${id}-rate`, kind: "bar", horizontal: true, title: `${rateLabel(set)} by branch`, axis: "Branch", labels, unit: "pct", series: [{ name: rateLabel(set), data: rows.map((r) => r.pct) }] })}
    ${chart({ id: `${id}-pay`, kind: "bar", title: "Packages by branch", axis: "Branch", labels, unit: "lpa", series: ["highest", "average", "median"].map((k) => ({ name: METRICS[k].label.split(" ")[0], data: rows.map((r) => r[k]) })) })}
  </div>`;
}

const branchTable = (set, rows, id, title) => table({
  id, title, rows, sort: { key: "pct", dir: "desc" },
  columns: [{ key: "name", label: "Branch", value: (r) => r.name, show: (r) => branchLink(r.code, r.name) },
    ...metricColumns(["pct", "placed", "eligible", "highest", "average", "median", "visited"]).map((c) => (c.key === "pct" ? { ...c, label: rateLabel(set) } : c)),
    { key: "status", label: "Data", value: (r) => r.statusText }],
});

function histogram(db, set, id) {
  const known = set.placements.filter((p) => p.package_lpa !== null);
  const bins = db.meta.histogram_bins;
  return chart({ id, kind: "bar", title: "How packages are spread", note: "Number of students in each package range.", axis: "Package range", labels: bins.map((b) => b.label.replace(" LPA", "")), unit: "num",
    series: [{ name: "Students", data: known.length ? bins.map((b) => known.filter((p) => p.package_lpa >= b.min && p.package_lpa < b.max).length) : bins.map(() => null) }] });
}

export const emptyPage = (title, text) => html`<header class="page-head"><div><h1 tabindex="-1">${title}</h1><p>${text}</p></div></header>
  <button type="button" class="btn btn-main" data-clear-all>Clear all filters</button>`;

/* ---------- overview ---------- */
export function overview(ctx) {
  const { db, set } = ctx;
  const part = atPeriod(ctx);
  const period = periodOf(ctx);
  const when = period === "all" ? "all years" : period;
  const branches = byBranch(db, part);
  const top = (rows, k) => rows.filter((r) => r[k] !== null).sort((a, b) => b[k] - a[k])[0];
  const byAverage = top(branches, "average");
  const byRate = top(branches, "pct");
  const recruiter = top(byCompany(db, part), "hires");
  const bestYear = top(byYear(db, set).filter((r) => !r.ongoing), "pct");
  const noHires = part.drives.filter((d) => d.visited && (d.offers_made === 0 || d.students_hired === 0)).length;
  const best = part.placements.filter((p) => p.package_lpa !== null).sort((a, b) => b.package_lpa - a.package_lpa)[0];
  const colleges = collegesIn(db, set);
  const facts = [
    byAverage && ["Which branch has the highest average package?", html`${branchLink(byAverage.code, byAverage.name)}, ${full(byAverage.average, "lpa")}`],
    byRate && [`Which branch has the highest ${set.narrowed ? "share of students" : "placement rate"}?`, html`${branchLink(byRate.code, byRate.name)}, ${plain(byRate.pct, "pct")}`],
    best && ["Who made the highest offer?", html`${companyLink(best.company_name)}, ${full(best.package_lpa, "lpa")} in ${db.branchByCode.get(best.branch_code).name}`],
    recruiter && ["Which company hired the most students?", html`${companyLink(recruiter.name)}, ${plain(recruiter.hires, "num")} students`],
    !set.narrowed && ["How many company visits ended with no hires?", `${noHires} of ${part.drives.filter((d) => d.visited).length}`],
    bestYear && ["Which finished year had the best rate?", `${bestYear.year}, ${plain(bestYear.pct, "pct")}`],
  ].filter(Boolean);

  return html`${heading(ctx, "Placement overview", `${colleges.length === 1 ? colleges[0].college_name : `${colleges.length} colleges`}, ${branches.length} ${branches.length === 1 ? "branch" : "branches"}. Showing ${when}.`)}
    ${headline(ctx, set)}
    <section class="split"><div><h2>Quick answers</h2><p class="hint">For ${when}, unless a year is named.</p><dl class="facts">${facts.map(([q, a]) => html`<div><dt>${q}</dt><dd>${a}</dd></div>`)}</dl></div>
      ${histogram(db, part, "overview-spread")}</section>
    <section><h2>Changes through the years</h2>${yearSection(db, set, "overview")}</section>
    <section><h2>Branches, ${when}</h2>${branchCharts(part, branches, "overview-branch")}</section>
    ${colleges.length > 1 && html`<section><h2>Colleges, ${when}</h2>${collegeCharts(ctx, part, colleges, "overview-college")}</section>`}
    <section class="page-actions"><button type="button" class="btn" data-print>Print or save as PDF</button></section>`;
}

/* ---------- colleges ---------- */
const collegeRows = (ctx, part, colleges) => colleges.map((c) => ({ ...c, ...summarise(slice(part, { college: c.college_id })), years: yearsIn(ctx.db, slice(ctx.set, { college: c.college_id })) }));

function collegeCharts(ctx, part, colleges, id) {
  const rows = collegeRows(ctx, part, colleges);
  const labels = rows.map((r) => r.college_name);
  return html`<div class="grid">
    ${chart({ id: `${id}-rate`, kind: "bar", horizontal: true, title: `${rateLabel(part)} by college`, axis: "College", labels, unit: "pct", series: [{ name: rateLabel(part), data: rows.map((r) => r.pct) }] })}
    ${chart({ id: `${id}-pay`, kind: "bar", horizontal: true, title: "Average package by college", axis: "College", labels, unit: "lpa", series: [{ name: "Average package", data: rows.map((r) => r.average) }] })}
  </div>`;
}

export function collegesPage(ctx) {
  const { db, set } = ctx;
  const colleges = collegesIn(db, set);
  const part = atPeriod(ctx);
  const several = colleges.length > 1;
  return html`${heading(ctx, "Colleges", "Open a college to see its full placement record.")}
    ${db.colleges.length === 1 && html`<p class="notice">The data holds one college so far, with no location or category recorded. College-against-college comparison appears here once a second college is added.</p>`}
    <section>${table({
      id: "colleges", title: "All colleges", rows: collegeRows(ctx, part, colleges), sort: { key: "name", dir: "asc" }, search: several && "Search colleges", searchText: (r) => `${r.college_name} ${r.location || ""} ${r.category || ""}`, pageSize: 15,
      columns: [{ key: "name", label: "College", value: (r) => r.college_name, show: collegeLink }, { key: "location", label: "Location", value: (r) => r.location },
        ...metricColumns(["pct", "placed", "eligible", "highest", "average", "median", "visited"]), { key: "years", label: "Years on record", value: (r) => (r.years.length > 1 ? `${r.years[0]} to ${r.years[r.years.length - 1]}` : r.years[0]) }],
    })}</section>
    ${several && html`<section>${collegeCharts(ctx, part, colleges, "colleges")}</section>`}
    <section><h2>${several ? "Compare colleges" : "Compare years and branches"}</h2>${compareTool(db, set, "colleges", periodOf(ctx))}</section>`;
}

export function collegePage(ctx) {
  const { db } = ctx;
  const college = db.collegeById.get(ctx.id);
  const set = slice(ctx.set, { college: ctx.id });
  if (!set.cohorts.length) return emptyPage(college.college_name, "The current filters leave no records for this college.");
  const inner = { ...ctx, set };
  const part = atPeriod(inner);
  const rows = byBranch(db, part);
  const when = periodOf(inner) === "all" ? "all years" : periodOf(inner);
  const notes = db.notes.filter((n) => n.college_id === ctx.id && n.severity !== "Methodology Rule" && set.cohorts.some((c) => n.scope.includes(c.academic_year)));
  return html`${heading(inner, college.college_name, null, { back: ["colleges", "Colleges"] })}
    <dl class="details"><div><dt>Location</dt><dd>${college.location || "Not recorded"}</dd></div><div><dt>Category</dt><dd>${college.category || "Not recorded"}</dd></div>
      <div><dt>Branches</dt><dd>${rows.map((r, i) => html`${i > 0 && ", "}${branchLink(r.code, r.name)}`)}</dd></div></dl>
    ${headline(inner, set)}
    <section><h2>Branches, ${when}</h2>${branchCharts(part, rows, "college-branch")}${branchTable(part, rows, "college-branches", "Branch figures")}</section>
    <section><h2>Companies that visited, ${when}</h2>${companyTable(db, part, "college-companies")}</section>
    <section><h2>Placement history</h2>${yearSection(db, set, "college")}</section>
    ${notes.length > 0 && html`<section><h2>Gaps in this record</h2><dl class="facts">${notes.map((n) => html`<div><dt>${n.scope.replace(" • ", ", ")}</dt><dd>${n.detail}</dd></div>`)}</dl></section>`}`;
}

/* ---------- branches ---------- */
export function branchesPage(ctx) {
  const { db, set } = ctx;
  const part = atPeriod(ctx);
  const rows = byBranch(db, part);
  const when = periodOf(ctx) === "all" ? "all years" : periodOf(ctx);
  const many = db.colleges.length > 1;
  const records = set.cohorts.map((c) => ({ ...c, name: db.branchByCode.get(c.branch_code).name, ...summarise(slice(set, { college: c.college_id, branch: c.branch_code, year: c.academic_year })), statusText: status(db, slice(set, { college: c.college_id, branch: c.branch_code, year: c.academic_year })) }));
  const cols = metricColumns(["pct", "placed", "eligible", "highest", "average", "median", "visited"]);
  const spread = [["disclosed", "Packages known", "num"], ["undisclosed", "Undisclosed", "num"], ["lowest", "Lowest (LPA)", "lpa"], ["q1", "Lower quarter (LPA)", "lpa"], ["median", "Median (LPA)", "lpa"], ["q3", "Upper quarter (LPA)", "lpa"], ["highest", "Highest (LPA)", "lpa"]];
  return html`${heading(ctx, "Branches", `Engineering branches side by side. Showing ${when}.`)}
    <section>${branchCharts(part, rows, "branches")}${gapNote(ctx, part)}${branchTable(part, rows, "branches", `Branch figures, ${when}`)}</section>
    <section><h2>Compare branches</h2>${compareTool(db, set, "branches", periodOf(ctx))}</section>
    <section>${table({ id: "spread", title: `Package spread, ${when}`, note: "A quarter of students got less than the lower quarter figure, and a quarter got more than the upper one.", rows, sort: { key: "median", dir: "desc" },
      columns: [{ key: "name", label: "Branch", value: (r) => r.name, show: (r) => branchLink(r.code, r.name) }, ...spread.map(([key, label, unit]) => ({ key, label, unit, value: (r) => (r.placed === null ? null : r[key]) }))] })}</section>
    <section>${table({ id: "records", title: "Every branch and year", note: "All records that match the filters.", rows: records, sort: { key: "year", dir: "desc" }, search: "Search records", searchText: (r) => `${r.name} ${r.branch_code} ${r.academic_year} ${r.college_name} ${r.statusText}`, pageSize: 10,
      columns: [{ key: "name", label: "Branch", value: (r) => r.name, show: (r) => branchLink(r.branch_code, r.name) }, { key: "year", label: "Year", value: (r) => r.academic_year }, many && { key: "college", label: "College", value: (r) => r.college_name, show: collegeLink }, ...cols, { key: "status", label: "Data", value: (r) => r.statusText }].filter(Boolean) })}</section>`;
}

export function branchPage(ctx) {
  const { db } = ctx;
  const branch = db.branchByCode.get(ctx.id);
  const set = slice(ctx.set, { branch: ctx.id });
  if (!set.cohorts.length) return emptyPage(branch.name, "The current filters leave no records for this branch.");
  const inner = { ...ctx, set };
  const part = atPeriod(inner);
  const when = periodOf(inner) === "all" ? "all years" : periodOf(inner);
  const colleges = collegesIn(db, set);
  return html`${heading(inner, branch.name, `Placement record for ${branch.code}. Showing ${when}.`, { back: ["branches", "Branches"] })}
    ${headline(inner, set)}
    <section class="split">${histogram(db, part, "branch-spread")}
      ${chart({ id: "branch-hirers", kind: "bar", horizontal: true, title: `Top recruiters, ${when}`, axis: "Company", labels: topBy(byCompany(db, part), "hires").map((c) => c.name), unit: "num", series: [{ name: "Students hired", data: topBy(byCompany(db, part), "hires").map((c) => c.hires) }] })}</section>
    ${colleges.length > 1 && html`<section><h2>${branch.name} at each college</h2>${collegeCharts(ctx, part, colleges, "branch-college")}</section>`}
    <section><h2>Changes through the years</h2>${yearSection(db, set, "branch")}</section>
    <section><h2>Companies, ${when}</h2>${companyTable(db, part, "branch-companies")}</section>`;
}

/* ---------- companies ---------- */
const topBy = (rows, key, n = 8) => rows.filter((r) => r[key] > 0).sort((a, b) => b[key] - a[key]).slice(0, n);

function companyTable(db, set, id) {
  return table({ id, title: "Company list", rows: byCompany(db, set), sort: { key: "hires", dir: "desc" }, search: "Search companies", searchText: (r) => `${r.name} ${r.sector} ${r.branches.join(" ")} ${r.years.join(" ")}`, pageSize: 10,
    columns: [{ key: "name", label: "Company", value: (r) => r.name, show: (r) => companyLink(r.name) }, { key: "sector", label: "Sector", value: (r) => r.sector }, { key: "hires", label: "Students hired", unit: "num", value: (r) => r.hires }, { key: "highest", label: "Highest package (LPA)", unit: "lpa", value: (r) => r.highest },
      { key: "branches", label: "Branches hired from", value: (r) => r.branches.join(", ") || "None" }, { key: "years", label: "Years visited", value: (r) => r.years.join(", ") }, db.colleges.length > 1 && { key: "colleges", label: "Colleges", unit: "num", value: (r) => r.colleges }].filter(Boolean) });
}

export function companiesPage(ctx) {
  const { db, set } = ctx;
  const part = atPeriod(ctx);
  const when = periodOf(ctx) === "all" ? "all years" : periodOf(ctx);
  const rows = byCompany(db, part);
  const hirers = topBy(rows, "hires");
  const payers = topBy(rows, "highest");
  const years = byYear(db, set);
  const s = summarise(part);
  return html`${heading(ctx, "Companies", `${plain(s.visited, "num")} companies visited, ${plain(s.offered, "num")} made offers and ${plain(s.recruited, "num")} hired students. Showing ${when}.`)}
    <section class="grid">
      ${chart({ id: "co-hires", kind: "bar", horizontal: true, title: "Most students hired", axis: "Company", labels: hirers.map((c) => c.name), unit: "num", series: [{ name: "Students hired", data: hirers.map((c) => c.hires) }] })}
      ${chart({ id: "co-pay", kind: "bar", horizontal: true, title: "Highest packages", axis: "Company", labels: payers.map((c) => c.name), unit: "lpa", series: [{ name: "Highest package", data: payers.map((c) => c.highest) }] })}
    </section>
    <section>${companyTable(db, part, "companies")}</section>
    <section><h2>Recruitment through the years</h2><div class="grid">
      ${chart({ id: "co-years", kind: "bar", title: "Companies by year", note: "A company can visit without making an offer, and make offers nobody accepts.", axis: "Year", labels: years.map((y) => (y.ongoing ? [y.year, "(ongoing)"] : y.year)), unit: "num", count: "Companies", series: [{ name: "Visited", data: years.map((y) => y.visited) }, { name: "Made offers", data: years.map((y) => y.offered) }, { name: "Hired students", data: years.map((y) => y.recruited) }] })}
      ${chart({ id: "co-students", kind: "line", title: "Students hired by year", axis: "Year", labels: years.map((y) => (y.ongoing ? [y.year, "(ongoing)"] : y.year)), unit: "num", series: [{ name: "Students hired", data: years.map((y) => y.placed) }] })}
    </div></section>`;
}

export function companyPage(ctx) {
  const { db, filters } = ctx;
  const only = !filters.company.length || filters.company.includes(ctx.id);
  const set = applyFilters(db, { ...filters, company: [ctx.id] });
  if (!only || !set.drives.length) return emptyPage(ctx.id, "The current filters leave no records for this company.");
  const row = byCompany(db, set)[0];
  const years = yearsIn(db, set);
  const yearHires = years.map((y) => { const p = slice(set, { year: y }); return p.drives.length ? byCompany(db, p)[0].hires : null; });
  const s = summarise(set);
  const branchHires = db.branches.map((b) => [b.code, set.placements.filter((p) => p.branch_code === b.code).length]).filter(([, n]) => n);
  const many = db.colleges.length > 1;
  return html`${heading({ ...ctx, set }, ctx.id, `${row.sector}. Visited in ${row.years.join(", ")}.`, { back: ["companies", "Companies"], period: false })}
    <dl class="details"><div><dt>Students hired</dt><dd>${value(row.hires, "num")}</dd></div><div><dt>Highest package</dt><dd>${full(row.highest, "lpa")}</dd></div><div><dt>Average package</dt><dd>${full(s.average, "lpa")}</dd></div><div><dt>Branches hired from</dt><dd>${row.branches.length ? row.branches.map((b, i) => html`${i > 0 && ", "}${branchLink(b, b)}`) : "None"}</dd></div></dl>
    <section class="grid">
      ${chart({ id: "one-years", kind: "bar", title: "Students hired by year", missing: "No visit or hiring figure recorded", axis: "Year", labels: years, unit: "num", series: [{ name: "Students hired", data: yearHires }] })}
      ${chart({ id: "one-branches", kind: "bar", horizontal: true, title: "Students hired by branch", axis: "Branch", labels: branchHires.map(([n]) => n), unit: "num", series: [{ name: "Students hired", data: branchHires.map(([, n]) => n) }] })}
    </section>
    <section>${table({ id: "drives", title: "Campus visits", note: "Offers made covers every branch at the visit, whatever filters are on.", rows: set.drives.map((d) => ({ ...d, hires: hiresOf(set, d) })), sort: { key: "year", dir: "desc" },
      columns: [{ key: "year", label: "Year", value: (r) => r.academic_year }, many && { key: "college", label: "College", value: (r) => r.college_name, show: collegeLink }, { key: "targets", label: "Open to", value: (r) => r.branches_targeted.join(", ") }, { key: "from", label: "Hired from", value: (r) => r.branches_recruited.join(", ") || "None" },
        { key: "offers", label: "Offers made", unit: "num", value: (r) => r.offers_made }, { key: "hires", label: "Students hired", unit: "num", value: (r) => r.hires }, { key: "ctc", label: "Advertised package (LPA)", unit: "lpa", value: (r) => r.offered_ctc_lpa }, { key: "tier", label: "Tier", value: (r) => r.tier }, { key: "notes", label: "Notes", value: (r) => r.notes || "", show: (r) => r.notes || "" }].filter(Boolean) })}</section>`;
}
