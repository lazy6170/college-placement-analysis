/* Reusable building blocks: safe HTML, number formats, charts, tables and the compare tool. */
import { METRICS, slice, summarise, byYear, byBranch, collegesIn, branchesIn, yearsIn } from "./stats.js";

/* ---------- safe HTML ---------- */
class Safe { constructor(text) { this.text = text; } toString() { return this.text; } }
const escape = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const toHtml = (v) => (v === null || v === undefined || v === false ? "" : v instanceof Safe ? v.text : Array.isArray(v) ? v.map(toHtml).join("") : escape(v));
/** Template tag: html`<b>${name}</b>` escapes every value unless it is html`` itself. */
export const html = (parts, ...values) => new Safe(parts.reduce((out, part, i) => out + part + (i < values.length ? toHtml(values[i]) : ""), ""));

/* ---------- numbers ---------- */
export const NA = "Not available";
const known = (v) => v !== null && v !== undefined && !Number.isNaN(v);
const whole = new Intl.NumberFormat("en-IN");
export const plain = (v, unit) => (!known(v) ? "N/A" : unit === "lpa" ? v.toFixed(2) : unit === "pct" ? `${v.toFixed(1)}%` : whole.format(v));
export const full = (v, unit) => (!known(v) ? NA : unit === "lpa" ? `${v.toFixed(2)} LPA` : plain(v, unit));
export function changeText(v, unit) {
  if (!known(v)) return "";
  const size = Math.abs(v);
  const text = unit === "lpa" ? `${size.toFixed(2)} LPA` : unit === "pct" ? `${size.toFixed(1)} points` : whole.format(size);
  return Number(size.toFixed(unit === "num" ? 0 : 2)) === 0 ? "No change" : `${v > 0 ? "Up" : "Down"} ${text}`;
}
const changeCell = (v, unit) => (known(v) ? html`<span class="${v > 0 ? "up" : v < 0 ? "down" : ""}">${v > 0 ? "+" : ""}${unit === "num" ? whole.format(v) : v.toFixed(unit === "lpa" ? 2 : 1)}</span>` : html`<span class="na">N/A</span>`);
export const value = (v, unit) => (known(v) ? plain(v, unit) : html`<span class="na" title="Not available in the data">N/A</span>`);

/* ---------- links keep the current filters ---------- */
export const link = { query: "" };
export const href = (path) => `#/${path}${link.query ? `?${link.query}` : ""}`;

/* ---------- charts ---------- */
let waiting = [];
let drawn = [];
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export function chart(cfg) {
  const missing = cfg.labels.filter((_, i) => cfg.series.every((s) => !known(s.data[i]))).map((l) => [].concat(l).join(" "));
  const id = `chart-${cfg.id}`;
  waiting.push({ ...cfg, id });
  const height = cfg.horizontal ? Math.max(180, cfg.labels.length * (cfg.series.length > 1 ? 52 : 34) + 56) : 280;
  return html`<figure class="chart">
    <figcaption><h3>${cfg.title}</h3>${cfg.note && html`<p>${cfg.note}</p>`}</figcaption>
    ${cfg.labels.length === 0 || missing.length === cfg.labels.length
      ? html`<p class="empty-inline">No figures are available for this selection.</p>`
      : html`<div class="plot" style="height:${height}px"><canvas id="${id}" role="img" aria-label="${cfg.title}. The same figures are in the table below."></canvas></div>
        ${missing.length > 0 && html`<p class="hint">${cfg.missing || "Not available"}: ${missing.join(", ")}.</p>`}
        <details class="chart-data"><summary>View as table</summary><div class="scroll"><table>
          <thead><tr><th scope="col">${cfg.axis || "Item"}</th>${cfg.series.map((s) => html`<th scope="col" class="num">${s.name}</th>`)}</tr></thead>
          <tbody>${cfg.labels.map((l, i) => html`<tr><th scope="row">${[].concat(l).join(" ")}</th>${cfg.series.map((s) => html`<td class="num">${value(s.data[i], cfg.unit)}</td>`)}</tr>`)}</tbody>
        </table></div></details>`}
  </figure>`;
}

