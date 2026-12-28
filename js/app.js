/* Starts the site: loads data, reads the address bar, and runs search and filters. */
import { METRICS, prepare, applyFilters, emptyFilters, slice, summarise, isOngoing } from "./stats.js";
import { html, link, href, full, drawCharts, initTables, handleCompare } from "./components.js";
import * as pages from "./pages.js";

const $ = (id) => document.getElementById(id);
const main = $("main");
const SECTIONS = ["overview", "colleges", "branches", "companies"];
const LISTS = ["college", "location", "category", "year", "branch", "company"];
let db;
let state = { section: "overview", id: null, filters: emptyFilters(), period: null };

/* ---------- address bar: #/branches/CE?year=2025-26 ---------- */
function readAddress() {
  const [path, query = ""] = location.hash.replace(/^#\/?/, "").split("?");
  const [section, ...rest] = path.split("/");
  const params = new URLSearchParams(query);
  const filters = emptyFilters();
  const allowed = {
    college: db.colleges.map((c) => c.college_id), location: db.colleges.map((c) => c.location), category: db.colleges.map((c) => c.category),
    year: db.years, branch: db.branches.map((b) => b.code), company: db.companyNames,
  };
  for (const key of LISTS) filters[key] = params.getAll(key).filter((v) => allowed[key].includes(v));
  filters.internship = params.get("internship") === "yes";
  for (const metric of Object.keys(METRICS)) {
    const number = (name) => { const raw = params.get(name); return raw === null || raw === "" || !Number.isFinite(Number(raw)) ? null : Number(raw); };
    const min = number(`${metric}_min`);
    const max = number(`${metric}_max`);
    if (min !== null || max !== null) filters.ranges[metric] = { min, max };
  }
  let id = null;
  try { id = rest.length ? decodeURIComponent(rest.join("/")) : null; } catch { id = "?"; }
  return { section: section || "overview", id, filters, period: params.get("show") };
}

function toQuery(filters, period) {
  const params = new URLSearchParams();
  for (const key of LISTS) filters[key].forEach((v) => params.append(key, v));
  if (filters.internship) params.set("internship", "yes");
  for (const [metric, { min, max }] of Object.entries(filters.ranges)) {
    if (min !== null) params.set(`${metric}_min`, min);
    if (max !== null) params.set(`${metric}_max`, max);
  }
  if (period) params.set("show", period);
  return params.toString();
}

const pathNow = () => state.section + (state.id ? `/${encodeURIComponent(state.id)}` : "");
function go(path, filters = state.filters, period = state.period) {
  const query = toQuery(filters, period);
  location.hash = `#/${path}${query ? `?${query}` : ""}`;
}

/* ---------- draw ---------- */
function render(moved) {
  const { section, id, filters, period } = state;
  link.query = toQuery(filters, period);
  document.querySelectorAll("[data-nav]").forEach((a) => {
    a.href = href(a.dataset.nav);
    if (a.dataset.nav === section) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  $("home").href = href("overview");
  const set = applyFilters(db, filters);
  drawActive(set);

  const ctx = { db, set, filters, period, id };
  const exists = { colleges: () => db.collegeById.has(id), branches: () => db.branchByCode.has(id), companies: () => db.companyNames.includes(id) };
  let view;
  if (!SECTIONS.includes(section) || (id && !exists[section]?.())) view = html`<header class="page-head"><div><h1 tabindex="-1">Page not found</h1><p>This address does not match a college, branch or company in the data.</p></div></header><a class="btn btn-main" href="#/overview">Go to overview</a>`;
  else if (!set.cohorts.length) view = pages.emptyPage("No matching records", "Nothing in the data fits every filter at once. Remove one above, or clear them all.");
  else view = id
    ? { colleges: pages.collegePage, branches: pages.branchPage, companies: pages.companyPage }[section](ctx)
    : { overview: pages.overview, colleges: pages.collegesPage, branches: pages.branchesPage, companies: pages.companiesPage }[section](ctx);

  const focusId = !moved && main.contains(document.activeElement) ? document.activeElement.id : null;
  main.innerHTML = view;
  drawCharts();
  const title = main.querySelector("h1");
  document.title = `${title.textContent} | PlacementPulse`;
  if (moved) { scrollTo(0, 0); title.focus({ preventScroll: true }); }
  else if (focusId) $(focusId)?.focus({ preventScroll: true });
}

/* ---------- active filters ---------- */
function activeList(f) {
  const names = { college: (v) => db.collegeById.get(v).college_name, branch: (v) => db.branchByCode.get(v).name };
  const list = LISTS.flatMap((key) => f[key].map((v) => ({ key, v, text: names[key]?.(v) ?? v })));
  if (f.internship) list.push({ key: "internship", text: "Offers with an internship" });
  for (const [metric, { min, max }] of Object.entries(f.ranges)) {
    const { label, unit } = METRICS[metric];
    const text = min !== null && max !== null ? `${full(min, unit)} to ${full(max, unit)}` : min !== null ? `at least ${full(min, unit)}` : `at most ${full(max, unit)}`;
    list.push({ key: "range", v: metric, text: `${label}: ${text}` });
  }
  return list;
}
const without = (f, key, v) => {
  const next = structuredClone(f);
  if (key === "internship") next.internship = false;
  else if (key === "range") delete next.ranges[v];
  else next[key] = next[key].filter((x) => x !== v);
  return next;
};
const countText = (set) => `${set.cohorts.length} of ${db.cohorts.length} branch-year records`;

function drawActive(set) {
  const list = activeList(state.filters);
  $("filter-open").textContent = list.length ? `Filter (${list.length})` : "Filter";
  $("active").hidden = !list.length;
  $("active").innerHTML = list.length ? html`<span class="active-count" role="status">${countText(set)}</span>
    ${list.map((i) => html`<button type="button" class="tag" data-remove="${i.key}" data-value="${i.v ?? ""}" aria-label="Remove filter: ${i.text}">${i.text}<span aria-hidden="true">×</span></button>`)}
    <button type="button" class="btn-text" data-clear-all>Clear all</button>` : "";
}

/* ---------- filter panel ---------- */
const dialog = $("filter-dialog");
const form = $("filter-form");

function checks(name, items, chosen) {
  return items.map(([v, text]) => html`<label class="check"><input type="checkbox" name="${name}" value="${v}" ${chosen.includes(v) ? "checked" : ""}>${text}</label>`);
}
function buildFilter(f) {
  const places = [...new Set(db.colleges.map((c) => c.location).filter(Boolean))].sort();
  const kinds = [...new Set(db.colleges.map((c) => c.category).filter(Boolean))].sort();
  $("filter-body").innerHTML = html`
    <fieldset><legend>Academic year</legend><div class="checks">${checks("year", db.years.map((y) => [y, isOngoing(db, y) ? `${y} (ongoing)` : y]), f.year)}</div></fieldset>
    <fieldset><legend>Branch</legend><div class="checks">${checks("branch", db.branches.map((b) => [b.code, b.name]), f.branch)}</div></fieldset>
    <fieldset><legend>College</legend><div class="checks">${checks("college", db.colleges.map((c) => [c.college_id, c.college_name]), f.college)}</div>
      ${places.length > 0 && html`<h3>Location</h3><div class="checks">${checks("location", places.map((p) => [p, p]), f.location)}</div>`}
      ${kinds.length > 0 && html`<h3>Category</h3><div class="checks">${checks("category", kinds.map((p) => [p, p]), f.category)}</div>`}
      ${(!places.length || !kinds.length) && html`<p class="hint">${!places.length && !kinds.length ? "Location and category are" : !places.length ? "Location is" : "Category is"} not recorded in this data, so there is nothing to filter by.</p>`}</fieldset>
    <fieldset><legend>Placement figures</legend><p class="hint">Limits apply to each branch in each year. Records with an unknown figure are left out.</p>
      <div class="ranges">${Object.entries(METRICS).map(([k, m]) => html`<div class="range" role="group" aria-label="${m.label}"><span>${m.label}${m.unit === "lpa" ? " (LPA)" : m.unit === "pct" ? " (%)" : ""}</span>
        <input type="number" min="0" step="any" inputmode="decimal" name="${k}_min" placeholder="Min" aria-label="${m.label}, minimum" value="${f.ranges[k]?.min ?? ""}"><input type="number" min="0" step="any" inputmode="decimal" name="${k}_max" placeholder="Max" aria-label="${m.label}, maximum" value="${f.ranges[k]?.max ?? ""}"></div>`)}</div></fieldset>
    <fieldset><legend>Company</legend><label class="sr-only" for="company-find">Find a company</label><input type="search" id="company-find" placeholder="Find a company" autocomplete="off">
      <div class="checks checks-scroll" id="company-checks">${checks("company", db.companyNames.map((n) => [n, n]), f.company)}</div><p class="hint" id="company-none" hidden>No company matches.</p></fieldset>
    <fieldset><legend>Internship</legend><div class="checks"><label class="check"><input type="checkbox" name="internship" ${f.internship ? "checked" : ""}>Only offers that came with an internship</label></div></fieldset>`;
  previewFilter();
}
function readForm() {
  const data = new FormData(form);
  const f = emptyFilters();
  for (const key of LISTS) f[key] = data.getAll(key);
  f.internship = data.has("internship");
  for (const k of Object.keys(METRICS)) {
    const number = (n) => { const raw = data.get(n); return raw === null || raw === "" ? null : Number(raw); };
    const min = number(`${k}_min`);
    const max = number(`${k}_max`);
    if (min !== null || max !== null) f.ranges[k] = { min, max };
  }
  return f;
}
function previewFilter() {
  const f = readForm();
  const wrong = Object.entries(f.ranges).find(([, r]) => r.min !== null && r.max !== null && r.min > r.max);
  const invalid = !form.checkValidity();
  $("filter-apply").disabled = Boolean(wrong) || invalid;
  const count = $("filter-count");
  count.classList.toggle("error", Boolean(wrong) || invalid);
  count.textContent = wrong ? `${METRICS[wrong[0]].label}: the minimum is above the maximum.` : invalid ? "Figures must be zero or more." : countText(applyFilters(db, f));
}

/* ---------- search ---------- */
const box = $("search");
const results = $("search-results");
const ALIASES = {
  CE: "cse cs comp computer science and engineering", IT: "information technology", EXTC: "entc ece electronics and telecommunication",
  MECH: "mechanical", CIVIL: "civil", AIDS: "ai ds ai&ds aiml artificial intelligence and data science",
};
const STAT_WORDS = {
  highest: "highest top maximum best package salary ctc lpa placement statistics", average: "average mean package salary ctc lpa placement statistics", median: "median middle package salary ctc lpa placement statistics",
  pct: "placement rate percentage percent % statistics", placed: "students placed number count placement statistics", eligible: "eligible students number count placement statistics", visited: "companies visited number count recruiters placement statistics",
};
let index = [];
let hits = [];
let cursor = -1;

function buildIndex() {
  const finished = [...db.years].reverse().find((y) => !isOngoing(db, y)) || db.years.at(-1);
  const all = applyFilters(db, emptyFilters());
  const latest = summarise(slice(all, { year: finished }));
  const f = (extra) => ({ ...emptyFilters(), ...extra });
  const sectors = new Map(db.drives.map((d) => [d.company_name, d.sector]));
  index = [
    ...db.colleges.map((c) => ({ group: "Colleges", text: c.college_name, detail: c.location || "", words: `${c.college_name} ${c.location || ""} ${c.category || ""} college`, path: `colleges/${c.college_id}`, filters: f() })),
    ...db.branches.map((b) => ({ group: "Branches", text: b.name, detail: b.code, words: `${b.name} ${b.code} ${b.short} ${ALIASES[b.code] || ""} branch engineering`, path: `branches/${b.code}`, filters: f() })),
    ...db.companyNames.map((n) => ({ group: "Companies", text: n, detail: sectors.get(n), words: `${n} ${sectors.get(n)}`, path: `companies/${encodeURIComponent(n)}`, filters: f() })),
    ...db.years.map((y) => ({ group: "Academic years", text: y, detail: isOngoing(db, y) ? "Ongoing" : "Finished", words: `${y} year`, path: "overview", filters: f({ year: [y] }) })),
    ...Object.entries(METRICS).map(([k, m]) => ({ group: "Statistics", text: m.label, detail: `${full(latest[k], m.unit)} in ${finished}`, words: `${m.label} ${STAT_WORDS[k]}`, path: "overview", filters: f(), period: finished })),
    ...db.cohorts.map((c) => { const b = db.branchByCode.get(c.branch_code); const s = db.full.get(c.key); return { group: "Branch records", pair: true, text: `${b.name}, ${c.academic_year}`, detail: c.missing ? "Not available" : `${full(s.pct, "pct")} placed`, words: `${b.name} ${b.code} ${ALIASES[b.code] || ""} ${c.academic_year} ${c.college_name}`, path: `branches/${b.code}`, filters: f({ year: [c.academic_year], college: db.colleges.length > 1 ? [c.college_id] : [] }) }; }),
  ].map((e) => ({ ...e, lower: e.text.toLowerCase(), words: e.words.toLowerCase() }));
}
function find(query) {
  const q = query.trim().toLowerCase();
  const parts = q.split(/\s+/).filter(Boolean);
  if (!parts.length) return [];
  const hasYear = parts.length > 1 && parts.some((p) => /^20\d\d/.test(p));
  const score = (e) => {
    if (e.pair && !hasYear) return 0;
    const words = e.words.split(/[\s/,()-]+/);
    if (!parts.every((p) => e.words.includes(p))) return 0;
    const starts = parts.filter((p) => words.some((w) => w.startsWith(p))).length;
    if (!starts && q.length < 3) return 0;
    return (e.lower === q || e.detail?.toLowerCase() === q ? 100 : 0) + (e.lower.startsWith(q) ? 40 : 0) + (e.lower.includes(q) ? 20 : 0) + starts * 5 + 1;
  };
  const ranked = index.map((e) => ({ e, s: score(e) })).filter((r) => r.s).sort((a, b) => b.s - a.s);
  const groups = new Map();
  for (const { e } of ranked) { if (!groups.has(e.group)) groups.set(e.group, []); if (groups.get(e.group).length < 6) groups.get(e.group).push(e); }
  return [...groups.values()].flat();
}
function showResults() {
  const text = box.value.trim();
  cursor = -1;
  hits = find(text);
  results.hidden = !text;
  box.setAttribute("aria-expanded", String(Boolean(text)));
  box.removeAttribute("aria-activedescendant");
  $("search-status").textContent = text ? (hits.length ? `${hits.length} results` : "No results") : "";
  let group = null;
  results.innerHTML = !text ? "" : hits.length
    ? html`${hits.map((h, i) => { const top = h.group !== group; group = h.group; return html`${top && html`<div class="result-group" role="presentation">${h.group}</div>`}<div class="result" role="option" id="hit-${i}" data-hit="${i}" aria-selected="false"><span>${h.text}</span><small>${h.detail}</small></div>`; })}`
    : html`<p class="result-empty">Nothing matches "${text}". Try a college, a branch such as IT, a company such as Google, or a year such as 2025-26.</p>`;
}
function closeResults() { results.hidden = true; box.setAttribute("aria-expanded", "false"); box.removeAttribute("aria-activedescendant"); }
function openHit(i) {
  const h = hits[i];
  if (!h) return;
  box.value = "";
  closeResults();
  box.blur();
  go(h.path, h.filters, h.period || null);
}
function moveCursor(step) {
  if (!hits.length) return;
  cursor = (cursor + step + hits.length) % hits.length;
  results.querySelectorAll("[data-hit]").forEach((el, i) => { el.setAttribute("aria-selected", String(i === cursor)); if (i === cursor) el.scrollIntoView({ block: "nearest" }); });
  box.setAttribute("aria-activedescendant", `hit-${cursor}`);
}

/* ---------- theme ---------- */
const remembered = (() => { try { return localStorage.getItem("theme"); } catch { return null; } })();
const themeNow = () => document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
function setTheme(theme, save) {
  if (theme) document.documentElement.dataset.theme = theme;
  $("theme").textContent = themeNow() === "dark" ? "Light mode" : "Dark mode";
  if (save) try { localStorage.setItem("theme", theme); } catch { /* private window: the choice just is not remembered */ }
}

/* ---------- events ---------- */
function bind() {
  addEventListener("hashchange", () => {
    const before = pathNow();
    state = readAddress();
    closeResults();
    render(pathNow() !== before);
  });
  initTables(main);
  main.addEventListener("change", (e) => {
    if (e.target.id === "period") go(pathNow(), state.filters, e.target.value);
    else if (handleCompare(e)) render(false);
  });
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-clear-all]")) { go(pathNow(), emptyFilters()); $("filter-open").focus(); return; }
    if (e.target.closest("[data-print]")) { print(); return; }
    const tag = e.target.closest("[data-remove]");
    if (tag) { go(pathNow(), without(state.filters, tag.dataset.remove, tag.dataset.value)); $("filter-open").focus(); return; }
    if (handleCompare(e)) { render(false); return; }
    if (!e.target.closest(".search")) closeResults();
  });
  $("theme").addEventListener("click", () => { setTheme(themeNow() === "dark" ? "light" : "dark", true); render(false); });
  // Paper is white, so print in the light colours and then switch back.
  let beforePrint;
  addEventListener("beforeprint", () => { beforePrint = document.documentElement.dataset.theme; document.documentElement.dataset.theme = "light"; render(false); });
  addEventListener("afterprint", () => { if (beforePrint) document.documentElement.dataset.theme = beforePrint; else delete document.documentElement.dataset.theme; render(false); });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { setTheme(); render(false); });

  box.addEventListener("input", showResults);
  box.addEventListener("focus", () => { if (box.value.trim()) showResults(); });
  box.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (results.hidden) showResults(); moveCursor(e.key === "ArrowDown" ? 1 : cursor < 0 ? 0 : -1); }
    else if (e.key === "Enter") { e.preventDefault(); openHit(Math.max(0, cursor)); }
    else if (e.key === "Escape") closeResults();
    else if (e.key === "Tab") closeResults();
  });
  results.addEventListener("mousedown", (e) => e.preventDefault());
  results.addEventListener("click", (e) => { const hit = e.target.closest("[data-hit]"); if (hit) openHit(Number(hit.dataset.hit)); });

  $("filter-open").addEventListener("click", () => { buildFilter(state.filters); dialog.showModal(); $("filter-body").scrollTop = 0; });
  $("filter-close").addEventListener("click", () => dialog.close());
  $("filter-clear").addEventListener("click", () => buildFilter(emptyFilters()));
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
  form.addEventListener("input", (e) => {
    if (e.target.id === "company-find") {
      const q = e.target.value.trim().toLowerCase();
      let shown = 0;
      $("company-checks").querySelectorAll("label").forEach((l) => { l.hidden = !l.textContent.toLowerCase().includes(q); if (!l.hidden) shown += 1; });
      $("company-none").hidden = shown > 0;
    } else previewFilter();
  });
  form.addEventListener("submit", (e) => { e.preventDefault(); if ($("filter-apply").disabled) return; const f = readForm(); dialog.close(); go(pathNow(), f); });
}

/* ---------- start ---------- */
async function load() {
  // Ask the backend first; use the plain file when there is no backend (for example on GitHub Pages).
  let res = await fetch("api/dashboard").catch(() => null);
  if (!res || !res.ok) res = await fetch("data/data.json");
  if (!res.ok) throw new Error(`The server answered with code ${res.status}.`);
  return res.json();
}
async function start() {
  setTheme(remembered === "dark" || remembered === "light" ? remembered : null);
  try {
    db = prepare(await load());
    $("demo").hidden = !db.meta.is_demo;
    $("updated").textContent = `Data prepared ${new Date(db.meta.generated_at).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })}.`;
    state = readAddress();
    buildIndex();
    bind();
    if (matchMedia("(max-width: 640px)").matches) box.placeholder = "Search placements";
    box.disabled = false;
    $("filter-open").disabled = false;
    await document.fonts?.load("500 12px Geist").catch(() => {});
    render(false);
  } catch (error) {
    main.innerHTML = html`<header class="page-head"><div><h1>The placement data did not load</h1><p>${error.message} Check your connection and try again.</p></div></header><button type="button" class="btn btn-main" id="retry">Try again</button>`;
    $("retry").addEventListener("click", () => location.reload());
    console.error(error);
  }
}
start();
