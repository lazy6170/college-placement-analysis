/* Starts the site: loads data, reads the address bar, and runs the filter panel. */
import { prepare, applyFilters, emptyFilters, isOngoing } from "./stats.js";
import { html, link, drawCharts, initTables, handleCompare } from "./components.js";
import * as pages from "./pages.js";

const $ = (id) => document.getElementById(id);
const main = $("main");
const SECTIONS = ["overview", "colleges", "branches", "companies"];
const DETAIL = { colleges: "college", branches: "branch", companies: "company" }; // the filter each detail page stands for
const KEYS = ["college", "branch", "company"];
let db;
let state = { section: "overview", id: null, filters: emptyFilters(), year: null };

/* ---------- address bar: #/overview?year=2025-26&branch=CE, or #/branches/CE?year=2025-26 ---------- */
const known = (key, v) => ({ college: () => db.collegeById.has(v), branch: () => db.branchByCode.has(v), company: () => db.companyNames.includes(v) })[key]();

function readAddress() {
  const [path, query = ""] = location.hash.replace(/^#\/?/, "").split("?");
  const [name, ...rest] = path.split("/");
  const section = name || "overview";
  const params = new URLSearchParams(query);
  const filters = emptyFilters();
  for (const key of KEYS) if (params.has(key) && known(key, params.get(key))) filters[key] = [params.get(key)];
  let id = null;
  try { id = rest.length ? decodeURIComponent(rest.join("/")) : null; } catch { id = "?"; }
  const own = DETAIL[section];
  if (own) filters[own] = id && known(own, id) ? [id] : [];
  return { section, id, filters, year: db.years.includes(params.get("year")) ? params.get("year") : null };
}

function queryOf(filters, year, skip) {
  const params = new URLSearchParams();
  if (year) params.set("year", year);
  for (const key of KEYS) if (key !== skip && filters[key].length) params.set(key, filters[key][0]);
  return params.toString();
}
/** In Branches, Companies and Colleges the matching filter opens that item's own page. */
function address(section, filters, year) {
  const own = DETAIL[section];
  const id = own && filters[own][0];
  const query = queryOf(filters, year, own);
  return `#/${section}${id ? `/${encodeURIComponent(id)}` : ""}${query ? `?${query}` : ""}`;
}

/* ---------- draw ---------- */
function render(moved) {
  const { section, id, filters, year } = state;
  // Leaving a detail page does not carry that item along as a filter.
  const carried = id ? { ...filters, [DETAIL[section]]: [] } : filters;
  link.query = queryOf(carried, year);
  document.querySelectorAll("[data-nav]").forEach((a) => {
    a.href = address(a.dataset.nav, carried, year);
    if (a.dataset.nav === section) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  $("home").href = address("overview", carried, year);

  const set = applyFilters(db, filters);
  const ctx = { db, set, filters, period: year, id };
  const isPage = SECTIONS.includes(section) && (!id || (DETAIL[section] && known(DETAIL[section], id)));
  drawFilter(isPage ? ctx : null);
  let view;
  if (!isPage) view = html`<header class="page-head"><div><h1 tabindex="-1">Page not found</h1><p>This address does not match a college, branch or company in the data.</p></div></header><a class="btn btn-main" href="#/overview">Go to overview</a>`;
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

/* ---------- filter panel ---------- */
let picked = false; // true while a filter button is being used, so the page stays where it is

const pill = (key, value, text, on, title) => html`<button type="button" class="pill" id="f-${key}-${value || "all"}" data-filter="${key}" data-value="${value}" aria-pressed="${on}" title="${title || text}">${text}</button>`;
const group = (label, id, content) => html`<div class="filter-group" role="group" aria-labelledby="${id}"><p id="${id}">${label}</p><div class="pills">${content}</div></div>`;

function drawFilter(ctx) {
  const panel = $("filter");
  panel.hidden = !ctx;
  if (!ctx) return;
  const { filters: f, id } = ctx;
  const onCompany = state.section === "companies" && id; // this page always shows every year
  const year = pages.periodOf(ctx);
  const company = f.company[0];
  const branch = f.branch[0];
  const college = f.college[0];
  const focusId = panel.contains(document.activeElement) ? document.activeElement.id : null;
  const changed = state.year || company || branch || college;
  panel.innerHTML = html`<div class="filter-row">
      ${!onCompany && group("Academic year", "fl-year", db.years.map((y) => pill("year", y, isOngoing(db, y) ? `${y} (ongoing)` : y, y === year)))}
      ${group("Engineering branch", "fl-branch", [pill("branch", "", "All", !branch, "All branches"), ...db.branches.map((b) => pill("branch", b.code, b.code, b.code === branch, b.name))])}
      ${db.colleges.length > 1 && group("College", "fl-college", [pill("college", "", "All", !college, "All colleges"), ...db.colleges.map((c) => pill("college", c.college_id, c.college_name, c.college_id === college))])}
      ${group("Company", "fl-company", html`<div class="picker"><button type="button" class="pill" id="company-open" aria-expanded="false" aria-controls="company-menu" aria-pressed="${Boolean(company)}" title="${company || "All companies"}"><span class="name">${company || "All companies"}</span><span class="caret" aria-hidden="true"></span></button>
        <div class="menu" id="company-menu" hidden><input type="text" id="company-find" aria-label="Type a company name" placeholder="Type company name" autocomplete="off" spellcheck="false"><div class="menu-list" id="company-list"></div></div></div>
        ${changed && html`<button type="button" class="pill pill-reset" data-reset>Reset</button>`}`)}
    </div>
    <p class="filter-status" role="status">Showing ${onCompany ? "all years" : year}, ${branch ? db.branchByCode.get(branch).name : "all branches"}, ${company || "all companies"}${db.colleges.length > 1 && `, ${college ? db.collegeById.get(college).college_name : "all colleges"}`}</p>`;
  if (focusId) ($(focusId) || $("company-open")).focus({ preventScroll: true });
}

function listCompanies(typed) {
  const q = typed.trim().toLowerCase();
  const now = state.filters.company[0];
  const names = db.companyNames.filter((n) => n.toLowerCase().includes(q));
  const item = (value, text) => html`<button type="button" data-filter="company" data-value="${value}" aria-pressed="${value === (now || "")}">${text}</button>`;
  $("company-list").innerHTML = html`${!q && item("", "All companies")}${names.map((n) => item(n, n))}${!names.length && html`<p class="hint">No company has that name.</p>`}`;
}
function toggleMenu(open) {
  const menu = $("company-menu");
  if (!menu || menu.hidden === !open) return;
  menu.hidden = !open;
  $("company-open").setAttribute("aria-expanded", String(open));
  if (!open) return;
  $("company-find").value = "";
  listCompanies("");
  $("company-find").focus();
}
function choose(key, value) {
  const { section, id, filters, year } = state;
  toggleMenu(false);
  if (key === "company") $("company-open").focus();
  const next = key === "year" ? address(section, filters, value) : address(section, { ...filters, [key]: value ? [value] : [] }, year);
  if (next === location.hash) return;
  picked = true;
  location.hash = next;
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
    const before = `${state.section}/${state.id}`;
    state = readAddress();
    const moved = `${state.section}/${state.id}` !== before && !picked;
    picked = false;
    render(moved);
  });
  initTables(main);
  main.addEventListener("change", (e) => { if (handleCompare(e)) render(false); });
  document.addEventListener("click", (e) => {
    const button = e.target.closest("[data-filter]");
    if (button) { choose(button.dataset.filter, button.dataset.value); return; }
    if (e.target.closest("[data-reset]")) { picked = true; $("company-open")?.focus({ preventScroll: true }); location.hash = `#/${state.section}`; return; }
    if (e.target.closest("#company-open")) { toggleMenu($("company-menu").hidden); return; }
    if (!e.target.closest(".picker")) toggleMenu(false);
    if (e.target.closest("[data-print]")) { print(); return; }
    if (handleCompare(e)) render(false);
  });
  $("filter").addEventListener("input", (e) => { if (e.target.id === "company-find") listCompanies(e.target.value); });
  $("filter").addEventListener("keydown", (e) => {
    if (!e.target.closest("#company-menu")) return;
    const items = [...$("company-list").querySelectorAll("button")];
    const at = items.indexOf(document.activeElement);
    if (e.key === "Escape") { toggleMenu(false); $("company-open").focus(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); items[Math.min(at + 1, items.length - 1)]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); (at > 0 ? items[at - 1] : $("company-find")).focus(); }
    else if (e.key === "Enter" && at < 0) { e.preventDefault(); items[0]?.click(); }
  });
  $("filter").addEventListener("focusout", (e) => { if (e.relatedTarget && !e.relatedTarget.closest(".picker")) toggleMenu(false); });
  $("theme").addEventListener("click", () => { setTheme(themeNow() === "dark" ? "light" : "dark", true); render(false); });
  // Paper is white, so print in the light colours and then switch back.
  let beforePrint;
  addEventListener("beforeprint", () => { beforePrint = document.documentElement.dataset.theme; document.documentElement.dataset.theme = "light"; render(false); });
  addEventListener("afterprint", () => { if (beforePrint) document.documentElement.dataset.theme = beforePrint; else delete document.documentElement.dataset.theme; render(false); });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { setTheme(); render(false); });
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
    bind();
    await document.fonts?.load("500 12px Geist").catch(() => {});
    render(false);
  } catch (error) {
    main.innerHTML = html`<header class="page-head"><div><h1>The placement data did not load</h1><p>${error.message} Check your connection and try again.</p></div></header><button type="button" class="btn btn-main" id="retry">Try again</button>`;
    $("retry").addEventListener("click", () => location.reload());
    console.error(error);
  }
}
start();