const barLabels = {
  id: "barLabels",
  afterDatasetsDraw(c, _args, opts) {
    if (!opts.on) return;
    const { ctx } = c;
    ctx.save();
    ctx.fillStyle = css("--ink");
    ctx.font = "500 12px Geist, sans-serif";
    c.getDatasetMeta(0).data.forEach((bar, i) => {
      const v = c.data.datasets[0].data[i];
      if (!known(v)) return;
      const text = plain(v, opts.unit);
      if (opts.horizontal) { ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillText(text, bar.x + 6, bar.y); }
      else { ctx.textAlign = "center"; ctx.textBaseline = "bottom"; ctx.fillText(text, bar.x, bar.y - 4); }
    });
    ctx.restore();
  },
};

export function drawCharts() {
  drawn.forEach((c) => c.destroy());
  drawn = [];
  const list = waiting;
  waiting = [];
  if (typeof Chart === "undefined") return; // the tables still show every figure
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const colors = [1, 2, 3, 4].map((n) => css(`--series-${n}`));
  Chart.defaults.font.family = "Geist, sans-serif";
  Chart.defaults.font.size = 12;
  Chart.defaults.color = css("--ink-2");
  for (const cfg of list) {
    const canvas = document.getElementById(cfg.id);
    if (!canvas) continue;
    const isLine = cfg.kind === "line";
    const single = cfg.series.length === 1;
    const labelled = single && !isLine;
    const unitName = cfg.unit === "lpa" ? "LPA" : cfg.unit === "pct" ? "% of eligible students" : cfg.count || "Students";
    const valueAxis = {
      beginAtZero: true,
      max: cfg.unit === "pct" ? 100 : undefined,
      grace: labelled && cfg.unit !== "pct" ? "12%" : 0,
      border: { display: false },
      grid: { color: css("--grid") },
      ticks: { maxTicksLimit: 6, precision: cfg.unit === "num" ? 0 : undefined, callback: (v) => (cfg.unit === "pct" ? `${v}%` : whole.format(v)) },
      title: { display: true, text: unitName },
    };
    const nameAxis = {
      grid: { display: false }, border: { color: css("--line-strong") },
      ticks: { color: css("--ink"), autoSkip: false, maxRotation: cfg.horizontal ? 0 : 40 },
    };
    drawn.push(new Chart(canvas, {
      type: cfg.kind,
      data: {
        labels: cfg.labels,
        datasets: cfg.series.map((s, i) => ({
          label: s.name, data: s.data, backgroundColor: colors[i], borderColor: colors[i],
          ...(isLine
            ? { borderWidth: 2, pointRadius: 4, pointHoverRadius: 6, tension: 0, spanGaps: false }
            : { borderRadius: 3, maxBarThickness: 28, categoryPercentage: 0.72, barPercentage: 0.88 }),
        })),
      },
      plugins: [barLabels],
      options: {
        responsive: true, maintainAspectRatio: false, animation: calm ? false : { duration: 250 },
        indexAxis: cfg.horizontal ? "y" : "x",
        interaction: { mode: "index", intersect: false, axis: cfg.horizontal ? "y" : "x" },
        layout: { padding: { right: cfg.horizontal ? 44 : 8, top: 8 } },
        scales: cfg.horizontal ? { x: valueAxis, y: nameAxis } : { x: nameAxis, y: valueAxis },
        plugins: {
          barLabels: { on: labelled, unit: cfg.unit, horizontal: cfg.horizontal },
          legend: { display: !single, position: "top", align: "start", labels: { color: css("--ink"), usePointStyle: true, pointStyle: isLine ? "circle" : "rect", boxWidth: 8, boxHeight: 8, padding: 16 } },
          tooltip: {
            backgroundColor: css("--ink"), titleColor: css("--surface"), bodyColor: css("--surface"), padding: 12, cornerRadius: 6, boxPadding: 4, usePointStyle: true,
            callbacks: {
              title: (items) => [].concat(items[0].label).join(" ").replace(",", " "),
              label: (item) => ` ${item.dataset.label}: ${full(item.raw, cfg.unit)}`,
            },
          },
        },
      },
    }));
  }
}

