/* ============================================================================
   PLACEMENTPULSE — MINIMAL INTERACTIVE PLACEMENT DASHBOARD
   Pill-button filters · Tabbed progressive disclosure · Cyan pill Chart.js UI
   ============================================================================ */

(function () {
  "use strict";

  const state = {
    raw: null,
    filters: {
      year: "ALL",
      branch: "ALL",
      company: "ALL",
      search: "",
    },
    sort: {
      key: "students_hired",
      dir: "desc",
    },
    activeTab: "overview",
    showAll: false,
    theme: "dark", // matches dark obsidian default; toggleable to 'light'
    charts: {},
  };

  const els = {};

  function cacheDom() {
    const ids = [
      "demo-pill",
      "demo-banner-text",
      "demo-notice-inline",
      "year-pills",
      "branch-pills",
      "company-picker-btn",
      "company-picker-label",
      "company-popover",
      "company-popover-search",
      "company-popover-list",
      "reset-filters-btn",
      "empty-reset-btn",
      "active-scope-badge",
      "loading-state",
      "error-state",
      "error-message",
      "empty-state",
      "empty-message",
      "kpi-cohort-warning",
      "kpi-pct",
      "kpi-pct-sub",
      "kpi-placed",
      "kpi-placed-sub",
      "kpi-highest",
      "kpi-highest-sub",
      "kpi-average",
      "kpi-median",
      "kpi-average-sub",
      "kpi-median-sub",
      "kpi-comp-visited",
      "kpi-comp-offered",
      "kpi-comp-recruited",
      "kpi-comp-sub",
      "tbody-yoy",
      "tbody-branches",
      "tbody-quartiles",
      "tbody-companies",
      "company-search",
      "company-table-count",
      "export-csv-btn",
      "insights-grid",
      "data-notes-list",
      "footer-generated",
      "show-all-btn",
      "theme-toggle",
      "print-btn",
      "hero-explore-btn",
      "main-content",
      "caption-overview-yearly",
      "caption-overview-branches",
      "caption-yearly-packages",
      "caption-yearly-placement",
      "caption-yearly-companies",
      "caption-branch-placement",
      "caption-branch-companies",
      "caption-branch-packages",
      "caption-package-hist",
      "caption-top-recruiters",
      "caption-highest-paying",
    ];
    ids.forEach((id) => {
      els[id] = document.getElementById(id);
    });
  }

  // --------------------------------------------------------------------------
  // Formatting & Math Helpers
  // --------------------------------------------------------------------------
  function fmtNum(val) {
    return val === null || val === undefined || Number.isNaN(val)
      ? "N/A"
      : Number(val).toLocaleString("en-IN");
  }

  function fmtLpa(val, withUnit = true) {
    if (val === null || val === undefined || Number.isNaN(val)) return "N/A";
    const num = Number(val).toFixed(2);
    return withUnit ? `${num} LPA` : num;
  }

  function fmtPct(val) {
    if (val === null || val === undefined || Number.isNaN(val)) return "N/A";
    return `${Number(val).toFixed(1)}%`;
  }

  function percentile(sortedVals, p) {
    if (!sortedVals.length) return null;
    if (sortedVals.length === 1) return sortedVals[0];
    const idx = (sortedVals.length - 1) * p;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    if (lo === hi) return sortedVals[lo];
    return sortedVals[lo] * (hi - idx) + sortedVals[hi] * (idx - lo);
  }

  function computeSalaryStats(values) {
    const valid = values
      .filter((v) => v !== null && v !== undefined && !Number.isNaN(v))
      .map(Number)
      .sort((a, b) => a - b);

    if (!valid.length) {
      return { count: 0, min: null, q1: null, median: null, q3: null, max: null, mean: null };
    }
    const sum = valid.reduce((acc, v) => acc + v, 0);
    return {
      count: valid.length,
      min: valid[0],
      q1: percentile(valid, 0.25),
      median: percentile(valid, 0.5),
      q3: percentile(valid, 0.75),
      max: valid[valid.length - 1],
      mean: sum / valid.length,
    };
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getPalette() {
    const cs = getComputedStyle(document.documentElement);
    return {
      ink: cs.getPropertyValue("--ink").trim() || "#F8FAFC",
      muted: cs.getPropertyValue("--ink-muted").trim() || "#6B7280",
      cyan: cs.getPropertyValue("--cyan").trim() || "#56B8D8",
      cyanMid: cs.getPropertyValue("--cyan-mid").trim() || "#2E7DA3",
      cyanLight: cs.getPropertyValue("--cyan-light").trim() || "#B8E6F4",
      emerald: cs.getPropertyValue("--emerald").trim() || "#34D399",
      rose: cs.getPropertyValue("--rose").trim() || "#F87171",
      grid: cs.getPropertyValue("--grid-line").trim() || "rgba(255,255,255,0.06)",
      surface: cs.getPropertyValue("--surface").trim() || "#15181E",
    };
  }

  // --------------------------------------------------------------------------
  // Filtering & Aggregation
  // --------------------------------------------------------------------------
  function getFilteredData() {
    const { year, branch, company } = state.filters;
    const data = state.raw;

    const cohorts = data.branch_cohorts.filter((c) => {
      if (year !== "ALL" && c.academic_year !== year) return false;
      if (branch !== "ALL" && c.branch_code !== branch) return false;
      return true;
    });

    const placements = data.placements.filter((p) => {
      if (year !== "ALL" && p.academic_year !== year) return false;
      if (branch !== "ALL" && p.branch_code !== branch) return false;
      if (company !== "ALL" && p.company_name !== company) return false;
      return true;
    });

    const companies = data.companies.filter((c) => {
      if (year !== "ALL" && c.academic_year !== year) return false;
      if (company !== "ALL" && c.company_name !== company) return false;
      if (branch !== "ALL") {
        return (
          c.branches_targeted.includes(branch) ||
          c.branches_offered.includes(branch) ||
          c.branches_recruited.includes(branch)
        );
      }
      return true;
    });

    return { cohorts, placements, companies };
  }

  function computeCompanyActivityCounts(companyRows, branchFilter, placementRows) {
    if (branchFilter === "ALL") {
      const visited = new Set(companyRows.filter((c) => c.visited).map((c) => c.company_name)).size;
      const offered = new Set(companyRows.filter((c) => (c.offers_made || 0) > 0).map((c) => c.company_name)).size;
      const recruited = new Set(companyRows.filter((c) => (c.students_hired || 0) > 0).map((c) => c.company_name)).size;
      const offersKnown = companyRows.filter((c) => c.offers_made !== null && c.offers_made !== undefined);
      const hiresKnown = companyRows.filter((c) => c.students_hired !== null && c.students_hired !== undefined);
      return {
        visited,
        offered,
        recruited,
        totalOffers: offersKnown.length ? offersKnown.reduce((s, r) => s + r.offers_made, 0) : null,
        totalHires: hiresKnown.length ? hiresKnown.reduce((s, r) => s + r.students_hired, 0) : null,
      };
    }

    return {
      visited: new Set(companyRows.filter((c) => c.visited && c.branches_targeted.includes(branchFilter)).map((c) => c.company_name)).size,
      offered: new Set(companyRows.filter((c) => c.branches_offered.includes(branchFilter)).map((c) => c.company_name)).size,
      recruited: new Set(companyRows.filter((c) => c.branches_recruited.includes(branchFilter)).map((c) => c.company_name)).size,
      totalOffers: null,
      totalHires: placementRows.filter((p) => p.branch_code === branchFilter).length,
    };
  }

  function computeYearlyRows(branchFilter, companyFilter) {
    const data = state.raw;
    const rows = data.meta.years.map((yr) => {
      const yrMeta = data.years_summary.find((y) => y.academic_year === yr) || { cycle_status: "Completed" };
      const yrCohorts = data.branch_cohorts.filter(
        (c) => c.academic_year === yr && (branchFilter === "ALL" || c.branch_code === branchFilter)
      );
      const reporting = yrCohorts.filter((c) => c.data_status.toUpperCase() !== "DATA NOT AVAILABLE");
      const allUnavailable = yrCohorts.length > 0 && reporting.length === 0;

      const yrPlacements = data.placements.filter(
        (p) =>
          p.academic_year === yr &&
          (branchFilter === "ALL" || p.branch_code === branchFilter) &&
          (companyFilter === "ALL" || p.company_name === companyFilter)
      );

      const yrCompanies = data.companies.filter((c) => {
        if (c.academic_year !== yr) return false;
        if (companyFilter !== "ALL" && c.company_name !== companyFilter) return false;
        if (branchFilter !== "ALL") {
          return (
            c.branches_targeted.includes(branchFilter) ||
            c.branches_offered.includes(branchFilter) ||
            c.branches_recruited.includes(branchFilter)
          );
        }
        return true;
      });

      const eligible = allUnavailable ? null : reporting.reduce((s, c) => s + (c.eligible_students || 0), 0);
      const placed = allUnavailable ? null : yrPlacements.length;
      const pct = allUnavailable || !eligible ? null : (placed / eligible) * 100;
      const sal = computeSalaryStats(yrPlacements.map((p) => p.package_lpa));
      const compStats = computeCompanyActivityCounts(yrCompanies, branchFilter, yrPlacements);

      return {
        year: yr,
        cycleStatus: yrMeta.cycle_status,
        allUnavailable,
        eligible,
        placed,
        pct,
        highest: sal.max,
        average: sal.mean,
        median: sal.median,
        visited: compStats.visited,
        offered: compStats.offered,
        recruited: compStats.recruited,
      };
    });

    return rows.map((row, idx) => {
      if (idx === 0) return { ...row, yoyPctDelta: null, yoyAvgDelta: null };
      const prev = rows[idx - 1];
      return {
        ...row,
        yoyPctDelta: row.pct !== null && prev.pct !== null ? row.pct - prev.pct : null,
        yoyAvgDelta: row.average !== null && prev.average !== null ? row.average - prev.average : null,
      };
    });
  }

  function computeBranchRows(yearFilter, companyFilter) {
    const data = state.raw;
    return data.meta.branches.map((bmeta) => {
      const bcode = bmeta.code;
      const bCohorts = data.branch_cohorts.filter(
        (c) => c.branch_code === bcode && (yearFilter === "ALL" || c.academic_year === yearFilter)
      );
      const reporting = bCohorts.filter((c) => c.data_status.toUpperCase() !== "DATA NOT AVAILABLE");
      const allUnavailable = bCohorts.length > 0 && reporting.length === 0;

      const bPlacements = data.placements.filter(
        (p) =>
          p.branch_code === bcode &&
          (yearFilter === "ALL" || p.academic_year === yearFilter) &&
          (companyFilter === "ALL" || p.company_name === companyFilter)
      );

      const bCompanies = data.companies.filter((c) => {
        if (yearFilter !== "ALL" && c.academic_year !== yearFilter) return false;
        if (companyFilter !== "ALL" && c.company_name !== companyFilter) return false;
        return (
          c.branches_targeted.includes(bcode) ||
          c.branches_offered.includes(bcode) ||
          c.branches_recruited.includes(bcode)
        );
      });

      const eligible = allUnavailable ? null : reporting.reduce((s, c) => s + (c.eligible_students || 0), 0);
      const placed = allUnavailable ? null : bPlacements.length;
      const pct = allUnavailable || !eligible ? null : (placed / eligible) * 100;
      const sal = computeSalaryStats(bPlacements.map((p) => p.package_lpa));
      const undisclosedCount = bPlacements.filter((p) => p.package_lpa === null).length;

      const visited = new Set(bCompanies.filter((c) => c.visited && c.branches_targeted.includes(bcode)).map((c) => c.company_name)).size;
      const offered = new Set(bCompanies.filter((c) => c.branches_offered.includes(bcode)).map((c) => c.company_name)).size;
      const recruited = new Set(bCompanies.filter((c) => c.branches_recruited.includes(bcode)).map((c) => c.company_name)).size;

      let statusLabel = "Verified";
      if (allUnavailable) statusLabel = "DATA NOT AVAILABLE";
      else if (bCohorts.some((c) => c.data_status.toUpperCase() === "DATA NOT AVAILABLE")) statusLabel = "Excl. N/A Yr";
      else if (bCohorts.some((c) => c.data_status === "Ongoing")) statusLabel = "Ongoing";
      else if (undisclosedCount > 0) statusLabel = "Partial CTC N/A";

      return {
        code: bcode,
        name: bmeta.name,
        short: bmeta.short,
        statusLabel,
        allUnavailable,
        eligible,
        placed,
        pct,
        sal,
        undisclosedCount,
        visited,
        offered,
        recruited,
      };
    });
  }

  // --------------------------------------------------------------------------
  // Interactive Pill Filters & Popover
  // --------------------------------------------------------------------------
  function buildPillFilters() {
    const data = state.raw;

    // Year Pills
    const yearOpts = [{ value: "ALL", label: "All Years" }].concat(
      data.meta.years.map((yr) => {
        const meta = data.years_summary.find((y) => y.academic_year === yr);
        return {
          value: yr,
          label: meta && meta.cycle_status === "Ongoing" ? `${yr} · Ongoing` : yr,
        };
      })
    );
    els["year-pills"].innerHTML = yearOpts
      .map(
        (o) =>
          `<button type="button" class="pill-btn ${state.filters.year === o.value ? "is-active" : ""}" data-year="${escapeHtml(o.value)}">${escapeHtml(o.label)}</button>`
      )
      .join("");

    // Branch Pills
    const branchOpts = [{ value: "ALL", label: "All" }].concat(
      data.meta.branches.map((b) => ({ value: b.code, label: b.code, title: b.name }))
    );
    els["branch-pills"].innerHTML = branchOpts
      .map(
        (o) =>
          `<button type="button" class="pill-btn ${state.filters.branch === o.value ? "is-active" : ""}" data-branch="${escapeHtml(o.value)}" title="${escapeHtml(o.title || o.label)}">${escapeHtml(o.label)}</button>`
      )
      .join("");

    renderCompanyPopoverList("");
  }

  function syncPillStates() {
    els["year-pills"].querySelectorAll(".pill-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.year === state.filters.year);
    });
    els["branch-pills"].querySelectorAll(".pill-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.branch === state.filters.branch);
    });
    const isFiltered =
      state.filters.year !== "ALL" ||
      state.filters.branch !== "ALL" ||
      state.filters.company !== "ALL";
    els["reset-filters-btn"].classList.toggle("hidden", !isFiltered);
    els["company-picker-btn"].classList.toggle("is-active", state.filters.company !== "ALL");
    els["company-picker-label"].textContent =
      state.filters.company === "ALL" ? "All Companies" : state.filters.company;
  }

  function renderCompanyPopoverList(query) {
    const unique = Array.from(new Set(state.raw.companies.map((c) => c.company_name))).sort();
    const q = query.trim().toLowerCase();
    const filteredNames = q ? unique.filter((n) => n.toLowerCase().includes(q)) : unique;

    const items = ['<button type="button" class="popover-item ' + (state.filters.company === "ALL" ? "is-selected" : "") + '" data-company="ALL">All Companies</button>'];
    filteredNames.forEach((name) => {
      items.push(
        `<button type="button" class="popover-item ${state.filters.company === name ? "is-selected" : ""}" data-company="${escapeHtml(name)}">${escapeHtml(name)}</button>`
      );
    });
    els["company-popover-list"].innerHTML = items.join("");
  }

  function togglePopover(open) {
    const show = open !== undefined ? open : els["company-popover"].classList.contains("hidden");
    els["company-popover"].classList.toggle("hidden", !show);
    els["company-picker-btn"].setAttribute("aria-expanded", String(show));
    if (show) {
      els["company-popover-search"].value = "";
      renderCompanyPopoverList("");
      els["company-popover-search"].focus();
    }
  }

  // --------------------------------------------------------------------------
  // Tab Navigation & Progressive Disclosure
  // --------------------------------------------------------------------------
  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    document.querySelectorAll(".tab-panel").forEach((panel) => {
      const visible = state.showAll || panel.dataset.panel === tabName;
      panel.classList.toggle("is-visible", visible);
    });

    // Resize visible charts so hidden tabs render crisply on reveal
    Object.values(state.charts).forEach((ch) => {
      if (ch && typeof ch.resize === "function") ch.resize();
    });
  }

  // --------------------------------------------------------------------------
  // Rendering KPIs, Charts & Tables
  // --------------------------------------------------------------------------
  function renderHeaderMeta() {
    const { meta } = state.raw;
    els["demo-banner-text"].textContent = meta.is_demo ? "DEMO DATA" : "VERIFIED";
    els["demo-pill"].className = `status-pill ${meta.is_demo ? "status-demo" : "status-verified"}`;
    els["demo-notice-inline"].innerHTML = meta.is_demo
      ? `DEMO DATA — replace via <code>placement_template.xlsx</code>`
      : `Verified placement-cell records · <code>${escapeHtml(meta.source_file)}</code>`;
    els["footer-generated"].textContent = `Generated: ${meta.generated_at}`;
  }

  function renderKpis(filtered) {
    const { year, branch, company } = state.filters;
    const reporting = filtered.cohorts.filter((c) => c.data_status.toUpperCase() !== "DATA NOT AVAILABLE");
    const unavailable = filtered.cohorts.filter((c) => c.data_status.toUpperCase() === "DATA NOT AVAILABLE");
    const allUnavailable = filtered.cohorts.length > 0 && reporting.length === 0;

    const isEmpty = !allUnavailable && filtered.placements.length === 0 && filtered.companies.length === 0;
    els["empty-state"].classList.toggle("hidden", !isEmpty);
    if (isEmpty) {
      els["empty-message"].textContent = `No records match Year=${year}, Branch=${branch}, Company=${company}.`;
    }

    if (unavailable.length > 0) {
      const labels = unavailable.map((c) => `${c.academic_year} ${c.branch_code}`).join(", ");
      els["kpi-cohort-warning"].textContent = allUnavailable
        ? `DATA NOT AVAILABLE for ${labels}. Missing records are never imputed.`
        : `Note: Unavailable cohorts (${labels}) are excluded from placement % denominators.`;
      els["kpi-cohort-warning"].classList.remove("hidden");
    } else {
      els["kpi-cohort-warning"].classList.add("hidden");
    }

    const eligibleTotal = allUnavailable ? null : reporting.reduce((s, c) => s + (c.eligible_students || 0), 0);
    const placedTotal = allUnavailable ? null : filtered.placements.length;
    const placementPct = allUnavailable || !eligibleTotal ? null : (placedTotal / eligibleTotal) * 100;
    const sal = computeSalaryStats(filtered.placements.map((p) => p.package_lpa));
    const compStats = computeCompanyActivityCounts(filtered.companies, branch, filtered.placements);

    let topOfferNote = "No verified CTC in selection";
    if (sal.max !== null) {
      const topRec = filtered.placements.find((p) => p.package_lpa === sal.max);
      if (topRec) topOfferNote = `${topRec.company_name} · ${topRec.branch_code} (${topRec.academic_year})`;
    }

    let yoyPctText = "Select a year for YoY Δ";
    let yoyAvgText = `${sal.count} verified CTCs`;
    if (year !== "ALL") {
      const curr = computeYearlyRows(branch, company).find((r) => r.year === year);
      yoyPctText =
        curr && curr.yoyPctDelta !== null
          ? `YoY: ${curr.yoyPctDelta >= 0 ? "+" : ""}${curr.yoyPctDelta.toFixed(1)} pp`
          : "YoY: N/A";
      if (curr && curr.yoyAvgDelta !== null) {
        yoyAvgText = `YoY Avg: ${curr.yoyAvgDelta >= 0 ? "+" : ""}${curr.yoyAvgDelta.toFixed(2)} LPA`;
      }
    }

    els["kpi-pct"].textContent = fmtPct(placementPct);
    els["kpi-pct-sub"].textContent = company === "ALL" ? yoyPctText : `Share of cohort (${yoyPctText})`;
    els["kpi-placed"].textContent = fmtNum(placedTotal);
    els["kpi-placed-sub"].textContent =
      eligibleTotal === null ? "Eligible: DATA NOT AVAILABLE" : `Out of ${fmtNum(eligibleTotal)} eligible`;
    els["kpi-highest"].textContent = fmtLpa(sal.max);
    els["kpi-highest-sub"].textContent = topOfferNote;
    els["kpi-average"].textContent = fmtLpa(sal.mean, false);
    els["kpi-median"].textContent = fmtLpa(sal.median);
    els["kpi-average-sub"].textContent = yoyAvgText;
    els["kpi-median-sub"].textContent =
      sal.q1 !== null && sal.q3 !== null
        ? `IQR: ${sal.q1.toFixed(1)}–${sal.q3.toFixed(1)} LPA`
        : "IQR: N/A";
    els["kpi-comp-visited"].textContent = fmtNum(compStats.visited);
    els["kpi-comp-offered"].textContent = fmtNum(compStats.offered);
    els["kpi-comp-recruited"].textContent = fmtNum(compStats.recruited);
    els["kpi-comp-sub"].textContent = `Offers: ${compStats.totalOffers === null ? "N/A" : fmtNum(compStats.totalOffers)} · Hires: ${fmtNum(compStats.totalHires)}`;
  }

  function upsertChart(key, canvasId, config) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    if (typeof Chart === "undefined") {
      const wrap = canvas.parentElement;
      if (wrap && !wrap.querySelector(".chart-offline-msg")) {
        const msg = document.createElement("div");
        msg.className = "chart-offline-msg";
        msg.textContent = "Chart.js offline — numerical summary displayed below.";
        wrap.appendChild(msg);
      }
      return;
    }
    if (state.charts[key]) state.charts[key].destroy();
    state.charts[key] = new Chart(canvas, config);
  }

  function chartOptions(pal, extra = {}) {
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 200 },
      plugins: {
        legend: {
          labels: {
            color: pal.muted,
            usePointStyle: true,
            pointStyle: "circle",
            boxWidth: 8,
            boxHeight: 8,
            font: { family: "'Inter', sans-serif", size: 11, weight: "500" },
          },
        },
        tooltip: {
          backgroundColor: "#0B0C10",
          titleColor: "#F8FAFC",
          bodyColor: "#CBD5E1",
          borderColor: "rgba(255,255,255,0.14)",
          borderWidth: 1,
          cornerRadius: 10,
          padding: 10,
        },
        ...(extra.plugins || {}),
      },
      scales: extra.scales || {},
    };
  }

  function renderOverviewAndYearlyCharts() {
    const pal = getPalette();
    const { branch, company } = state.filters;
    const yearlyRows = computeYearlyRows(branch, company);
    const labels = yearlyRows.map((r) => (r.cycleStatus === "Ongoing" ? `${r.year}*` : r.year));

    const pkgConfig = (isOverview) => ({
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Highest",
            data: yearlyRows.map((r) => r.highest),
            backgroundColor: pal.cyanMid,
            borderRadius: 6,
            borderSkipped: false,
          },
          {
            label: "Average",
            data: yearlyRows.map((r) => r.average),
            backgroundColor: pal.cyan,
            borderRadius: 6,
            borderSkipped: false,
          },
          {
            label: "Median",
            data: yearlyRows.map((r) => r.median),
            backgroundColor: pal.cyanLight,
            borderRadius: 6,
            borderSkipped: false,
          },
          ...(isOverview
            ? []
            : [
                {
                  label: "Avg Trend",
                  type: "line",
                  data: yearlyRows.map((r) => r.average),
                  borderColor: pal.ink,
                  backgroundColor: pal.ink,
                  borderWidth: 2,
                  pointRadius: 3,
                  tension: 0.3,
                },
              ]),
        ],
      },
      options: chartOptions(pal, {
        scales: {
          x: { ticks: { color: pal.muted }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: pal.muted }, grid: { color: pal.grid } },
        },
      }),
    });

    upsertChart("overviewYearly", "chart-overview-yearly", pkgConfig(true));
    upsertChart("yearlyPackages", "chart-yearly-packages", pkgConfig(false));

    const pkgSummary = yearlyRows
      .map((r) => `${r.year}: High ${fmtLpa(r.highest, false)} / Avg ${fmtLpa(r.average, false)} / Med ${fmtLpa(r.median, false)}`)
      .join(" · ");
    els["caption-overview-yearly"].textContent = pkgSummary;
    els["caption-yearly-packages"].textContent = pkgSummary;

    // Yearly placement rate
    upsertChart("yearlyPlacement", "chart-yearly-placement", {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Placed Students",
            data: yearlyRows.map((r) => r.placed),
            backgroundColor: pal.cyanMid,
            borderRadius: 6,
            yAxisID: "y",
          },
          {
            label: "Placement %",
            type: "line",
            data: yearlyRows.map((r) => (r.pct !== null ? Number(r.pct.toFixed(1)) : null)),
            borderColor: pal.cyanLight,
            backgroundColor: pal.cyanLight,
            borderWidth: 2.5,
            pointRadius: 4,
            tension: 0.25,
            yAxisID: "y1",
          },
        ],
      },
      options: chartOptions(pal, {
        scales: {
          x: { ticks: { color: pal.muted }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: pal.muted }, grid: { color: pal.grid } },
          y1: { beginAtZero: true, max: 100, position: "right", ticks: { color: pal.cyan }, grid: { drawOnChartArea: false } },
        },
      }),
    });
    els["caption-yearly-placement"].textContent = yearlyRows
      .map((r) => `${r.year}: ${fmtNum(r.placed)} (${fmtPct(r.pct)})`)
      .join(" · ");

    // Company funnel
    upsertChart("yearlyCompanies", "chart-yearly-companies", {
      type: "bar",
      data: {
        labels,
        datasets: [
          { label: "Visited", data: yearlyRows.map((r) => r.visited), backgroundColor: pal.cyanMid, borderRadius: 6 },
          { label: "Made Offers", data: yearlyRows.map((r) => r.offered), backgroundColor: pal.cyan, borderRadius: 6 },
          { label: "Actually Recruited", data: yearlyRows.map((r) => r.recruited), backgroundColor: pal.cyanLight, borderRadius: 6 },
        ],
      },
      options: chartOptions(pal, {
        scales: {
          x: { ticks: { color: pal.muted }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: pal.muted }, grid: { color: pal.grid } },
        },
      }),
    });
    els["caption-yearly-companies"].textContent = yearlyRows
      .map((r) => `${r.year}: V=${r.visited} / O=${r.offered} / R=${r.recruited}`)
      .join(" · ");

    // YoY Table
    els["tbody-yoy"].innerHTML = yearlyRows
      .map((r) => {
        const pctDelta =
          r.yoyPctDelta === null
            ? `<span class="pill">N/A</span>`
            : `<span class="${r.yoyPctDelta >= 0 ? "delta-up" : "delta-down"}">${r.yoyPctDelta >= 0 ? "+" : ""}${r.yoyPctDelta.toFixed(1)} pp</span>`;
        const avgDelta =
          r.yoyAvgDelta === null
            ? `<span class="pill">N/A</span>`
            : `<span class="${r.yoyAvgDelta >= 0 ? "delta-up" : "delta-down"}">${r.yoyAvgDelta >= 0 ? "+" : ""}${r.yoyAvgDelta.toFixed(2)}</span>`;
        const statusPill =
          r.cycleStatus === "Ongoing"
            ? `<span class="pill pill-warn">Ongoing</span>`
            : `<span class="pill pill-ok">Completed</span>`;
        return `
          <tr>
            <td><strong>${escapeHtml(r.year)}</strong></td>
            <td>${statusPill}</td>
            <td>${fmtNum(r.eligible)}</td>
            <td>${fmtNum(r.placed)}</td>
            <td><strong>${fmtPct(r.pct)}</strong></td>
            <td>${pctDelta}</td>
            <td>${fmtLpa(r.highest, false)}</td>
            <td>${fmtLpa(r.average, false)}</td>
            <td>${avgDelta}</td>
            <td>${fmtLpa(r.median, false)}</td>
            <td>${r.visited} / ${r.offered} / ${r.recruited}</td>
          </tr>`;
      })
      .join("");
  }

  function renderBranchViews() {
    const pal = getPalette();
    const { year, company } = state.filters;
    const branchRows = computeBranchRows(year, company);

    const branchBarConfig = {
      type: "bar",
      data: {
        labels: branchRows.map((b) => b.code),
        datasets: [
          {
            label: "Placement %",
            data: branchRows.map((b) => (b.pct !== null ? Number(b.pct.toFixed(1)) : null)),
            backgroundColor: branchRows.map((b) => (b.code === state.filters.branch ? pal.cyanLight : pal.cyan)),
            borderRadius: 8,
            borderSkipped: false,
          },
        ],
      },
      options: {
        ...chartOptions(pal, {
          scales: {
            x: { beginAtZero: true, max: 100, ticks: { color: pal.muted }, grid: { color: pal.grid } },
            y: { ticks: { color: pal.ink }, grid: { display: false } },
          },
          plugins: { legend: { display: false } },
        }),
        indexAxis: "y",
      },
    };

    upsertChart("overviewBranches", "chart-overview-branches", branchBarConfig);
    upsertChart("branchPlacement", "chart-branch-placement", branchBarConfig);

    const brSummary = branchRows
      .map((b) => `${b.code}: ${b.allUnavailable ? "DATA NOT AVAILABLE" : fmtPct(b.pct)}`)
      .join(" · ");
    els["caption-overview-branches"].textContent = brSummary;
    els["caption-branch-placement"].textContent = brSummary;

    // Branch company reach
    upsertChart("branchCompanies", "chart-branch-companies", {
      type: "bar",
      data: {
        labels: branchRows.map((b) => b.code),
        datasets: [
          { label: "Visited", data: branchRows.map((b) => b.visited), backgroundColor: pal.cyanMid, borderRadius: 6 },
          { label: "Offered", data: branchRows.map((b) => b.offered), backgroundColor: pal.cyan, borderRadius: 6 },
          { label: "Recruited", data: branchRows.map((b) => b.recruited), backgroundColor: pal.cyanLight, borderRadius: 6 },
        ],
      },
      options: chartOptions(pal, {
        scales: {
          x: { ticks: { color: pal.muted }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: pal.muted }, grid: { color: pal.grid } },
        },
      }),
    });
    els["caption-branch-companies"].textContent = branchRows
      .map((b) => `${b.code}: V=${b.visited}/O=${b.offered}/R=${b.recruited}`)
      .join(" · ");

    els["tbody-branches"].innerHTML = branchRows
      .map((b) => {
        const pillClass = b.allUnavailable ? "pill-na" : b.statusLabel === "Verified" ? "pill-ok" : "pill-warn";
        return `
          <tr>
            <td><strong>${escapeHtml(b.name)}</strong> (${escapeHtml(b.code)})</td>
            <td><span class="pill ${pillClass}">${escapeHtml(b.statusLabel)}</span></td>
            <td>${fmtNum(b.eligible)}</td>
            <td>${fmtNum(b.placed)}</td>
            <td><strong>${fmtPct(b.pct)}</strong></td>
            <td>${fmtLpa(b.sal.max, false)}</td>
            <td>${fmtLpa(b.sal.mean, false)}</td>
            <td>${fmtLpa(b.sal.median, false)}</td>
            <td>${b.visited} / ${b.offered} / ${b.recruited}</td>
          </tr>`;
      })
      .join("");

    return branchRows;
  }

  function renderPackageViews(filtered, branchRows) {
    const pal = getPalette();

    upsertChart("branchPackages", "chart-branch-packages", {
      type: "bar",
      data: {
        labels: branchRows.map((b) => b.code),
        datasets: [
          { label: "Highest", data: branchRows.map((b) => (b.sal.max !== null ? Number(b.sal.max.toFixed(2)) : null)), backgroundColor: pal.cyanMid, borderRadius: 6 },
          { label: "Average", data: branchRows.map((b) => (b.sal.mean !== null ? Number(b.sal.mean.toFixed(2)) : null)), backgroundColor: pal.cyan, borderRadius: 6 },
          { label: "Median", data: branchRows.map((b) => (b.sal.median !== null ? Number(b.sal.median.toFixed(2)) : null)), backgroundColor: pal.cyanLight, borderRadius: 6 },
        ],
      },
      options: chartOptions(pal, {
        scales: {
          x: { ticks: { color: pal.muted }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: pal.muted }, grid: { color: pal.grid } },
        },
      }),
    });
    els["caption-branch-packages"].textContent = branchRows
      .map((b) => `${b.code}: High ${fmtLpa(b.sal.max, false)} / Avg ${fmtLpa(b.sal.mean, false)} / Med ${fmtLpa(b.sal.median, false)}`)
      .join(" · ");

    const bins = state.raw.meta.histogram_bins;
    const validPackages = filtered.placements.map((p) => p.package_lpa).filter((v) => v !== null && v !== undefined);
    const counts = bins.map((b) => validPackages.filter((v) => v >= b.min && v < b.max).length);

    upsertChart("packageHist", "chart-package-hist", {
      type: "bar",
      data: {
        labels: bins.map((b) => b.label),
        datasets: [{ label: "Placed Students", data: counts, backgroundColor: pal.cyan, borderRadius: 8 }],
      },
      options: chartOptions(pal, {
        scales: {
          x: { ticks: { color: pal.muted }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: pal.muted }, grid: { color: pal.grid } },
        },
        plugins: { legend: { display: false } },
      }),
    });
    els["caption-package-hist"].textContent = bins.map((b, i) => `${b.label}: ${counts[i]}`).join(" · ");

    els["tbody-quartiles"].innerHTML = branchRows
      .map(
        (b) => `
        <tr>
          <td><strong>${escapeHtml(b.name)}</strong> (${escapeHtml(b.code)})</td>
          <td>${fmtNum(b.sal.count)}</td>
          <td>${b.undisclosedCount > 0 ? `<span class="pill pill-na">${b.undisclosedCount} N/A</span>` : "0"}</td>
          <td>${fmtLpa(b.sal.min, false)}</td>
          <td>${fmtLpa(b.sal.q1, false)}</td>
          <td><strong>${fmtLpa(b.sal.median, false)}</strong></td>
          <td>${fmtLpa(b.sal.q3, false)}</td>
          <td><strong>${fmtLpa(b.sal.max, false)}</strong></td>
          <td>${fmtLpa(b.sal.mean, false)}</td>
        </tr>`
      )
      .join("");
  }

  function renderCompanyViews(filtered) {
    const pal = getPalette();
    const branch = state.filters.branch;
    const aggMap = new Map();

    filtered.companies.forEach((c) => {
      if (!aggMap.has(c.company_name)) {
        aggMap.set(c.company_name, { company_name: c.company_name, hired: 0, peakCtc: null });
      }
      const e = aggMap.get(c.company_name);
      if (branch === "ALL" && c.students_hired !== null && c.students_hired !== undefined) {
        e.hired += c.students_hired;
      }
      if (c.offered_ctc_lpa !== null && c.offered_ctc_lpa !== undefined) {
        e.peakCtc = e.peakCtc === null ? c.offered_ctc_lpa : Math.max(e.peakCtc, c.offered_ctc_lpa);
      }
    });

    if (branch !== "ALL") {
      filtered.placements.forEach((p) => {
        const e = aggMap.get(p.company_name);
        if (e) e.hired += 1;
      });
    }

    const aggList = Array.from(aggMap.values());
    const topRecruiters = aggList.filter((x) => x.hired > 0).sort((a, b) => b.hired - a.hired).slice(0, 8);
    const highestPaying = aggList.filter((x) => x.peakCtc !== null).sort((a, b) => b.peakCtc - a.peakCtc).slice(0, 8);

    upsertChart("topRecruiters", "chart-top-recruiters", {
      type: "bar",
      data: {
        labels: topRecruiters.map((c) => c.company_name),
        datasets: [{ label: "Students Hired", data: topRecruiters.map((c) => c.hired), backgroundColor: pal.cyanMid, borderRadius: 7 }],
      },
      options: {
        ...chartOptions(pal, {
          scales: {
            x: { beginAtZero: true, ticks: { color: pal.muted }, grid: { color: pal.grid } },
            y: { ticks: { color: pal.ink }, grid: { display: false } },
          },
          plugins: { legend: { display: false } },
        }),
        indexAxis: "y",
      },
    });
    els["caption-top-recruiters"].textContent = topRecruiters.map((c) => `${c.company_name}: ${c.hired}`).join(" · ");

    upsertChart("highestPaying", "chart-highest-paying", {
      type: "bar",
      data: {
        labels: highestPaying.map((c) => c.company_name),
        datasets: [{ label: "Peak CTC (LPA)", data: highestPaying.map((c) => c.peakCtc), backgroundColor: pal.cyanLight, borderRadius: 7 }],
      },
      options: {
        ...chartOptions(pal, {
          scales: {
            x: { beginAtZero: true, ticks: { color: pal.muted }, grid: { color: pal.grid } },
            y: { ticks: { color: pal.ink }, grid: { display: false } },
          },
          plugins: { legend: { display: false } },
        }),
        indexAxis: "y",
      },
    });
    els["caption-highest-paying"].textContent = highestPaying.map((c) => `${c.company_name}: ${fmtLpa(c.peakCtc)}`).join(" · ");

    renderCompanyTable(filtered.companies);
  }

  function getSortedCompanyRows(companyRows) {
    const q = state.filters.search.trim().toLowerCase();
    let rows = companyRows.filter((c) => {
      if (!q) return true;
      return (
        c.company_name.toLowerCase().includes(q) ||
        c.sector.toLowerCase().includes(q) ||
        c.academic_year.toLowerCase().includes(q) ||
        c.branches_targeted.join(" ").toLowerCase().includes(q)
      );
    });
    const { key, dir } = state.sort;
    const mult = dir === "asc" ? 1 : -1;
    return rows.slice().sort((a, b) => {
      const av = a[key];
      const bv = b[key];
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * mult;
      if (typeof av === "boolean" && typeof bv === "boolean") return (Number(av) - Number(bv)) * mult;
      return String(av).localeCompare(String(bv)) * mult;
    });
  }

  function renderCompanyTable(companyRows) {
    const rows = getSortedCompanyRows(companyRows);
    els["company-table-count"].textContent = `Showing ${rows.length} drive(s) · Click a company to filter dashboard`;

    document.querySelectorAll("#table-companies thead th").forEach((th) => {
      const btn = th.querySelector(".sort-btn");
      if (!btn) return;
      th.setAttribute("aria-sort", btn.dataset.sort === state.sort.key ? (state.sort.dir === "asc" ? "ascending" : "descending") : "none");
    });

    if (!rows.length) {
      els["tbody-companies"].innerHTML = `<tr><td colspan="9">No matching company drives.</td></tr>`;
      return;
    }

    els["tbody-companies"].innerHTML = rows
      .map((c) => {
        const offersStr = c.offers_made === null ? `<span class="pill pill-na">N/A</span>` : fmtNum(c.offers_made);
        const hiredStr = c.students_hired === null ? `<span class="pill pill-na">N/A</span>` : `<strong>${fmtNum(c.students_hired)}</strong>`;
        const ctcStr = c.offered_ctc_lpa === null ? `<span class="pill pill-na">N/A</span>` : fmtLpa(c.offered_ctc_lpa);
        let convStr = `<span class="pill">N/A</span>`;
        if (c.offers_made !== null && c.students_hired !== null) {
          convStr = c.offers_made === 0 ? "0%" : `${((c.students_hired / c.offers_made) * 100).toFixed(0)}%`;
        }
        return `
          <tr>
            <td><button type="button" class="company-link-btn" data-filter-company="${escapeHtml(c.company_name)}">${escapeHtml(c.company_name)}</button></td>
            <td>${escapeHtml(c.sector)}</td>
            <td>${escapeHtml(c.academic_year)}</td>
            <td>${escapeHtml(c.branches_targeted.join(", "))}</td>
            <td>${c.visited ? `<span class="pill pill-ok">Yes</span>` : "No"}</td>
            <td>${offersStr}</td>
            <td>${hiredStr}</td>
            <td>${ctcStr}</td>
            <td>${convStr}</td>
          </tr>`;
      })
      .join("");
  }

  function renderInsights(filtered, branchRows) {
    const validBranches = branchRows.filter((b) => !b.allUnavailable && b.pct !== null);
    const bestPct = validBranches.slice().sort((a, b) => b.pct - a.pct)[0];
    const bestAvg = validBranches.filter((b) => b.sal.mean !== null).sort((a, b) => b.sal.mean - a.sal.mean)[0];
    const completed = computeYearlyRows(state.filters.branch, state.filters.company).filter(
      (y) => y.pct !== null && y.cycleStatus === "Completed"
    );
    const peakYear = completed.slice().sort((a, b) => b.pct - a.pct)[0];
    const zeroHireCount = filtered.companies.filter((c) => c.visited && (c.offers_made === 0 || c.students_hired === 0)).length;

    const cards = [
      {
        title: "Top Branch Rate",
        body: bestPct ? `${bestPct.code} leads at ${fmtPct(bestPct.pct)} (${fmtNum(bestPct.placed)}/${fmtNum(bestPct.eligible)}).` : "N/A for selection.",
      },
      {
        title: "Highest Avg CTC",
        body: bestAvg ? `${bestAvg.code} averages ${fmtLpa(bestAvg.sal.mean)} (median ${fmtLpa(bestAvg.sal.median)}).` : "N/A for selection.",
      },
      {
        title: "Peak Completed Year",
        body: peakYear ? `${peakYear.year} hit ${fmtPct(peakYear.pct)} placement & ${fmtLpa(peakYear.average)} avg.` : "No completed cycle in selection.",
      },
      {
        title: "Funnel Drop-Offs",
        body: `${zeroHireCount} visiting drive(s) ended with 0 offers or 0 hires — kept distinct from Visited.`,
      },
    ];

    els["insights-grid"].innerHTML = cards
      .map((c) => `<article class="insight-chip"><h4>${escapeHtml(c.title)}</h4><p>${escapeHtml(c.body)}</p></article>`)
      .join("");
  }

  function renderDataNotes() {
    els["data-notes-list"].innerHTML = (state.raw.data_notes || [])
      .map(
        (n) => `
        <article class="bento-card note-card">
          <div class="note-header">
            <span class="note-scope">${escapeHtml(n.id)} · ${escapeHtml(n.scope)}</span>
            <span class="pill ${n.severity.toUpperCase().includes("NOT AVAILABLE") ? "pill-na" : "pill-warn"}">${escapeHtml(n.severity)}</span>
          </div>
          <p>${escapeHtml(n.detail)}</p>
        </article>`
      )
      .join("");
  }

  function renderAll() {
    if (!state.raw) return;
    syncPillStates();
    const { year, branch, company } = state.filters;
    els["active-scope-badge"].textContent = `Showing: ${year === "ALL" ? "All Years" : year} · ${branch === "ALL" ? "All Branches" : branch} · ${company === "ALL" ? "All Companies" : company}`;

    const filtered = getFilteredData();
    renderKpis(filtered);
    renderOverviewAndYearlyCharts();
    const branchRows = renderBranchViews();
    renderPackageViews(filtered, branchRows);
    renderCompanyViews(filtered);
    renderInsights(filtered, branchRows);
  }

  // --------------------------------------------------------------------------
  // CSV Export & Events
  // --------------------------------------------------------------------------
  function csvCell(val) {
    const s = val === null || val === undefined ? "N/A" : String(val);
    return `"${s.replace(/"/g, '""')}"`;
  }

  function exportFilteredCsv() {
    const rows = getSortedCompanyRows(getFilteredData().companies);
    const headers = ["company_id", "academic_year", "company_name", "sector", "tier", "branches_targeted", "visited", "offers_made", "students_hired", "offered_ctc_lpa", "data_status"];
    const lines = [
      headers.join(","),
      ...rows.map((r) =>
        [r.company_id, r.academic_year, r.company_name, r.sector, r.tier, r.branches_targeted.join(";"), r.visited ? "YES" : "NO", r.offers_made, r.students_hired, r.offered_ctc_lpa, r.data_status]
          .map(csvCell)
          .join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `placement_companies_${state.filters.year}_${state.filters.branch}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function resetFilters() {
    state.filters = { year: "ALL", branch: "ALL", company: "ALL", search: "" };
    els["company-search"].value = "";
    renderAll();
  }

  function bindEvents() {
    els["year-pills"].addEventListener("click", (e) => {
      const btn = e.target.closest("[data-year]");
      if (!btn) return;
      state.filters.year = btn.dataset.year;
      renderAll();
    });

    els["branch-pills"].addEventListener("click", (e) => {
      const btn = e.target.closest("[data-branch]");
      if (!btn) return;
      state.filters.branch = btn.dataset.branch;
      renderAll();
    });

    els["company-picker-btn"].addEventListener("click", (e) => {
      e.stopPropagation();
      togglePopover();
    });

    els["company-popover-search"].addEventListener("input", (e) => {
      renderCompanyPopoverList(e.target.value);
    });

    els["company-popover-list"].addEventListener("click", (e) => {
      const item = e.target.closest("[data-company]");
      if (!item) return;
      state.filters.company = item.dataset.company;
      togglePopover(false);
      renderAll();
    });

    document.addEventListener("click", (e) => {
      if (!els["company-popover"].classList.contains("hidden") && !e.target.closest(".company-picker")) {
        togglePopover(false);
      }
    });

    els["reset-filters-btn"].addEventListener("click", resetFilters);
    els["empty-reset-btn"].addEventListener("click", resetFilters);

    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (state.showAll) {
          state.showAll = false;
          els["show-all-btn"].setAttribute("aria-pressed", "false");
          els["main-content"].classList.remove("show-all-mode");
        }
        switchTab(btn.dataset.tab);
      });
    });

    document.querySelectorAll(".jump-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        switchTab(btn.dataset.jump);
        els["main-content"].scrollIntoView({ behavior: "smooth" });
      });
    });

    els["show-all-btn"].addEventListener("click", () => {
      state.showAll = !state.showAll;
      els["show-all-btn"].setAttribute("aria-pressed", String(state.showAll));
      els["main-content"].classList.toggle("show-all-mode", state.showAll);
      switchTab(state.activeTab);
    });

    els["hero-explore-btn"].addEventListener("click", () => {
      els["year-pills"].scrollIntoView({ behavior: "smooth", block: "center" });
    });

    els["company-search"].addEventListener("input", (e) => {
      state.filters.search = e.target.value;
      if (state.raw) renderCompanyTable(getFilteredData().companies);
    });

    els["tbody-companies"].addEventListener("click", (e) => {
      const btn = e.target.closest("[data-filter-company]");
      if (!btn) return;
      const name = btn.dataset.filterCompany;
      state.filters.company = state.filters.company === name ? "ALL" : name;
      renderAll();
    });

    document.querySelectorAll(".sort-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.sort;
        if (state.sort.key === key) {
          state.sort.dir = state.sort.dir === "asc" ? "desc" : "asc";
        } else {
          state.sort.key = key;
          state.sort.dir = key === "company_name" || key === "sector" || key === "academic_year" ? "asc" : "desc";
        }
        if (state.raw) renderCompanyTable(getFilteredData().companies);
      });
    });

    els["export-csv-btn"].addEventListener("click", exportFilteredCsv);

    els["theme-toggle"].addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      if (state.theme === "light") {
        document.documentElement.setAttribute("data-theme", "light");
        els["theme-toggle"].textContent = "Light";
      } else {
        document.documentElement.removeAttribute("data-theme");
        els["theme-toggle"].textContent = "Dark";
      }
      renderAll();
    });

    els["print-btn"].addEventListener("click", () => window.print());
  }

  // --------------------------------------------------------------------------
  // Bootstrap
  // --------------------------------------------------------------------------
  async function init() {
    cacheDom();
    bindEvents();

    try {
      const payload = window.__INLINE_DATA__
        ? window.__INLINE_DATA__
        : await (async () => {
            const res = await fetch("data/data.json", { cache: "no-store" });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.json();
          })();

      state.raw = payload;
      els["loading-state"].classList.add("hidden");
      renderHeaderMeta();
      buildPillFilters();
      renderDataNotes();
      renderAll();
      switchTab("overview");
    } catch (err) {
      els["loading-state"].classList.add("hidden");
      els["error-state"].classList.remove("hidden");
      els["error-message"].textContent = err.message;
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
