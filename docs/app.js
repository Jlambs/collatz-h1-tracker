/* Collatz Row 314 Height 1 Visualizer with Time-Travel & Snapshot Diffing */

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

  const snapshotCache = new Map();

  const state = {
    latestSnapshot: null,
    viewedSnapshot: null,
    compareSnapshot: null,
    viewedId: "latest",
    compareId: "",
    diffOrderSwapped: false,
    diffTab: "landings",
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

  function formatCompactTime(iso) {
    if (!iso) return "—";
    return iso.slice(5, 16).replace("T", " ");
  }

  function formatDurationMs(ms) {
    const absSec = Math.max(0, Math.floor(Math.abs(ms) / 1000));
    const sign = ms < 0 ? "-" : "+";
    if (absSec < 60) return `${sign}${absSec}s`;
    const mins = Math.floor(absSec / 60);
    if (mins < 60) return `${sign}${mins}m`;
    const hrs = Math.floor(mins / 60);
    const remM = mins % 60;
    if (hrs < 48) return `${sign}${hrs}h ${remM}m`;
    return `${sign}${Math.floor(hrs / 24)}d ${hrs % 24}h`;
  }

  function formatDelta(n, { invertColor = false } = {}) {
    if (n === 0 || n === null || n === undefined || Number.isNaN(n)) {
      return { text: "0", cls: "delta-neutral" };
    }
    const sign = n > 0 ? "+" : "";
    const good = invertColor ? n < 0 : n > 0;
    return {
      text: `${sign}${n.toLocaleString()}`,
      cls: good ? "delta-pos" : "delta-neg",
    };
  }

  function getRefs(snap) {
    return snap?.referenceMeasurements || state.latestSnapshot?.referenceMeasurements;
  }

  function getLatestId() {
    if (state.history.length > 0) {
      return state.history[state.history.length - 1].id;
    }
    return state.latestSnapshot ? state.latestSnapshot.generatedAt.replace(/:/g, "-") : "latest";
  }

  function normalizeId(id) {
    if (!id || id === "latest") return "latest";
    return id;
  }

  function syncUrlParams() {
    const url = new URL(location.href);
    if (state.viewedId && state.viewedId !== "latest") url.searchParams.set("at", state.viewedId);
    else url.searchParams.delete("at");
    if (state.compareId) url.searchParams.set("compare", state.compareId);
    else url.searchParams.delete("compare");
    history.replaceState(history.state, "", url);
  }

  async function loadSnapshotById(id) {
    const norm = normalizeId(id);
    if (norm === "latest" || norm === getLatestId()) {
      return state.latestSnapshot;
    }
    if (snapshotCache.has(norm)) {
      return snapshotCache.get(norm);
    }
    const entry = state.history.find((h) => h.id === norm);
    const rel = entry?.snapshotFile || `snapshots/${norm}.json`;
    const res = await fetch(`./data/${rel}?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status} loading archived snapshot ${norm}`);
    const data = await res.json();
    if (!data.referenceMeasurements && state.latestSnapshot) {
      data.referenceMeasurements = state.latestSnapshot.referenceMeasurements;
    }
    snapshotCache.set(norm, data);
    return data;
  }

  function getEffectiveDiffPair() {
    if (!state.compareSnapshot) return null;
    const a = state.compareSnapshot;
    const b = state.viewedSnapshot;
    if (!a || !b) return null;
    if (state.diffOrderSwapped) {
      return { from: b, to: a };
    }
    if ((a.generatedAtMs || 0) <= (b.generatedAtMs || 0)) {
      return { from: a, to: b };
    }
    return { from: b, to: a };
  }

  function computeSnapshotDiff(fromSnap, toSnap) {
    const fTot = fromSnap.live.totals || {};
    const tTot = toSnap.live.totals || {};
    const elapsedMs = (toSnap.generatedAtMs || 0) - (fromSnap.generatedAtMs || 0);

    const kpis = [
      { label: "Row 314 / H1 Files", from: fTot.row314Files, to: tTot.row314Files, delta: (tTot.row314Files ?? 0) - (fTot.row314Files ?? 0) },
      { label: "Ledger Core R314", from: fTot.ledgerCoreRow314Files, to: tTot.ledgerCoreRow314Files, delta: (tTot.ledgerCoreRow314Files ?? 0) - (fTot.ledgerCoreRow314Files ?? 0) },
      { label: "Total Lean Files", from: fTot.totalLeanFiles, to: tTot.totalLeanFiles, delta: (tTot.totalLeanFiles ?? 0) - (fTot.totalLeanFiles ?? 0) },
      { label: "Parts Done (All)", from: fTot.partsDone, to: tTot.partsDone, delta: (tTot.partsDone ?? 0) - (fTot.partsDone ?? 0) },
      { label: "H1 Parts Held", from: fTot.h1ActivePartsHeld, to: tTot.h1ActivePartsHeld, delta: (tTot.h1ActivePartsHeld ?? 0) - (fTot.h1ActivePartsHeld ?? 0) },
      { label: "H1 Parts Open", from: fTot.h1ActivePartsOpen, to: tTot.h1ActivePartsOpen, delta: (tTot.h1ActivePartsOpen ?? 0) - (fTot.h1ActivePartsOpen ?? 0), invertColor: true },
      { label: "Source Clauses", from: fTot.frontierClauses, to: tTot.frontierClauses, delta: (tTot.frontierClauses ?? 0) - (fTot.frontierClauses ?? 0) },
    ];

    const fFronts = fromSnap.live.frontCounts || {};
    const tFronts = toSnap.live.frontCounts || {};
    const frontIds = Object.keys(FRONT_SHORT);
    const frontDeltas = frontIds.map((fid) => {
      const a = fFronts[fid] || { held: 0, open: 0 };
      const b = tFronts[fid] || { held: 0, open: 0 };
      return {
        id: fid,
        label: FRONT_SHORT[fid],
        heldFrom: a.held || 0,
        heldTo: b.held || 0,
        heldDelta: (b.held || 0) - (a.held || 0),
        openFrom: a.open || 0,
        openTo: b.open || 0,
        openDelta: (b.open || 0) - (a.open || 0),
      };
    });

    const fromLandingMap = new Map((fromSnap.live.recentLandings || []).map((x) => [x.path, x]));
    const newOrUpdatedLandings = (toSnap.live.recentLandings || []).filter((x) => {
      const prev = fromLandingMap.get(x.path);
      return !prev || prev.sha !== x.sha;
    });

    const fromParts = new Map((fromSnap.live.activeParts || []).map((p) => [p.id, p]));
    const toParts = new Map((toSnap.live.activeParts || []).map((p) => [p.id, p]));

    const removedParts = [];
    const addedParts = [];
    const changedParts = [];

    for (const [id, p] of fromParts.entries()) {
      if (!toParts.has(id)) {
        removedParts.push(p);
      } else {
        const next = toParts.get(id);
        if (next.status !== p.status || (next.holder || "") !== (p.holder || "")) {
          changedParts.push({ before: p, after: next });
        }
      }
    }
    for (const [id, p] of toParts.entries()) {
      if (!fromParts.has(id)) {
        addedParts.push(p);
      }
    }

    const fromHead = fTot.headModule;
    const toHead = tTot.headModule;
    const fromSpineMap = new Map([...(fromSnap.live.spine || []), ...(fromSnap.live.discoveredHeads || [])].map((n) => [n.path, n]));
    const toSpineAll = [...(toSnap.live.spine || []), ...(toSnap.live.discoveredHeads || [])];
    const changedSpine = toSpineAll.filter((n) => {
      const prev = fromSpineMap.get(n.path);
      return !prev || prev.sha !== n.sha;
    });

    const fromRes = (fromSnap.live.spine || []).find((n) => n.stage === "residual_buyer_rank");
    const toRes = (toSnap.live.spine || []).find((n) => n.stage === "residual_buyer_rank");
    const fromClauses = new Set((fromRes?.sourceClauses || []).map((c) => c.name));
    const toClauses = new Set((toRes?.sourceClauses || []).map((c) => c.name));
    const addedClauses = [...toClauses].filter((x) => !fromClauses.has(x));
    const removedClauses = [...fromClauses].filter((x) => !toClauses.has(x));

    const fromNotes = new Set((fromSnap.live.recentNotes || []).map((n) => n.id));
    const newNotes = (toSnap.live.recentNotes || []).filter((n) => !fromNotes.has(n.id));

    return {
      fromSnap,
      toSnap,
      elapsedMs,
      kpis,
      frontDeltas,
      headChanged: fromHead !== toHead,
      fromHead,
      toHead,
      newOrUpdatedLandings,
      removedParts,
      addedParts,
      changedParts,
      changedSpine,
      addedClauses,
      removedClauses,
      newNotes,
    };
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

  function renderTimeMachineBar() {
    const viewSel = document.getElementById("view-snapshot-select");
    const cmpSel = document.getElementById("compare-snapshot-select");
    const dotsEl = document.getElementById("timeline-dots");
    const hist = state.history || [];
    const latestId = getLatestId();
    const resolvedViewId = state.viewedId === "latest" ? latestId : state.viewedId;

    clear(viewSel);
    clear(cmpSel);
    clear(dotsEl);

    viewSel.append(el("option", { value: "latest", text: `Latest (${formatCompactTime(state.latestSnapshot?.generatedAt)} UTC)` }));
    cmpSel.append(el("option", { value: "", text: "Off (no diff)" }));

    const descHist = [...hist].reverse();
    for (const h of descHist) {
      const isLatestEntry = h.id === latestId;
      const lbl = `${formatCompactTime(h.at)} UTC · ${h.row314Files} files${isLatestEntry ? " (Latest)" : ""}`;
      if (!isLatestEntry) {
        viewSel.append(el("option", { value: h.id, text: lbl }));
      }
      cmpSel.append(el("option", { value: h.id, text: lbl }));
    }

    viewSel.value = state.viewedId === "latest" ? "latest" : resolvedViewId;
    cmpSel.value = state.compareId || "";

    const idxInHist = hist.findIndex((h) => h.id === resolvedViewId);
    document.getElementById("tm-prev-btn").disabled = idxInHist <= 0;
    document.getElementById("tm-next-btn").disabled = idxInHist < 0 || idxInHist >= hist.length - 1;
    document.getElementById("tm-latest-btn").disabled = state.viewedId === "latest" || resolvedViewId === latestId;
    document.getElementById("tm-vs-prev-btn").disabled = idxInHist <= 0;
    document.getElementById("tm-vs-earliest-btn").disabled = hist.length < 2;
    document.getElementById("tm-clear-diff-btn").classList.toggle("hidden", !state.compareId);

    const isArchived = state.viewedId !== "latest" && resolvedViewId !== latestId;
    const banner = document.getElementById("archived-banner");
    banner.classList.toggle("hidden", !isArchived);
    if (isArchived) {
      document.getElementById("archived-banner-time").textContent = formatUtcShort(state.viewedSnapshot?.generatedAt);
    }

    const visibleHist = hist.slice(-24);
    for (const h of visibleHist) {
      const isTarget = h.id === resolvedViewId;
      const isBaseline = state.compareId && h.id === state.compareId;
      const tagText = isTarget ? "VIEW" : isBaseline ? "BASE" : "";
      dotsEl.append(
        el("button", {
          type: "button",
          class: `timeline-dot ${isTarget ? "is-target" : ""} ${isBaseline ? "is-baseline" : ""}`,
          title: `${formatUtcShort(h.at)} · ${h.row314Files} Row 314 files · Click to view (Shift+click to compare)`,
          onClick: (ev) => {
            if (ev.shiftKey) {
              setCompareSnapshot(h.id);
            } else {
              setViewedSnapshot(h.id === latestId ? "latest" : h.id);
            }
          },
        },
          tagText ? el("strong", { text: tagText }) : null,
          el("span", { text: `${h.at.slice(11, 16)} (${h.row314Files})` })
        )
      );
    }
  }

  function renderDiffPanel() {
    const panel = document.getElementById("diff-panel");
    const pair = getEffectiveDiffPair();
    if (!pair) {
      panel.classList.add("hidden");
      return;
    }
    panel.classList.remove("hidden");

    const diff = computeSnapshotDiff(pair.from, pair.to);
    document.getElementById("diff-heading").textContent =
      `${formatCompactTime(pair.from.generatedAt)} UTC  →  ${formatCompactTime(pair.to.generatedAt)} UTC`;
    document.getElementById("diff-elapsed").textContent = `Span: ${formatDurationMs(diff.elapsedMs)}`;

    const kpisEl = document.getElementById("diff-kpis");
    clear(kpisEl);
    for (const k of diff.kpis) {
      const d = formatDelta(k.delta, { invertColor: k.invertColor });
      kpisEl.append(
        el("div", { class: "diff-kpi" },
          el("div", { class: "diff-kpi-top" },
            el("span", { class: "small muted", text: k.label }),
            el("span", { class: `delta-pill ${d.cls}`, text: d.text })
          ),
          el("div", { class: "mono small", style: "margin-top:4px;" },
            `${(k.from ?? "—").toLocaleString()} → ${(k.to ?? "—").toLocaleString()}`
          )
        )
      );
    }
    kpisEl.append(
      el("div", { class: "diff-kpi" },
        el("div", { class: "diff-kpi-top" },
          el("span", { class: "small muted", text: "Frontier Head" }),
          el("span", { class: `delta-pill ${diff.headChanged ? "delta-pos" : "delta-neutral"}`, text: diff.headChanged ? "CHANGED" : "Same" })
        ),
        el("div", { class: "mono small", style: "margin-top:4px;word-break:break-word;" },
          diff.headChanged
            ? `${(diff.fromHead || "").split(".").pop()} → ${(diff.toHead || "").split(".").pop()}`
            : (diff.toHead || "").split(".").pop()
        )
      )
    );

    const frontsEl = document.getElementById("diff-fronts");
    clear(frontsEl);
    for (const fd of diff.frontDeltas) {
      const hd = formatDelta(fd.heldDelta);
      const od = formatDelta(fd.openDelta, { invertColor: true });
      frontsEl.append(
        el("div", { class: "diff-front-chip" },
          el("div", { style: "font-weight:600;margin-bottom:3px;", text: fd.label }),
          el("div", { class: "mono small" },
            "Held: ", el("span", { text: `${fd.heldFrom}→${fd.heldTo} ` }),
            el("span", { class: `delta-pill ${hd.cls}`, text: hd.text }),
            " · Open: ", el("span", { text: `${fd.openFrom}→${fd.openTo} ` }),
            el("span", { class: `delta-pill ${od.cls}`, text: od.text })
          )
        )
      );
    }

    const tabs = document.querySelectorAll("#diff-tabs button");
    tabs.forEach((btn) => {
      const key = btn.dataset.dtab;
      btn.classList.toggle("active", key === state.diffTab);
      if (key === "landings") btn.textContent = `New Lean Landings (${diff.newOrUpdatedLandings.length})`;
      if (key === "parts") btn.textContent = `Parts Changes (${diff.removedParts.length + diff.addedParts.length + diff.changedParts.length})`;
      if (key === "spine") btn.textContent = `Spine & Notes (${diff.changedSpine.length + diff.newNotes.length})`;
    });

    const bodyEl = document.getElementById("diff-tab-body");
    clear(bodyEl);

    if (state.diffTab === "landings") {
      if (!diff.newOrUpdatedLandings.length) {
        bodyEl.append(el("p", { class: "muted small", text: "No new or updated Row 314 / H1 landings in the top-40 window between these two snapshots." }));
        return;
      }
      for (const f of diff.newOrUpdatedLandings) {
        bodyEl.append(
          el("div", { class: "list-item" },
            el("div", { class: "list-item-top" },
              el("span", { class: "tag tag-live", text: "NEW / UPDATED" }),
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
    } else if (state.diffTab === "parts") {
      if (!diff.removedParts.length && !diff.addedParts.length && !diff.changedParts.length) {
        bodyEl.append(el("p", { class: "muted small", text: "No active H1 / Row 314 part additions, completions, or holder transitions between these snapshots." }));
        return;
      }
      if (diff.removedParts.length) {
        bodyEl.append(el("div", { class: "diff-group-title", text: `Completed / Left Active Board (${diff.removedParts.length})` }));
        for (const p of diff.removedParts) {
          bodyEl.append(
            el("div", { class: "list-item" },
              el("div", { class: "list-item-top" },
                el("span", { class: "tag tag-live", text: "CLOSED / REMOVED" }),
                el("span", { class: "mono small muted", text: p.id })
              ),
              el("div", { class: "list-item-title" },
                el("a", { href: p.chatUrl, target: "_blank", rel: "noopener noreferrer", text: p.title })
              ),
              p.holder ? el("div", { class: "list-item-meta", text: `Was held by @${p.holder}` }) : null
            )
          );
        }
      }
      if (diff.changedParts.length) {
        bodyEl.append(el("div", { class: "diff-group-title", text: `Status or Holder Changed (${diff.changedParts.length})` }));
        for (const ch of diff.changedParts) {
          bodyEl.append(
            el("div", { class: "list-item" },
              el("div", { class: "list-item-top" },
                el("span", { class: "tag tag-warn", text: `${ch.before.status} → ${ch.after.status}` }),
                el("span", { class: "mono small muted", text: ch.after.id })
              ),
              el("div", { class: "list-item-title" },
                el("a", { href: ch.after.chatUrl, target: "_blank", rel: "noopener noreferrer", text: ch.after.title })
              ),
              el("div", { class: "list-item-meta" },
                `${ch.before.holder ? "@" + ch.before.holder : "open"} → ${ch.after.holder ? "@" + ch.after.holder : "open"}`
              )
            )
          );
        }
      }
      if (diff.addedParts.length) {
        bodyEl.append(el("div", { class: "diff-group-title", text: `Newly Added Parts (${diff.addedParts.length})` }));
        for (const p of diff.addedParts) {
          bodyEl.append(
            el("div", { class: "list-item" },
              el("div", { class: "list-item-top" },
                el("span", { class: "tag tag-info", text: `NEW · ${p.status}` }),
                el("span", { class: "mono small muted", text: p.id })
              ),
              el("div", { class: "list-item-title" },
                el("a", { href: p.chatUrl, target: "_blank", rel: "noopener noreferrer", text: p.title })
              )
            )
          );
        }
      }
    } else {
      if (!diff.changedSpine.length && !diff.addedClauses.length && !diff.removedClauses.length && !diff.newNotes.length) {
        bodyEl.append(el("p", { class: "muted small", text: "No spine module changes, Source clause changes, or new H1 notes between these snapshots." }));
        return;
      }
      if (diff.addedClauses.length || diff.removedClauses.length) {
        bodyEl.append(
          el("div", { class: "list-item" },
            el("div", { class: "list-item-title", text: "Row314ResidualBuyerRank.Source Clause Changes" }),
            el("div", { class: "list-item-meta mono" },
              `Added: ${diff.addedClauses.join(", ") || "none"} · Removed: ${diff.removedClauses.join(", ") || "none"}`
            )
          )
        );
      }
      for (const n of diff.changedSpine) {
        bodyEl.append(
          el("div", { class: "list-item" },
            el("div", { class: "list-item-top" },
              el("span", { class: "tag tag-violet", text: "SPINE UPDATED" }),
              el("span", { class: "mono small muted", text: formatUtcShort(n.updatedAt) })
            ),
            el("div", { class: "list-item-title mono" },
              el("a", { href: n.rawUrl, target: "_blank", rel: "noopener noreferrer", text: n.module })
            )
          )
        );
      }
      for (const n of diff.newNotes) {
        bodyEl.append(
          el("div", { class: "list-item" },
            el("div", { class: "list-item-top" },
              el("span", { class: "tag tag-info", text: `NOTE · ${n.id}` }),
              el("span", { class: "mono small muted", text: formatUtcShort(n.createdAt) })
            ),
            el("div", { class: "list-item-title" },
              el("a", { href: n.permalink, target: "_blank", rel: "noopener noreferrer", text: n.title })
            ),
            el("div", { class: "list-item-meta", text: `@${n.author || "?"}` })
          )
        );
      }
    }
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

    const headShort = (totals.headModule || "").split(".").pop();
    document.getElementById("head-module-badge").textContent = `Head: ${headShort}`;

    const pair = getEffectiveDiffPair();
    const diff = pair ? computeSnapshotDiff(pair.from, pair.to) : null;
    const dMap = diff ? new Map(diff.kpis.map((x) => [x.label, x])) : null;

    const kpisEl = document.getElementById("hero-kpis");
    clear(kpisEl);
    const kpis = [
      { val: totals.row314Files.toLocaleString(), lbl: `Row 314 / H1 Lean files (${totals.zeroSorryPct}% 0-sorry)`, dKey: "Row 314 / H1 Files" },
      { val: `${totals.landedLast24h.toLocaleString()}`, lbl: `Landed in last 24h (${totals.landedLast1h} in last 1h)`, dKey: null },
      { val: `${totals.h1ActivePartsHeld} / ${totals.h1ActivePartsOpen}`, lbl: "H1 parts: Held / Open", dKey: null },
      { val: `${totals.frontierClauses} + 2`, lbl: "Stacked Source + Guard/Pay filters", dKey: "Source Clauses" },
      { val: `≤ 0.0724%`, lbl: "Measured R1 + R2 H1 envelope", dKey: null },
      { val: `${totals.partsDone.toLocaleString()}`, lbl: "Total Collatz parts completed", dKey: "Parts Done (All)" },
    ];
    for (const k of kpis) {
      const dk = k.dKey && dMap ? dMap.get(k.dKey) : null;
      const dp = dk && dk.delta !== 0 ? formatDelta(dk.delta, { invertColor: dk.invertColor }) : null;
      kpisEl.append(
        el("div", { class: "kpi" },
          el("div", { class: "kpi-val" },
            el("span", { text: k.val }),
            dp ? el("span", { class: `delta-pill kpi-delta ${dp.cls}`, text: dp.text }) : null
          ),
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
          renderSpine(state.viewedSnapshot);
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
              renderSpine(state.viewedSnapshot);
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
    const refs = getRefs(snap);
    const fronts = refs.attackFronts || [];

    for (const f of fronts) {
      const c = counts[f.id] || { open: 0, held: 0 };
      const isSelected = state.activeFrontFilter === f.id;
      frontsEl.append(
        el("div", {
          class: `front-card ${isSelected ? "active" : ""}`,
          onClick: () => {
            state.activeFrontFilter = state.activeFrontFilter === f.id ? "all" : f.id;
            renderFrontsAndWalls(state.viewedSnapshot);
            renderActiveParts(state.viewedSnapshot);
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
    for (const w of refs.structuralWalls || []) {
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
    const ref = getRefs(snap);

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

    const ref = getRefs(snap);
    const hotspots = ref.r1Mod512Hotspots.hotspots || {};
    const closedSet = new Set(ref.r1Mod512Hotspots.closedResidues || [226]);
    const mode = state.residueMode;

    for (let idx = 0; idx < 256; idx++) {
      const h = idx * 2;
      const val3h2 = 3 * h + 2;
      const v2 = h === 170 ? 9 : v2Of(val3h2);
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
      for (const item of ref.r1Mod512Hotspots.v2Distribution) {
        legend.append(el("div", { class: "legend-item" }, el("span", { class: "mono small", text: `${item.label}: ${item.pct}% of R1` })));
      }
    }
  }

  function renderConcentration(snap) {
    const panel = document.getElementById("concentration-panel");
    clear(panel);
    const ref = getRefs(snap);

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
      const latestId = getLatestId();
      const tbl = el("div", { class: "scroll-list compact" });
      for (const pt of [...hist].reverse().slice(0, 60)) {
        tbl.append(
          el("div", { class: "list-item" },
            el("div", { class: "list-item-top" },
              el("span", { class: "mono small", text: formatUtcShort(pt.at) }),
              el("div", { class: "tm-btn-row" },
                el("span", { class: "tag tag-info", text: `${pt.row314Files} Row 314 files` }),
                el("button", {
                  type: "button",
                  class: "chip",
                  text: "View",
                  onClick: () => {
                    setViewedSnapshot(pt.id === latestId ? "latest" : pt.id);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  },
                }),
                pt.id !== latestId
                  ? el("button", {
                      type: "button",
                      class: "chip",
                      text: "Diff vs Latest",
                      onClick: async () => {
                        await setViewedAndCompare("latest", pt.id);
                        document.getElementById("diff-panel").scrollIntoView({ behavior: "smooth", block: "start" });
                      },
                    })
                  : null
              )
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
            renderActiveParts(state.viewedSnapshot);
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
            renderFrontsAndWalls(state.viewedSnapshot);
            renderActiveParts(state.viewedSnapshot);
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

  function renderAllForSnapshot() {
    const snap = state.viewedSnapshot;
    if (!snap) return;
    renderTimeMachineBar();
    renderDiffPanel();
    renderHeaderAndHero(snap);
    renderSpine(snap);
    renderFrontsAndWalls(snap);
    renderAnatomy(snap);
    renderVelocity(snap);
    renderActiveParts(snap);
    renderRecentLandings(snap);
    renderNotesAndCritic(snap);
  }

  async function setViewedSnapshot(id) {
    const targetId = normalizeId(id);
    try {
      const snap = await loadSnapshotById(targetId);
      state.viewedId = targetId === getLatestId() ? "latest" : targetId;
      state.viewedSnapshot = snap;
      state.diffOrderSwapped = false;
      syncUrlParams();
      renderAllForSnapshot();
    } catch (err) {
      console.error(err);
    }
  }

  async function setCompareSnapshot(id) {
    if (!id) {
      state.compareId = "";
      state.compareSnapshot = null;
      state.diffOrderSwapped = false;
      syncUrlParams();
      renderTimeMachineBar();
      renderDiffPanel();
      renderHeaderAndHero(state.viewedSnapshot);
      return;
    }
    try {
      const snap = await loadSnapshotById(id);
      state.compareId = id;
      state.compareSnapshot = snap;
      state.diffOrderSwapped = false;
      syncUrlParams();
      renderTimeMachineBar();
      renderDiffPanel();
      renderHeaderAndHero(state.viewedSnapshot);
    } catch (err) {
      console.error(err);
    }
  }

  async function setViewedAndCompare(viewId, compareId) {
    const [vSnap, cSnap] = await Promise.all([
      loadSnapshotById(viewId),
      compareId ? loadSnapshotById(compareId) : Promise.resolve(null),
    ]);
    state.viewedId = viewId === getLatestId() ? "latest" : normalizeId(viewId);
    state.viewedSnapshot = vSnap;
    state.compareId = compareId || "";
    state.compareSnapshot = cSnap;
    state.diffOrderSwapped = false;
    syncUrlParams();
    renderAllForSnapshot();
  }

  function wireControls() {
    document.getElementById("parts-search").addEventListener("input", (e) => {
      state.partsSearch = e.target.value;
      renderActiveParts(state.viewedSnapshot);
    });
    document.getElementById("landings-search").addEventListener("input", (e) => {
      state.landingsSearch = e.target.value;
      renderRecentLandings(state.viewedSnapshot);
    });

    document.querySelectorAll("#residue-mode-toggle button").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#residue-mode-toggle button").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.residueMode = btn.dataset.mode;
        renderResidueMap(state.viewedSnapshot);
      });
    });

    document.querySelectorAll("#conc-tab-toggle button").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#conc-tab-toggle button").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.concTab = btn.dataset.tab;
        renderConcentration(state.viewedSnapshot);
      });
    });

    document.querySelectorAll("#velocity-mode-toggle button").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#velocity-mode-toggle button").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.velocityMode = btn.dataset.vmode;
        renderVelocity(state.viewedSnapshot);
      });
    });

    document.getElementById("view-snapshot-select").addEventListener("change", (e) => {
      setViewedSnapshot(e.target.value);
    });
    document.getElementById("compare-snapshot-select").addEventListener("change", (e) => {
      setCompareSnapshot(e.target.value);
    });
    document.getElementById("tm-prev-btn").addEventListener("click", () => {
      const hist = state.history || [];
      const curId = state.viewedId === "latest" ? getLatestId() : state.viewedId;
      const idx = hist.findIndex((h) => h.id === curId);
      if (idx > 0) setViewedSnapshot(hist[idx - 1].id);
    });
    document.getElementById("tm-next-btn").addEventListener("click", () => {
      const hist = state.history || [];
      const curId = state.viewedId === "latest" ? getLatestId() : state.viewedId;
      const idx = hist.findIndex((h) => h.id === curId);
      if (idx >= 0 && idx < hist.length - 1) {
        const nextId = hist[idx + 1].id;
        setViewedSnapshot(nextId === getLatestId() ? "latest" : nextId);
      }
    });
    document.getElementById("tm-latest-btn").addEventListener("click", () => setViewedSnapshot("latest"));
    document.getElementById("archived-return-btn").addEventListener("click", () => setViewedSnapshot("latest"));

    document.getElementById("tm-vs-prev-btn").addEventListener("click", () => {
      const hist = state.history || [];
      const curId = state.viewedId === "latest" ? getLatestId() : state.viewedId;
      const idx = hist.findIndex((h) => h.id === curId);
      if (idx > 0) setCompareSnapshot(hist[idx - 1].id);
    });
    document.getElementById("tm-vs-earliest-btn").addEventListener("click", () => {
      if (state.history.length > 0) setCompareSnapshot(state.history[0].id);
    });
    document.getElementById("tm-clear-diff-btn").addEventListener("click", () => setCompareSnapshot(""));
    document.getElementById("diff-close-btn").addEventListener("click", () => setCompareSnapshot(""));
    document.getElementById("diff-swap-btn").addEventListener("click", () => {
      state.diffOrderSwapped = !state.diffOrderSwapped;
      renderDiffPanel();
      renderHeaderAndHero(state.viewedSnapshot);
    });

    document.querySelectorAll("#diff-tabs button").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.diffTab = btn.dataset.dtab;
        renderDiffPanel();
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
    const latestSnap = await snapRes.json();
    const hist = histRes && histRes.ok ? await histRes.json() : [];

    state.latestSnapshot = latestSnap;
    state.history = hist;
    snapshotCache.set(getLatestId(), latestSnap);

    const residual = (latestSnap.live.spine || []).find((n) => n.stage === "residual_buyer_rank");
    state.selectedModulePath = residual ? residual.path : (latestSnap.live.spine?.[0]?.path || null);

    const params = new URLSearchParams(location.search);
    const reqAt = params.get("at");
    const reqCompare = params.get("compare");

    wireControls();
    await setViewedAndCompare(reqAt || "latest", reqCompare || "");
  }

  boot().catch((err) => {
    console.error(err);
    document.getElementById("topbar-subtitle").textContent = "Failed to load snapshot.json";
  });
})();