/* ---------- tables: sort, search, pages, CSV ---------- */
const tables = new Map();

export function table(cfg) {
  const old = tables.get(cfg.id);
  const state = { cfg, sort: old?.sort || cfg.sort, q: old?.q || "", page: 1 };
  tables.set(cfg.id, state);
  return html`<section class="table-block" data-table="${cfg.id}">
    <div class="table-head">
      <div><h3>${cfg.title}</h3>${cfg.note && html`<p>${cfg.note}</p>`}</div>
      <div class="table-tools">
        ${cfg.search && html`<label class="sr-only" for="q-${cfg.id}">${cfg.search}</label><input id="q-${cfg.id}" type="search" data-table-search placeholder="${cfg.search}" value="${state.q}" autocomplete="off">`}
        <button type="button" class="btn" data-csv>Download CSV</button>
      </div>
    </div>
    <div class="scroll" tabindex="0" role="region" aria-label="${cfg.title}">${tableBody(state)}</div>
    <div class="pager" aria-live="polite">${pager(state)}</div>
  </section>`;
}

function rowsOf({ cfg, sort, q }) {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = cfg.rows.filter((r) => { const text = words.length ? cfg.searchText(r).toLowerCase() : ""; return words.every((w) => text.includes(w)); });
  if (!sort) return rows;
  const col = cfg.columns.find((c) => c.key === sort.key) || cfg.columns[0];
  const way = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = col.value(a);
    const y = col.value(b);
    if (!known(x) || !known(y)) return known(x) ? -1 : known(y) ? 1 : 0; // unknown values stay last
    return (typeof x === "number" ? x - y : String(x).localeCompare(String(y))) * way;
  });
}

