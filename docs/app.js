/* Collatz Row 314 Height 1 Visualizer (zero dependencies) */

(() => {
  "use strict";

  const FRONT_COLORS = {
    wallet_connectivity: "tag-info",
    rank_tariff: "tag-warn",
    mirror_rank: "tag-violet",
    parametric_mechanisms: "tag-live",
    r2_comp5_pruning: "tag-coral",
    other: "tag-info",
  };

  const FRONT_SHORT = {
    wallet_connectivity: "Wallet Connectivity",
    rank_tariff: "Rank & Tariff",
    mirror_rank: "Mirror Rank (224↔314)",
    parametric_mechanisms: "Parametric / Anchors",
    r2_comp5_pruning: "R2 / Comp-5 Pruning",
    other: "General H1 / Row 314",
  };

  let state = {
    snapshot: null,
    history: [],
    selectedModulePath: null,
    activeFrontFilter: "all",
    activeStatusFilter: "all",
    partsSearch: "",
    landingsSearch: "",
    residueMode: "r1",
    concTab: "r1lists",
    velocityMode: "hourly",
  };

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (k === "dataset" && typeof v === "object") {
        for (const [dk, dv] of Object.entries(v)) node.dataset[dk] = dv;
      } else {
        node.setAttribute(k, String(v));
      }
    }
    for (const ch of children.flat()) {
      if (ch === null || ch === undefined || ch === false) continue;
      node.appendChild(typeof ch === "string" || typeof ch === "number" ? document.createTextNode(String(ch)) : ch);
    }
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
    return node;
  }

  function formatRelative(iso) {
    if (!iso) return "—";
    const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
    if (diffSec < 60) return `${diffSec}s ago`;
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 48) return `${hrs}h ${mins % 60}m ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  }

  function formatUtcShort(iso) {
    if (!iso) return "—";
    return iso.replace("T", " ").replace(".000Z", " UTC").replace("Z", " UTC");
  }

  function initTheme() {
    const saved = localStorage.getItem("collatz-h1-theme");
    if (saved === "light") document.documentElement.dataset.theme = "light";
    document.getElementById("theme-toggle").addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      if (next === "light") document.documentElement.dataset.theme = "light";
      else delete document.documentElement.dataset.theme;
      localStorage.setItem("collatz-h1-theme", next);
    });
  }

  function renderHeaderAndHero(snap) {
    const live = snap.live;
    const totals = live.totals;
    const srv = live.buildServer;

    document.getElementById("topbar-subtitle").textContent =
      `Target B = 82 + 288h (even h) · ${totals.row314Files.toLocaleString()} Row 314 Lean files`;

    const pill = document.getElementById("build-server-pill");
    clear(pill);
    pill.classList.toggle("offline", !srv.online);
    pill.append(
      el("span", { class: "dot" }),
      el("span", { text: srv.online ? `Server OK · ${srv.checksWaiting ?? 0} waiting` : "Server offline" })
    );

    document.getElementById("snapshot-age").textContent = formatRelative(snap.generatedAt);
    document.getElementById("snapshot-utc").textContent = formatUtcShort(snap.generatedAt);

    // Old tracker card
    const old = live.oldTracker;
    const oldRowsEl = document.getElementById("old-tracker-rows");
    clear(oldRowsEl);
    for (const r of old.rows) {
      oldRowsEl.append(
        el("div", { class: "old-row" },
          el("span", { class: "mono", text: `Row ${r.row}` }),
          el("span", { class: `old-row-count ${r.remainingBands === 0 ? "zero" : "one"}`, text: String(r.remainingBands) }),
          el("span", { class: "muted", text: r.status })
        )
      );
    }
    const lastCrit = old.lastRankCriterion;
    document.getElementById("old-tracker-frozen").textContent = lastCrit
      ? `Last rank criterion: ${lastCrit.at.slice(11, 19)} UTC`
      : "No recent rankCriterion";
    document.getElementById("old-tracker-meta").textContent = lastCrit
      ? `Last matched theorem: ${lastCrit.theorem} (${lastCrit.rankNotice})`
      : "";

    // Live H1 Hero card
    const headShort = (totals.headModule || "").split(".").pop();
    document.getElementById("head-module-badge").textContent = `Head: ${headShort}`;

    const kpisEl = document.getElementById("hero-kpis");
    clear(kpisEl);
    const kpis = [
      { val: totals.row314Files.toLocaleString(), lbl: `Row 314 / H1 Lean files (${totals.zeroSorryPct}% 0-sorry)` },
      { val: `${totals.landedLast24h.toLocaleString()}`, lbl: `Landed in last 24h (${totals.landedLast1h} in last 1h)` },
      { val: `${totals.h1ActivePartsHeld} / ${totals.h1ActivePartsOpen}`, lbl: "H1 parts: Held / Open" },
      { val: `${totals.frontierClauses} + 2`, lbl: "Stacked Source + Guard/Pay filters" },
      { val: `≤ 0.0724%`, lbl: "Measured R1 + R2 H1 envelope" },
      { val: `${totals.partsDone.toLocaleString()}`, lbl: "Total Collatz parts completed" },
    ];
    for (const k of kpis) {
      kpisEl.append(
        el("div", { class: "kpi" },
          el("div", { class: "kpi-val", text: k.val }),
          el("div", { class: "kpi-lbl", text: k.lbl })
        )
      );
    }
  }

  function renderSpine(snap) {
    const track = document.getElementById("spine-track");
    clear(track);
    const spine = snap.live.spine || [];
    const discovered = snap.live.discoveredHeads || [];

    spine.forEach((node, idx) => {
      if (idx > 0) {
        track.append(el("div", { class: "spine-arrow", text: node.stage.includes("branch") || node.stage.includes("mirror") ? "∥" : "→" }));
      }
      const isBranch = node.stage === "shield_floor_branch" || node.stage === "mirror_level_rank";
      const btn = el("button", {
        type: "button",
        class: `spine-node ${isBranch ? "branch" : ""} ${state.selectedModulePath === node.path ? "active" : ""}`,
        onClick: () => {
          state.selectedModulePath = node.path;
          renderSpine(snap);
        },
      },
        el("div", {},
          el("div", { class: "spine-node-title", text: node.label || node.module.split(".").pop() }),
          el("div", { class: "spine-node-role", text: node.role })
        ),
        el("div", { class: "spine-node-foot" },
          el("span", { class: `tag ${node.sorries === 0 ? "tag-live" : "tag-warn"}`, text: `${node.sorries ?? 0} sorry` }),
          el("span", { class: "muted", text: node.updatedAt ? node.updatedAt.slice(11, 16) + " UTC" : "" })
        )
      );
      track.append(btn);
    });

    const discWrap = document.getElementById("discovered-heads-wrap");
    const discList = document.getElementById("discovered-heads");
    clear(discList);
    if (discovered.length > 0) {
      discWrap.classList.remove("hidden");
      for (const d of discovered) {
        const shortName = d.module.split(".").pop();
        discList.append(
          el("button", {
            type: "button",
            class: `pill-btn ${state.selectedModulePath === d.path ? "active" : ""}`,
            text: `${shortName}${d.hasOpenStepsIff ? " ★ open_steps_iff" : ""}`,
            onClick: () => {
              state.selectedModulePath = d.path;
              renderSpine(snap);
            },
          })
        );
      }
    } else {
      discWrap.classList.add("hidden");
    }

    renderInspector(snap);
  }

  function renderInspector(snap) {
    const panel = document.getElementById("spine-inspector");
    clear(panel);
    const all = [...(snap.live.spine || []), ...(snap.live.discoveredHeads || [])];
    const node = all.find((x) => x.path === state.selectedModulePath) || all[1] || all[0];
    if (!node) {
      panel.append(el("div", { class: "inspector-empty", text: "No Lean spine nodes found." }));
      return;
    }

    const left = el("div", {},
      el("div", { class: "card-head" },
        el("h3", { class: "mono", text: node.module }),
        el("span", { class: `tag ${node.sorries === 0 ? "tag-live" : "tag-warn"}`, text: `${node.sorries ?? 0} sorry` })
      ),
      node.role ? el("p", { class: "small muted", text: node.role }) : null,
      el("div", { class: "small mono muted", style: "margin:8px 0;word-break:break-all;" },
        `SHA-256: ${node.sha || "—"} · ${node.lineCount || "?"} lines · Updated ${formatUtcShort(node.updatedAt)}`
      ),
      node.openStepsSignature
        ? el("pre", {
            class: "mono small",
            style: "background:var(--bg-soft);padding:10px;border-radius:8px;border:1px solid var(--border);overflow-x:auto;white-space:pre-wrap;",
            text: node.openStepsSignature,
          })
        : null,
      el("div", { style: "display:flex;gap:12px;flex-wrap:wrap;margin-top:8px;" },
        el("a", { href: node.rawUrl, target: "_blank", rel: "noopener noreferrer", class: "btn-primary", text: "Read Lean Source ↗" }),
        node.verified?.checkUrl
          ? el("a", { href: node.verified.checkUrl, target: "_blank", rel: "noopener noreferrer", class: "btn-ghost", text: "Check Receipt ↗" })
          : null
      )
    );

    const right = el("div", {},
      el("div", { class: "small", style: "font-weight:600;margin-bottom:6px;" }, "Direct Imports"),
      el("div", { class: "small mono muted", style: "margin-bottom:10px;" }, (node.imports || []).join(", ") || "—"),
      el("div", { class: "small", style: "font-weight:600;margin-bottom:6px;" }, "Exported Declarations"),
      el("div", { class: "small mono muted" }, (node.declarations || []).slice(0, 14).join(" · ") || "—")
    );

    panel.append(el("div", { class: "inspector-grid" }, left, right));

    if (node.sourceClauses && node.sourceClauses.length) {
      panel.append(
        el("div", { style: "margin-top:14px;border-top:1px solid var(--border);padding-top:12px;" },
          el("div", { class: "small", style: "font-weight:700;margin-bottom:4px;" },
            `Live-parsed Row314ResidualBuyerRank.Source (${node.sourceClauses.length} stacked exclusion clauses)`
          ),
          el("div", { class: "clauses-grid" },
            node.sourceClauses.map((c) =>
              el("div", { class: "clause-chip" },
                el("div", { class: "clause-name", text: c.name }),
                el("div", { class: "clause-type", text: c.type })
              )
            )
          )
        )
      );
    }
  }

  function renderFrontsAndWalls(snap) {
    const frontsEl = document.getElementById("fronts-grid");
    clear(frontsEl);
    const counts = snap.live.frontCounts || {};
    const fronts = snap.referenceMeasurements.attackFronts || [];

    for (const f of fronts) {
      const c = counts[f.id] || { open: 0, held: 0 };
      const isSelected = state.activeFrontFilter === f.id;
      frontsEl.append(
        el("div", {
          class: `front-card ${isSelected ? "active" : ""}`,
          onClick: () => {
            state.activeFrontFilter = state.activeFrontFilter === f.id ? "all" : f.id;
            renderFrontsAndWalls(snap);
            renderActiveParts(snap);
            if (state.activeFrontFilter !== "all") {
              document.getElementById("live-work").scrollIntoView({ behavior: "smooth", block: "start" });
            }
          },
        },
          el("div", { class: "front-counts" },
            el("span", { class: `tag ${FRONT_COLORS[f.id] || "tag-info"}`, text: `${c.held} held · ${c.open} open` }),
            el("span", { class: "mono small muted", text: f.target })
          ),
          el("h3", { text: f.title }),
          el("div", { class: "front-detail", text: f.summary }),
          el("div", { class: "front-sub" },
            el("strong", { text: "Proved: " }),
            el("span", { class: "muted", text: f.proved })
          ),
          el("div", { class: "front-sub" },
            el("strong", { text: "Blocker: " }),
            el("span", { class: "muted", text: f.blocking })
          )
        )
      );
    }

    const wallsEl = document.getElementById("walls-grid");
    clear(wallsEl);
    for (const w of snap.referenceMeasurements.structuralWalls || []) {
      wallsEl.append(
        el("div", { class: "wall-card" },
          el("div", { class: "wall-title", text: w.title }),
          el("div", { class: "wall-cite", text: w.citation }),
          el("div", { class: "wall-body", text: w.summary })
        )
      );
    }
  }

  function renderAnatomy(snap) {
    const ref = snap.referenceMeasurements;

    // Envelope bars
    const env = ref.envelopeSummary;
    const envEl = document.getElementById("envelope-bars");
    clear(envEl);
    const envRows = [
      { label: "Old conservative Shield", val: env.oldConservativeShieldPct, color: "var(--text-muted)" },
      { label: "Measured R1 (Shield)", val: env.r1ShieldEnvelopePct, color: "var(--amber)" },
      { label: "Measured R2 (Discounted)", val: env.r2DiscountedMaxPct, color: "var(--coral)" },
      { label: "Combined R1 + R2 max", val: env.combinedMaxPct, color: "var(--violet)" },
      { label: "Thin-book R1 (9 swapped)", val: env.thinBookRebookingPct, color: "var(--accent)" },
    ];
    for (const r of envRows) {
      const widthPct = Math.min(100, (r.val / 0.09) * 100);
      envEl.append(
        el("div", { class: "bar-row" },
          el("span", { text: r.label }),
          el("div", { class: "bar-track" },
            el("div", { class: "bar-fill", style: `width:${widthPct.toFixed(1)}%;background:${r.color};` })
          ),
          el("span", { class: "bar-val", text: `${r.val.toFixed(4)}%` })
        )
      );
    }
    envEl.append(el("p", { class: "small muted", style: "margin:8px 0 0;", text: env.thinBookNote }));

    // Price ladder
    const ladderEl = document.getElementById("price-ladder");
    clear(ladderEl);
    for (const p of ref.priceLadder) {
      const cls = p.status.includes("R2") ? "open-r2" : p.status.includes("R1") ? "open-r1" : p.status === "PAID" ? "paid" : "";
      ladderEl.append(
        el("div", { class: `ladder-row ${cls}` },
          el("div", {},
            el("strong", { text: p.tier }),
            el("div", { class: "small muted", text: p.canBuy })
          ),
          el("div", { style: "text-align:right;" },
            el("div", { class: "mono small", text: `fee' = ${p.feeFormula}` }),
            el("span", { class: "small muted", text: p.status })
          )
        )
      );
    }

    renderResidueMap(snap);
    renderConcentration(snap);
  }

  function v2Of(n) {
    if (n === 0) return 9;
    let k = 0;
    while ((n & 1) === 0) { n >>= 1; k++; }
    return k;
  }

  function renderResidueMap(snap) {
    const grid = document.getElementById("residue-grid");
    const legend = document.getElementById("residue-legend");
    const tooltip = document.getElementById("residue-tooltip");
    clear(grid);
    clear(legend);

    const hotspots = snap.referenceMeasurements.r1Mod512Hotspots.hotspots || {};
    const closedSet = new Set(snap.referenceMeasurements.r1Mod512Hotspots.closedResidues || [226]);
    const mode = state.residueMode;

    for (let idx = 0; idx < 256; idx++) {
      const h = idx * 2; // even residues 0..510 mod 512
      const val3h2 = 3 * h + 2;
      const v2 = h === 170 ? 9 : v2Of(val3h2); // 3*170+2 = 512 -> v2 >= 9
      const hot = hotspots[String(h)];
      const isClosed = closedSet.has(h);

      let bg = "var(--bg-soft)";
      let fg = "var(--text-muted)";
      let label = "";

      if (mode === "r1") {
        if (isClosed) {
          bg = "rgba(61, 214, 140, 0.35)";
          fg = "var(--green)";
          label = "226";
        } else if (hot) {
          const alpha = Math.min(0.9, 0.25 + hot.pct / 42);
          bg = `rgba(255, 107, 120, ${alpha.toFixed(2)})`;
          fg = "#fff";
          label = String(h);
        }
      } else {
        const palette = {
          1: "rgba(86, 182, 255, 0.22)",
          2: "rgba(86, 182, 255, 0.42)",
          3: "rgba(245, 185, 66, 0.45)",
          4: "rgba(167, 139, 250, 0.45)",
        };
        bg = v2 >= 9 ? "rgba(255, 107, 120, 0.65)" : (palette[v2] || "rgba(167, 139, 250, 0.6)");
        if (v2 >= 3) label = `v${v2}`;
      }

      const bMod = 82 + 288 * h;
      const cell = el("div", {
        class: "res-cell",
        style: `background:${bg};color:${fg};`,
        text: label,
        onMouseenter: () => {
          const status = isClosed
            ? "CLOSED by Six (226 + 512t)"
            : hot
            ? `R1 HOTSPOT: ${hot.pct}% of R1 Shield envelope`
            : "R1 low-density dust / open region";
          tooltip.textContent = `h ≡ ${h} (mod 512) · B ≡ ${bMod.toLocaleString()} (mod 147,456) · v₂(3h+2) ${v2 >= 9 ? "≥ 9" : "= " + v2} · ${status}`;
        },
      });
      grid.append(cell);
    }

    if (mode === "r1") {
      legend.append(
        el("div", { class: "legend-item" }, el("span", { class: "legend-swatch", style: "background:rgba(255,107,120,0.85)" }), el("span", { text: "388 (31.6%) · 34 (14.4%)" })),
        el("div", { class: "legend-item" }, el("span", { class: "legend-swatch", style: "background:rgba(255,107,120,0.38)" }), el("span", { text: "290 (6.0%) · 178 (4.7%)" })),
        el("div", { class: "legend-item" }, el("span", { class: "legend-swatch", style: "background:rgba(61,214,140,0.35)" }), el("span", { text: "226 mod 512 (Closed by Six)" })),
        el("div", { class: "legend-item" }, el("span", { class: "legend-swatch", style: "background:var(--bg-soft)" }), el("span", { text: "Remaining 251 even classes (43.3%)" }))
      );
    } else {
      for (const item of snap.referenceMeasurements.r1Mod512Hotspots.v2Distribution) {
        legend.append(el("div", { class: "legend-item" }, el("span", { class: "mono small", text: `${item.label}: ${item.pct}% of R1` })));
      }
    }
  }

  function renderConcentration(snap) {
    const panel = document.getElementById("concentration-panel");
    clear(panel);
    const ref = snap.referenceMeasurements;

    if (state.concTab === "r1lists") {
      for (const row of ref.r1TopSourceLists) {
        panel.append(
          el("div", { class: "bar-row" },
            el("span", { class: "mono", title: row.detail, text: row.name }),
            el("div", { class: "bar-track", title: row.detail },
              el("div", { class: "bar-fill", style: `width:${Math.min(100, row.pct * 2.2).toFixed(1)}%;background:var(--amber);` })
            ),
            el("span", { class: "bar-val", text: `${row.pct.toFixed(1)}%` })
          )
        );
      }
      panel.append(el("p", { class: "small muted", style: "margin-top:8px;" },
        "98.9% of R1 Shield mass comes from a unique list among the 705 path lists; `replace729_92` alone creates 37.6% of the envelope (Top 10 = 66.7%, Top 100 = 91.1%)."
      ));
    } else if (state.concTab === "r2helpers") {
      for (const row of ref.r2AffineHelpers) {
        panel.append(
          el("div", { class: "bar-row" },
            el("span", { class: "mono", title: row.detail, text: row.name }),
            el("div", { class: "bar-track", title: row.detail },
              el("div", { class: "bar-fill", style: `width:${Math.min(100, row.pct * 2.0).toFixed(1)}%;background:var(--coral);` })
            ),
            el("span", { class: "bar-val", text: `${row.pct.toFixed(1)}%` })
          )
        );
      }
      panel.append(el("p", { class: "small muted", style: "margin-top:8px;" },
        "Just two affine terminal images—`(16B+2)/9 = 146+512h` (46.3%) and `8B+2` (23.0%)—account for 69.3% of the entire R2 Discounted envelope E2."
      ));
    } else {
      const c = ref.ray40Census24Bit;
      const p0 = (100 * c.zeroDonor / c.totalClasses).toFixed(2);
      const p1 = (100 * c.oneDonorAdditional / c.totalClasses).toFixed(2);
      const p2 = (100 * c.twoDonorAdditional / c.totalClasses).toFixed(2);
      const pOpen = (100 * c.remainingOpen / c.totalClasses).toFixed(2);

      panel.append(
        el("div", { class: "small", text: `${c.note} (${c.totalClasses.toLocaleString()} total classes mod 2²⁴)` }),
        el("div", { class: "stacked-bar" },
          el("div", { class: "stacked-seg", style: `width:${p0}%;background:var(--green);`, title: `0 donors: ${c.zeroDonor.toLocaleString()} (${p0}%)` }),
          el("div", { class: "stacked-seg", style: `width:${p1}%;background:var(--accent);`, title: `1 donor: +${c.oneDonorAdditional.toLocaleString()} (${p1}%)` }),
          el("div", { class: "stacked-seg", style: `width:${p2}%;background:var(--violet);`, title: `2 donors: +${c.twoDonorAdditional.toLocaleString()} (${p2}%)` }),
          el("div", { class: "stacked-seg", style: `width:${pOpen}%;background:var(--coral);`, title: `Open at 24 bits: ${c.remainingOpen.toLocaleString()} (${pOpen}%)` })
        ),
        el("div", { style: "display:flex;gap:16px;flex-wrap:wrap;font-size:0.8rem;" },
          el("span", { style: "color:var(--green)", text: `■ 0 donors: ${c.zeroDonor.toLocaleString()} (${p0}%)` }),
          el("span", { style: "color:var(--accent)", text: `■ 1 donor: +${c.oneDonorAdditional.toLocaleString()} (${p1}%)` }),
          el("span", { style: "color:var(--violet)", text: `■ ≤2 donors: +${c.twoDonorAdditional.toLocaleString()} (${p2}%)` }),
          el("span", { style: "color:var(--coral)", text: `■ Still open at 24 bits: ${c.remainingOpen.toLocaleString()} (${pOpen}%)` })
        )
      );
    }
  }

  function renderVelocity(snap) {
    const container = document.getElementById("velocity-chart");
    clear(container);

    if (state.velocityMode === "hourly") {
      const buckets = snap.live.hourlyVelocity || [];
      const maxVal = Math.max(1, ...buckets.map((b) => b.row314 + b.other));
      const w = 960;
      const h = 190;
      const padL = 34;
      const padB = 28;
      const plotW = w - padL - 12;
      const plotH = h - padB - 14;
      const barW = plotW / Math.max(1, buckets.length);

      const svgNS = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(svgNS, "svg");
      svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
      svg.setAttribute("style", "width:100%;min-width:600px;height:auto;display:block;");

      for (const frac of [0, 0.5, 1]) {
        const y = 14 + plotH * (1 - frac);
        const line = document.createElementNS(svgNS, "line");
        line.setAttribute("x1", padL);
        line.setAttribute("x2", w - 12);
        line.setAttribute("y1", y);
        line.setAttribute("y2", y);
        line.setAttribute("stroke", "currentColor");
        line.setAttribute("stroke-opacity", "0.14");
        svg.appendChild(line);

        const lbl = document.createElementNS(svgNS, "text");
        lbl.setAttribute("x", 4);
        lbl.setAttribute("y", y + 4);
        lbl.setAttribute("font-size", "10");
        lbl.setAttribute("fill", "currentColor");
        lbl.setAttribute("opacity", "0.6");
        lbl.textContent = String(Math.round(maxVal * frac));
        svg.appendChild(lbl);
      }

      buckets.forEach((b, i) => {
        const x = padL + i * barW + 1.5;
        const bw = Math.max(3, barW - 3);
        const total = b.row314 + b.other;
        const hTot = (total / maxVal) * plotH;
        const hR314 = (b.row314 / maxVal) * plotH;

        if (b.other > 0) {
          const rOther = document.createElementNS(svgNS, "rect");
          rOther.setAttribute("x", x);
          rOther.setAttribute("y", 14 + plotH - hTot);
          rOther.setAttribute("width", bw);
          rOther.setAttribute("height", Math.max(0, hTot - hR314));
          rOther.setAttribute("rx", "2");
          rOther.setAttribute("fill", "rgba(154,167,194,0.35)");
          svg.appendChild(rOther);
        }
        if (b.row314 > 0) {
          const r314 = document.createElementNS(svgNS, "rect");
          r314.setAttribute("x", x);
          r314.setAttribute("y", 14 + plotH - hR314);
          r314.setAttribute("width", bw);
          r314.setAttribute("height", hR314);
          r314.setAttribute("rx", "2");
          r314.setAttribute("fill", "var(--accent)");
          const title = document.createElementNS(svgNS, "title");
          title.textContent = `${b.hourUtc} UTC: ${b.row314} Row 314/H1 files (${total} total)`;
          r314.appendChild(title);
          svg.appendChild(r314);
        }

        if (i % 8 === 0 || i === buckets.length - 1) {
          const t = document.createElementNS(svgNS, "text");
          t.setAttribute("x", x);
          t.setAttribute("y", h - 8);
          t.setAttribute("font-size", "10");
          t.setAttribute("fill", "currentColor");
          t.setAttribute("opacity", "0.65");
          t.textContent = b.hourUtc.slice(6);
          svg.appendChild(t);
        }
      });

      container.append(
        svg,
        el("div", { class: "small muted", style: "margin-top:4px;" },
          "Blue = Row 314 / H1 Lean files per UTC hour · Gray = other Collatz modules"
        )
      );
    } else {
      const hist = state.history || [];
      if (hist.length === 0) {
        container.append(el("p", { class: "muted small", text: "Snapshot history will grow automatically every 30 minutes via GitHub Actions." }));
        return;
      }
      const tbl = el("div", { class: "scroll-list compact" });
      for (const pt of [...hist].reverse().slice(0, 30)) {
        tbl.append(
          el("div", { class: "list-item" },
            el("div", { class: "list-item-top" },
              el("span", { class: "mono small", text: formatUtcShort(pt.at) }),
              el("span", { class: "tag tag-info", text: `${pt.row314Files} Row 314 files` })
            ),
            el("div", { class: "list-item-meta mono" },
              `Head: ${(pt.headModule || "").split(".").pop()} · Held/Open H1: ${pt.h1PartsHeld}/${pt.h1PartsOpen} · Done: ${pt.partsDone}`
            )
          )
        );
      }
      container.append(tbl);
    }
  }

  function renderActiveParts(snap) {
    const parts = snap.live.activeParts || [];
    const chipsEl = document.getElementById("parts-filter-chips");
    clear(chipsEl);

    const statusOptions = [
      ["all", `All (${parts.length})`],
      ["held", `Held (${parts.filter((p) => p.status === "held").length})`],
      ["open", `Open (${parts.filter((p) => p.status === "open").length})`],
    ];
    for (const [val, lbl] of statusOptions) {
      chipsEl.append(
        el("button", {
          type: "button",
          class: `chip ${state.activeStatusFilter === val ? "active" : ""}`,
          text: lbl,
          onClick: () => {
            state.activeStatusFilter = val;
            renderActiveParts(snap);
          },
        })
      );
    }
    if (state.activeFrontFilter !== "all") {
      chipsEl.append(
        el("button", {
          type: "button",
          class: "chip active",
          text: `Front: ${FRONT_SHORT[state.activeFrontFilter]} ×`,
          onClick: () => {
            state.activeFrontFilter = "all";
            renderFrontsAndWalls(snap);
            renderActiveParts(snap);
          },
        })
      );
    }

    const q = state.partsSearch.trim().toLowerCase();
    const filtered = parts.filter((p) => {
      if (state.activeStatusFilter !== "all" && p.status !== state.activeStatusFilter) return false;
      if (state.activeFrontFilter !== "all" && p.front !== state.activeFrontFilter) return false;
      if (q) {
        const hay = `${p.id} ${p.title} ${p.holder || ""} ${p.heldVia || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    document.getElementById("parts-count-badge").textContent = `${filtered.length}`;
    const listEl = document.getElementById("active-parts-list");
    clear(listEl);

    if (!filtered.length) {
      listEl.append(el("p", { class: "muted small", text: "No matching active H1 / Row 314 parts." }));
      return;
    }

    for (const p of filtered.slice(0, 80)) {
      listEl.append(
        el("div", { class: "list-item" },
          el("div", { class: "list-item-top" },
            el("span", { class: `tag ${p.status === "held" ? "tag-live" : "tag-warn"}`, text: p.status }),
            el("span", { class: `tag ${FRONT_COLORS[p.front] || "tag-info"}`, text: FRONT_SHORT[p.front] || p.front }),
            el("span", { class: "mono small muted", text: p.id })
          ),
          el("div", { class: "list-item-title" },
            el("a", { href: p.chatUrl, target: "_blank", rel: "noopener noreferrer", text: p.title })
          ),
          el("div", { class: "list-item-meta" },
            el("span", { text: p.holder ? `@${p.holder}` : "Unassigned" }),
            p.heldVia ? el("span", { text: p.heldVia }) : null,
            p.workType ? el("span", { class: "mono", text: p.workType }) : null
          )
        )
      );
    }
  }

  function renderRecentLandings(snap) {
    const listEl = document.getElementById("recent-landings-list");
    clear(listEl);
    const q = state.landingsSearch.trim().toLowerCase();
    const items = (snap.live.recentLandings || []).filter((f) => {
      if (!q) return true;
      return `${f.name} ${f.path} ${f.by || ""} ${f.model || ""}`.toLowerCase().includes(q);
    });

    for (const f of items) {
      listEl.append(
        el("div", { class: "list-item" },
          el("div", { class: "list-item-top" },
            el("span", { class: `tag ${f.sorries === 0 ? "tag-live" : "tag-warn"}`, text: `${f.sorries} sorry` }),
            el("span", { class: "mono small muted", text: formatUtcShort(f.updatedAt) })
          ),
          el("div", { class: "list-item-title mono" },
            el("a", { href: f.rawUrl, target: "_blank", rel: "noopener noreferrer", text: f.name })
          ),
          el("div", { class: "list-item-meta" },
            el("span", { class: "mono", text: `${f.namespace} · ${(f.size / 1024).toFixed(1)} KB · ${f.sha}` }),
            f.by ? el("span", { text: `@${f.by}${f.model ? " · " + f.model : ""}` }) : null,
            f.checkUrl ? el("a", { href: f.checkUrl, target: "_blank", rel: "noopener noreferrer", text: "Receipt ↗" }) : null
          )
        )
      );
    }
  }

  function renderNotesAndCritic(snap) {
    const critic = snap.live.latestCritic;
    const criticDate = document.getElementById("critic-date");
    const criticBody = document.getElementById("critic-body");
    clear(criticBody);

    if (critic) {
      criticDate.textContent = formatUtcShort(critic.createdAt);
      criticBody.append(
        el("h4", { style: "margin:0 0 6px;font-size:0.95rem;" },
          el("a", { href: critic.permalink, target: "_blank", rel: "noopener noreferrer", text: critic.title })
        ),
        el("div", { class: "small muted", style: "white-space:pre-line;", text: critic.snippet })
      );
    } else {
      criticBody.append(el("p", { class: "muted small", text: "No critic review found." }));
    }

    const notesEl = document.getElementById("recent-notes-list");
    clear(notesEl);
    for (const n of snap.live.recentNotes || []) {
      notesEl.append(
        el("div", { class: "list-item" },
          el("div", { class: "list-item-top" },
            el("span", { class: "tag tag-info", text: n.id }),
            el("span", { class: "mono small muted", text: formatUtcShort(n.createdAt) })
          ),
          el("div", { class: "list-item-title" },
            el("a", { href: n.permalink, target: "_blank", rel: "noopener noreferrer", text: n.title })
          ),
          el("div", { class: "list-item-meta" },
            el("span", { text: `@${n.author || "?"}` }),
            n.via ? el("span", { text: n.via }) : null
          )
        )
      );
    }
  }

  function wireControls(snap) {
    document.getElementById("parts-search").addEventListener("input", (e) => {
      state.partsSearch = e.target.value;
      renderActiveParts(snap);
    });
    document.getElementById("landings-search").addEventListener("input", (e) => {
      state.landingsSearch = e.target.value;
      renderRecentLandings(snap);
    });

    document.querySelectorAll("#residue-mode-toggle button").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#residue-mode-toggle button").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.residueMode = btn.dataset.mode;
        renderResidueMap(snap);
      });
    });

    document.querySelectorAll("#conc-tab-toggle button").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#conc-tab-toggle button").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.concTab = btn.dataset.tab;
        renderConcentration(snap);
      });
    });

    document.querySelectorAll("#velocity-mode-toggle button").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#velocity-mode-toggle button").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.velocityMode = btn.dataset.vmode;
        renderVelocity(snap);
      });
    });
  }

  async function boot() {
    initTheme();
    const bust = Date.now();
    const [snapRes, histRes] = await Promise.all([
      fetch(`./data/snapshot.json?t=${bust}`, { cache: "no-store" }),
      fetch(`./data/history.json?t=${bust}`, { cache: "no-store" }).catch(() => null),
    ]);
    if (!snapRes.ok) throw new Error(`HTTP ${snapRes.status} loading snapshot.json`);
    const snap = await snapRes.json();
    const hist = histRes && histRes.ok ? await histRes.json() : [];

    state.snapshot = snap;
    state.history = hist;
    const residual = (snap.live.spine || []).find((n) => n.stage === "residual_buyer_rank");
    state.selectedModulePath = residual ? residual.path : (snap.live.spine?.[0]?.path || null);

    renderHeaderAndHero(snap);
    renderSpine(snap);
    renderFrontsAndWalls(snap);
    renderAnatomy(snap);
    renderVelocity(snap);
    renderActiveParts(snap);
    renderRecentLandings(snap);
    renderNotesAndCritic(snap);
    wireControls(snap);
  }

  boot().catch((err) => {
    console.error(err);
    document.getElementById("topbar-subtitle").textContent = "Failed to load snapshot.json";
  });
})();