function tableBody(state) {
  const { cfg, sort } = state;
  const size = cfg.pageSize || 1000;
  const rows = rowsOf(state).slice((state.page - 1) * size, state.page * size);
  return html`<table><caption class="sr-only">${cfg.title}</caption>
    <thead><tr>${cfg.columns.map((c) => {
      const dir = sort?.key === c.key ? sort.dir : null;
      return html`<th scope="col" class="${c.unit ? "num" : ""}" aria-sort="${dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"}"><button type="button" data-sort="${c.key}">${c.label}<span class="sort-mark" aria-hidden="true">${dir === "asc" ? "↑" : dir === "desc" ? "↓" : ""}</span></button></th>`;
    })}</tr></thead>
    <tbody>${rows.length
      ? rows.map((r) => html`<tr>${cfg.columns.map((c, i) => {
          const shown = c.show ? c.show(r) : c.change ? changeCell(c.value(r), c.unit) : c.unit ? value(c.value(r), c.unit) : c.value(r) ?? html`<span class="na">Not recorded</span>`;
          return i === 0 ? html`<th scope="row">${shown}</th>` : html`<td class="${c.unit ? "num" : ""}">${shown}</td>`;
        })}</tr>`)
      : html`<tr><td colspan="${cfg.columns.length}" class="empty-inline">${state.q ? `Nothing in this table matches "${state.q}".` : "No records for this selection."}</td></tr>`}</tbody></table>`;
}

function pager(state) {
  const total = rowsOf(state).length;
  const size = state.cfg.pageSize || 1000;
  const pages = Math.max(1, Math.ceil(total / size));
  if (!total) return "";
  const from = (state.page - 1) * size + 1;
  return html`<span>${pages > 1 ? `${from} to ${Math.min(total, from + size - 1)} of ${whole.format(total)}` : `${whole.format(total)} ${total === 1 ? "row" : "rows"}`}</span>
    ${pages > 1 && html`<span class="pager-buttons"><button type="button" class="btn" data-page="-1" ${state.page === 1 ? "disabled" : ""}>Previous</button><button type="button" class="btn" data-page="1" ${state.page === pages ? "disabled" : ""}>Next</button></span>`}`;
}

function redraw(block, state) {
  block.querySelector(".scroll").innerHTML = tableBody(state);
  block.querySelector(".pager").innerHTML = pager(state);
}

export function initTables(root) {
  root.addEventListener("click", (e) => {
    const button = e.target.closest("[data-sort],[data-page],[data-csv]");
    const block = button?.closest("[data-table]");
    if (!block) return;
    const state = tables.get(block.dataset.table);
    if ("csv" in button.dataset) return downloadCsv(state);
    if (button.dataset.sort) {
      const { key } = state.cfg.columns.find((c) => c.key === button.dataset.sort);
      const first = state.cfg.columns.find((c) => c.key === key).unit ? "desc" : "asc";
      const dir = state.sort?.key === key ? (state.sort.dir === "asc" ? "desc" : "asc") : first;
      state.sort = { key, dir };
      state.page = 1;
      redraw(block, state);
      block.querySelector(`[data-sort="${key}"]`).focus();
    } else {
      const way = button.dataset.page;
      state.page += Number(way);
      redraw(block, state);
      (block.querySelector(`[data-page="${way}"]:not(:disabled)`) || block.querySelector("[data-page]:not(:disabled)"))?.focus();
    }
  });
  root.addEventListener("input", (e) => {
    if (!e.target.matches("[data-table-search]")) return;
    const block = e.target.closest("[data-table]");
    const state = tables.get(block.dataset.table);
    state.q = e.target.value;
    state.page = 1;
    redraw(block, state);
  });
}

function downloadCsv(state) {
  const cell = (v) => {
    let text = known(v) ? (typeof v === "number" ? String(Number(v.toFixed(2))) : String(v)) : "N/A";
    if (typeof v !== "number" && /^[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const { columns, id } = state.cfg;
  const lines = [columns.map((c) => cell(c.label)), ...rowsOf(state).map((r) => columns.map((c) => cell(c.value(r))))].map((l) => l.join(","));
  const url = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `placement-${id}.csv` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const metricColumns = (keys) => keys.map((k) => ({ key: k, label: METRICS[k].unit === "lpa" ? `${METRICS[k].label.replace(" package", "")} (LPA)` : METRICS[k].label, unit: METRICS[k].unit, value: (r) => r[k] }));

/* ---------- small pieces ---------- */
export const options = (list, chosen) => list.map(([v, text]) => html`<option value="${v}" ${v === chosen ? "selected" : ""}>${text}</option>`);
export const rateLabel = (set) => (set.narrowed ? "Share of eligible students" : "Placement rate");
export const yearLabel = (row) => (row.ongoing ? [row.year, "(ongoing)"] : row.year);

/** The headline figures for one selection. */
export function figures(set, stats, change = {}) {
  const item = (k, label = METRICS[k].label) => html`<div><dt>${label}</dt><dd>${known(stats[k]) ? plain(stats[k], METRICS[k].unit) : html`<span class="na">N/A</span>`}${METRICS[k].unit === "lpa" && known(stats[k]) && html`<small>LPA</small>`}</dd>${known(change[k]) && html`<p>${changeText(change[k], METRICS[k].unit)}</p>`}</div>`;
  return html`<div class="figures">
    <div class="lead">
      <p class="lead-label">${rateLabel(set)}</p>
      <p class="lead-value">${known(stats.pct) ? plain(stats.pct, "pct") : NA}</p>
      <div class="bar" aria-hidden="true"><span style="width:${known(stats.pct) ? Math.min(100, stats.pct) : 0}%"></span></div>
      <p>${known(stats.placed) ? `${whole.format(stats.placed)} of ${whole.format(stats.eligible)} eligible students ${set.narrowed ? "match the company or offer filter" : "placed"}` : "Student counts are not in the data for this selection."}</p>
      ${known(change.pct) && html`<p>${changeText(change.pct, "pct")} from the year before</p>`}
    </div>
    <dl>${item("highest")}${item("average")}${item("median")}${item("eligible")}${item("placed")}${item("visited")}</dl>
  </div>`;
}

/** Charts and a table that follow a selection through the years. */
export function yearSection(db, set, id) {
  const rows = byYear(db, set);
  const labels = rows.map(yearLabel);
  const col = (k) => rows.map((r) => r[k]);
  const change = (k, label) => ({ key: `${k}-change`, label, unit: METRICS[k].unit, change: true, value: (r) => r.change[k] });
  const [pct, highest, average, median, placed, visited] = metricColumns(["pct", "highest", "average", "median", "placed", "visited"]);
  return html`<div class="grid">
      ${chart({ id: `${id}-rate`, kind: "line", title: `${rateLabel(set)} by year`, axis: "Year", labels, unit: "pct", series: [{ name: rateLabel(set), data: col("pct") }] })}
      ${chart({ id: `${id}-pay`, kind: "line", title: "Packages by year", axis: "Year", labels, unit: "lpa", series: ["highest", "average", "median"].map((k) => ({ name: METRICS[k].label.split(" ")[0], data: col(k) })) })}
      ${chart({ id: `${id}-students`, kind: "bar", title: "Students placed by year", axis: "Year", labels, unit: "num", series: [{ name: "Eligible", data: col("eligible") }, { name: "Placed", data: col("placed") }] })}
      ${chart({ id: `${id}-companies`, kind: "bar", title: "Companies by year", note: "A company can visit without making an offer, and make offers nobody accepts.", axis: "Year", labels, unit: "num", count: "Companies", series: [{ name: "Visited", data: col("visited") }, { name: "Made offers", data: col("offered") }, { name: "Hired students", data: col("recruited") }] })}
    </div>
    ${table({
      id: `${id}-years`, title: "Year by year", note: "Changes compare each year with the one before. They are left out for a year still in progress.", rows, sort: { key: "year", dir: "asc" },
      columns: [{ key: "year", label: "Year", value: (r) => (r.ongoing ? `${r.year} (ongoing)` : r.year) }, { ...pct, label: rateLabel(set) }, change("pct", "Change (points)"), placed, change("placed", "Change"), highest, change("highest", "Change (LPA)"), average, change("average", "Change (LPA)"), median, change("median", "Change (LPA)"), visited, change("visited", "Change")],
    })}`;
}

/* ---------- compare tool ---------- */
const choices = {}; // only filled once the reader changes something, so defaults follow the page

const shownList = {};

export function compareTool(db, set, mode, period) {
  const colleges = collegesIn(db, set);
  const branches = branchesIn(db, set);
  const years = yearsIn(db, set);
  const valid = (e) => colleges.some((c) => c.college_id === e.college) && (!e.branch || branches.some((b) => b.code === e.branch)) && (!e.year || years.includes(e.year));
  const year = period === "all" ? "" : period;
  const first = colleges[0].college_id;
  const starters = mode === "colleges"
    ? colleges.length > 1 ? colleges.slice(0, 2).map((c) => ({ college: c.college_id, branch: "", year }))
      : years.filter((y) => db.statusByYear.get(y) !== "Ongoing").slice(-2).map((y) => ({ college: first, branch: "", year: y }))
    : branches.slice(0, 2).map((b) => ({ college: first, branch: b.code, year }));
  let list = (choices[mode] || []).filter(valid);
  if (list.length < 2) list = [...starters];
  while (list.length < 2) list.push({ college: first, branch: "", year: "" });
  shownList[mode] = list;

  const items = list.map((e) => {
    const part = slice(set, e);
    const name = [colleges.length > 1 && db.collegeById.get(e.college).college_name, e.branch || "All branches", e.year || "All years"].filter(Boolean).join(", ");
    return { ...e, name, part, stats: summarise(part) };
  });
  const metrics = ["pct", "highest", "average", "median", "placed", "eligible", "visited"];
  const best = (k) => { const v = items.map((i) => i.stats[k]).filter(known); return v.length > 1 && new Set(v).size > 1 ? Math.max(...v) : null; };
  const wide = items.some((i) => !i.branch);
  const series = (row) => items.map((i) => ({ name: i.name, data: row(i) }));

  return html`<div class="compare" data-compare="${mode}">
    <div class="compare-picks">${items.map((e, n) => html`<fieldset><legend><span class="key key-${n + 1}" aria-hidden="true"></span>Selection ${n + 1}</legend>
      ${colleges.length > 1 && html`<label>College<select id="cmp-${mode}-${n}-college" data-pick="${n}" data-field="college">${options(colleges.map((c) => [c.college_id, c.college_name]), e.college)}</select></label>`}
      <label>Branch<select id="cmp-${mode}-${n}-branch" data-pick="${n}" data-field="branch">${options([["", "All branches"], ...branches.map((b) => [b.code, b.name])], e.branch)}</select></label>
      <label>Year<select id="cmp-${mode}-${n}-year" data-pick="${n}" data-field="year">${options([["", "All years"], ...years.map((y) => [y, y])], e.year)}</select></label>
      ${items.length > 2 && html`<button type="button" class="btn-text" data-drop="${n}">Remove</button>`}</fieldset>`)}
      ${items.length < 4 && html`<button type="button" class="btn" id="cmp-${mode}-add" data-add>Add a selection</button>`}
    </div>
    <div class="scroll" tabindex="0" role="region" aria-label="Comparison"><table>
      <thead><tr><th scope="col">Measure</th>${items.map((i) => html`<th scope="col" class="num">${i.name}</th>`)}</tr></thead>
      <tbody>${metrics.map((k) => html`<tr><th scope="row">${k === "pct" ? rateLabel(set) : METRICS[k].label}</th>${items.map((i) => html`<td class="num ${known(i.stats[k]) && i.stats[k] === best(k) ? "best" : ""}">${known(i.stats[k]) ? full(i.stats[k], METRICS[k].unit) : value(null)}</td>`)}</tr>`)}</tbody>
    </table></div>
    <p class="hint">The largest value in each row is in bold. Counts depend on the size of each group.</p>
    <div class="grid">
      ${chart({ id: `cmp-${mode}-pay`, kind: "bar", title: "Packages compared", axis: "Measure", labels: ["Highest", "Average", "Median"], unit: "lpa", series: series((i) => [i.stats.highest, i.stats.average, i.stats.median]) })}
      ${wide
        ? chart({ id: `cmp-${mode}-rate`, kind: "bar", title: `${rateLabel(set)} by branch`, axis: "Branch", labels: branches.map((b) => b.code), unit: "pct", series: series((i) => { const rows = byBranch(db, i.part); return branches.map((b) => rows.find((r) => r.code === b.code)?.pct ?? null); }) })
        : chart({ id: `cmp-${mode}-rate`, kind: "line", title: `${rateLabel(set)} through the years`, note: "Shows every year, whichever year is selected above.", axis: "Year", labels: years, unit: "pct", series: items.map((i) => { const rows = byYear(db, slice(set, { college: i.college, branch: i.branch })); return { name: i.name.replace(/, [^,]*$/, ""), data: years.map((y) => rows.find((r) => r.year === y)?.pct ?? null) }; }) })}
    </div>
  </div>`;
}

/** Returns true when the event changed the comparison and the page should redraw. */
export function handleCompare(e) {
  const box = e.target.closest?.("[data-compare]");
  if (!box) return false;
  const mode = box.dataset.compare;
  const list = shownList[mode];
  if (e.type === "change" && e.target.dataset.pick) list[e.target.dataset.pick][e.target.dataset.field] = e.target.value;
  else if (e.type === "click" && e.target.closest("[data-add]")) list.push({ ...list[list.length - 1] });
  else if (e.type === "click" && e.target.closest("[data-drop]")) list.splice(Number(e.target.closest("[data-drop]").dataset.drop), 1);
  else return false;
  choices[mode] = list;
  return true;
}
