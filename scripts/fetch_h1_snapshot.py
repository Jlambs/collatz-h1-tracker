#!/usr/bin/env python3
"""Fetch live Collatz Row 314 Height 1 data from Principia's public API.

Produces compact, static JSON snapshots (`docs/data/snapshot.json` and
`docs/data/history.json`) using Python 3.12+ stdlib only (no pip installs).
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SITE = "https://principia-math.com"
PROJECT_ID = "21101d29c1c16bddbe4be7f9951c8db5"
PROJECT_URL = f"{SITE}/projects/{PROJECT_ID}"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; CollatzH1Tracker/1.0; +https://jlambs.github.io/collatz-h1-tracker/)",
    "Accept": "application/json, text/plain;q=0.9, */*;q=0.8",
}

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "docs" / "data"
SNAPSHOT_PATH = DATA_DIR / "snapshot.json"
HISTORY_PATH = DATA_DIR / "history.json"
SNAPSHOTS_DIR = DATA_DIR / "snapshots"
MAX_ARCHIVED_SNAPSHOTS = 240

ROW314_FILE_RE = re.compile(
    r"Row314|Shield|Batch|Ray40|Ray12|Floor127|Cell28|DirectOriginal|DriftZero|"
    r"OwnOne|CompFive|PairPump|Prepaid|OriginalWallet|Kept|CrossedRisk|"
    r"TernaryReverse|Row224|DirectRay|DirectInterior|PureGrade|PureStrong|"
    r"LaneSeven|SideMeet|OneFamily|Zero81|NineSingle|EvenWord|SignedCycle",
    re.IGNORECASE,
)

CORE_SPINE_FILES = [
    {
        "path": "Collatz/Community/Ledger/Row314BatchJointFrontier.lean",
        "stage": "batch_joint_frontier",
        "label": "Row314BatchJointFrontier",
        "role": "Reduces Collatz to Row 314 H1 & Comp-5 on the CrossedFloor Batch rank, after Quarter & NestedPhysical cuts.",
    },
    {
        "path": "Collatz/Ledger/Row314ResidualBuyerRank.lean",
        "stage": "residual_buyer_rank",
        "label": "Row314ResidualBuyerRank",
        "role": "Fuses external budgets and restricts Live buyers to H1 (82 mod 576) with 15 Source clauses and ¬Purchased.",
    },
    {
        "path": "Collatz/Ledger/Row314Ray40ThreeGates.lean",
        "stage": "ray40_three_gates",
        "label": "Row314Ray40ThreeGates",
        "role": "Adds the 3-gate Ray 40 chain (`¬Funded t`) over `Row314ResidualBuyerRank.Source`.",
    },
    {
        "path": "Collatz/Ledger/Row314Ray40SmallOdd.lean",
        "stage": "ray40_small_odd",
        "label": "Row314Ray40SmallOdd",
        "role": "Proves a single physically smaller odd helper (`17833634335 + 13947137604t`, 1515x smaller) matches Ray 40 arms and tests original-wallet support.",
    },
    {
        "path": "Collatz/Ledger/Row314OriginalWallet.lean",
        "stage": "original_wallet",
        "label": "Row314OriginalWallet",
        "role": "Proves that any inductive failure at the latest rank retains the original CrossedFloor Batch wallet `old b`.",
    },
    {
        "path": "Collatz/Community/Ledger/Row314ShieldFloor.lean",
        "stage": "shield_floor_branch",
        "label": "Row314ShieldFloor",
        "role": "Parallel successor rank (`weight' E L`) enforcing Floor 127 promotions and tracking Shield vs Kept' callbacks.",
    },
    {
        "path": "Collatz/Community/Ledger/Row314Closed.lean",
        "stage": "mirror_level_rank",
        "label": "Row314Closed",
        "role": "Mirror level-rank branch: closes Row 314 outside `4^11 | 3b-278`, leaving Row 224 heights 3, 4, 5, 7 (blocked on joint rank by 1234 ↔ 3700).",
    },
]

FRONT_RULES: list[tuple[str, list[str]]] = [
    (
        "wallet_connectivity",
        [
            "directoriginal", "originalwallet", "ray40", "ray 40", "ray-40",
            "bridge", "path old", "door", "wallet", "smallodd", "ray12",
            "ray 12", "ray16", "ray30", "direct ray", "direct rays",
        ],
    ),
    (
        "rank_tariff",
        [
            "shieldfloor", "middlefootprints", "budgetrankfusion", "rebook",
            "crossedrisk", "prepaid", "tariff", "reconcile every height",
            "reconcile", "common rank", "single-rank", "single rank",
            "thin", "fee", "price", "promotion", "weight'", "callback",
            "directcrossed", "crossed h2", "crossed",
        ],
    ),
    (
        "mirror_rank",
        [
            "row314closed", "row 224", "row224", "heights 7, 5, 4",
            "4^11", "1234", "3700", "insertedlevels", "twoanchor",
            "level rank", "one rank for both", "two-anchor", "two anchor",
        ],
    ),
    (
        "parametric_mechanisms",
        [
            "pairpump", "pump", "driftzero", "drift-zero", "ternaryreverse",
            "anchor", "rational return", "clock", "tower", "2-adic",
            "signed cycle", "signed-cycle", "gate book", "affine gate",
            "127-image", "fivefootgates", "foot gates", "sibling",
            "pure-grade", "pure grade", "odd-period", "reversal",
        ],
    ),
    (
        "r2_comp5_pruning",
        [
            "compfive", "comp-5", "comp-five", "companion-five", "companion five",
            "floor127", "cell28", "cell-28", "cell-27", "cell 27", "kept",
            "batch terminal", "discounted", "sparse", "owner", "visitor",
            "foot", "interior", "row166", "3247", "whole-family",
            "row 7", "d7", "five-floor", "three-floor", "comp-6",
        ],
    ),
]


def fetch_bytes(url: str, *, timeout: int = 30, retries: int = 3) -> bytes:
    last_err: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last_err = exc
            if attempt < retries:
                time.sleep(1.5 * attempt)
    raise RuntimeError(f"Failed to fetch {url}: {last_err}")


def fetch_json(path: str, *, timeout: int = 35) -> Any:
    raw = fetch_bytes(SITE + path, timeout=timeout)
    return json.loads(raw.decode("utf-8"))


def fetch_text(path: str, *, timeout: int = 25) -> str:
    raw = fetch_bytes(SITE + path, timeout=timeout)
    return raw.decode("utf-8", errors="replace")


def ms_to_iso(ms: int | float | None) -> str | None:
    if not ms:
        return None
    return datetime.fromtimestamp(ms / 1000.0, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def classify_part(title: str) -> str:
    low = (title or "").lower()
    for front_id, keywords in FRONT_RULES:
        if any(kw in low for kw in keywords):
            return front_id
    return "other"


def is_h1_or_row314_part(part: dict[str, Any]) -> bool:
    route = (part.get("route") or "").lower()
    title = (part.get("title") or "").lower()
    if route in ("cycle", "last-exit", "descent", "dyadic", "divergence-basins"):
        return False
    return bool(
        re.search(
            r"314|224|h1|h2|height|shield|ray|batch|wallet|rank|floor|kept|comp|cell|"
            r"drift|sparse|owner|visitor|foot|interior|ternary|pump|anchor|clock|gate|"
            r"pure-grade|odd-period|callback|family|3247|166|4127|127|214|105",
            title,
        )
    )


def parse_source_clauses(lean_src: str) -> list[dict[str, str]]:
    """Extract fields from `structure Source (h : ℕ) : Prop where`."""
    m = re.search(
        r"structure\s+Source\b.*?:\s*Prop\s+where\s*\n(.*?)(?:\n\s*\n|\ndef\s|\ntheorem\s)",
        lean_src,
        re.DOTALL,
    )
    if not m:
        return []
    block = m.group(1)
    clauses: list[dict[str, str]] = []
    current_name: str | None = None
    current_type_lines: list[str] = []
    for raw_line in block.splitlines():
        line = raw_line.rstrip()
        if not line.strip():
            continue
        field_m = re.match(r"^\s{2}([a-zA-Z0-9_']+)\s*:\s*(.*)$", line)
        if field_m:
            if current_name is not None:
                clauses.append(
                    {
                        "name": current_name,
                        "type": " ".join(current_type_lines).strip(),
                    }
                )
            current_name = field_m.group(1)
            current_type_lines = [field_m.group(2).strip()]
        elif current_name is not None and raw_line.startswith("    "):
            current_type_lines.append(line.strip())
    if current_name is not None:
        clauses.append(
            {
                "name": current_name,
                "type": " ".join(current_type_lines).strip(),
            }
        )
    return clauses


def inspect_lean_file(path: str, file_meta: dict[str, Any] | None) -> dict[str, Any]:
    src = fetch_text("/api/collatz/file?" + urllib.parse.urlencode({"path": path, "raw": "1"}))
    imports = re.findall(r"^import\s+([^\s]+)", src, re.MULTILINE)
    decls = re.findall(r"^(?:theorem|def|structure|abbrev)\s+([a-zA-Z0-9_'.]+)", src, re.MULTILINE)
    has_open_steps = bool(re.search(r"^theorem\s+open_steps_iff\b", src, re.MULTILINE))
    has_collatz_iff = bool(re.search(r"^theorem\s+collatz_iff", src, re.MULTILINE))
    has_remaining_iff = bool(re.search(r"^theorem\s+remaining_iff\b", src, re.MULTILINE))
    axioms = re.findall(r"^#print axioms\s+([^\s]+)", src, re.MULTILINE)

    open_steps_sig = None
    sig_m = re.search(
        r"^(theorem\s+(?:open_steps_iff|collatz_iff[^\s]*)\b.*?:=)",
        src,
        re.MULTILINE | re.DOTALL,
    )
    if sig_m:
        open_steps_sig = " ".join(sig_m.group(1).replace(":=", "").split())[:320]

    info: dict[str, Any] = {
        "path": path,
        "module": path.removesuffix(".lean").replace("/", "."),
        "rawUrl": f"{SITE}/api/collatz/file?{urllib.parse.urlencode({'path': path, 'raw': '1'})}",
        "sha": (file_meta or {}).get("sha"),
        "size": (file_meta or {}).get("size") or len(src.encode("utf-8")),
        "sorries": (file_meta or {}).get("sorries", 0),
        "updatedAt": ms_to_iso((file_meta or {}).get("updated_at")),
        "updatedAtMs": (file_meta or {}).get("updated_at"),
        "imports": imports,
        "declarations": decls[:25],
        "hasOpenStepsIff": has_open_steps,
        "hasCollatzIff": has_collatz_iff,
        "hasRemainingIff": has_remaining_iff,
        "openStepsSignature": open_steps_sig,
        "printedAxioms": axioms,
        "lineCount": len(src.splitlines()),
    }
    if path.endswith("Row314ResidualBuyerRank.lean"):
        info["sourceClauses"] = parse_source_clauses(src)
    return info


def build_reference_measurements() -> dict[str, Any]:
    """Curated, cited mathematical constants & structural walls from Principia notes."""
    return {
        "targetProgression": {
            "formula": "B = 82 + 288h (even h ≥ 0) ⟺ B = 82 + 576q",
            "mod576": "82 mod 576",
            "heightLabel": "Row 314, Own Height 1",
            "note": "Guard is automatic on even h; the open callback splits into R1 (Shield callers) and R2 (Discounted callers from Companion-5).",
        },
        "envelopeSummary": {
            "oldConservativeShieldPct": 0.083756,
            "r1ShieldEnvelopePct": 0.0597,
            "r1EdgeUnionPct": 0.07546,
            "r1AfterExtraPct": 0.05873,
            "r1DirectRaysPct": 0.00086,
            "r1TransitionClosurePct": 0.00011,
            "r2DiscountedMaxPct": 0.01268,
            "combinedMaxPct": 0.07238,
            "thinBookRebookingPct": 0.0222,
            "thinBookNote": "n-c8b6e22d9d / n-3449688fab: swapping 9 H1 path lists reduces R1 envelope by 62% (0.0589% → 0.0222%), demonstrating that envelope % tracks the booking choice, not proved Collatz closure.",
            "sources": [
                {"id": "n-6c3d1cf737", "title": "Height-one remainder at ThreeBatchSeedRank.W (R1 = 0.0597%)", "url": f"{PROJECT_URL}/notes?channel=findings&note=n-6c3d1cf737#n-6c3d1cf737"},
                {"id": "n-a6c370663c", "title": "R2 measured: Discounted H1 callers ≤ 0.0127% of H1 parents", "url": f"{PROJECT_URL}/notes?channel=findings&note=n-a6c370663c#n-a6c370663c"},
                {"id": "n-c8b6e22d9d", "title": "Thin replacement paths for 9 H1 callers (−62% R1 envelope)", "url": f"{PROJECT_URL}/notes?channel=findings&note=n-c8b6e22d9d#n-c8b6e22d9d"},
            ],
        },
        "priceLadder": [
            {"tier": "R2 Discounted H1 (caller)", "feeFormula": "1", "log2Scale": 0.0, "status": "OPEN (R2)", "canBuy": "Only smaller Discounted H1, Merged, or Contracted (< c). Starved wallet!"},
            {"tier": "Comp-5 Floor", "feeFormula": "K", "log2Scale": 328.85, "status": "Helper / Partial", "canBuy": "Helper tier for R1 Shield callers (< 2^30·B)."},
            {"tier": "R1 Shield H1 (caller)", "feeFormula": "K · 2^30", "log2Scale": 358.85, "status": "OPEN (R1)", "canBuy": "Floor Comp-5 < 2^30·B, Shield H1 < B, Discounted H1 < 2^358.8·B."},
            {"tier": "Comp-5 Middle (Keep)", "feeFormula": "K · 2^65", "log2Scale": 393.85, "status": "H2 Residual", "canBuy": "Feeds R2 terminals (98.2% of E2 mass comes from Middle via Foot)."},
            {"tier": "Comp-5 Other Keep / Comp-6 CheapSix", "feeFormula": "K · 2^94", "log2Scale": 422.85, "status": "Kept / Source", "canBuy": "CheapSix generates Edge images feeding R1 Shield."},
            {"tier": "H1 Outside Shield (graded)", "feeFormula": "K · 2^(96 + 32·min(15,g))", "log2Scale": 456.85, "status": "PAID", "canBuy": "Paid at ThreeBatchSeedRank.W without needing Comp-5 subsidy."},
            {"tier": "Non-Keep Comp-5 / Non-CheapSix Comp-6", "feeFormula": "K · 2^600", "log2Scale": 928.85, "status": "PAID", "canBuy": "Ceiling tier; all non-Keep Comp-5 and non-CheapSix Comp-6 closed."},
        ],
        "r1Mod512Hotspots": {
            "note": "n-6c3d1cf737 (§4): Concentration of R1 Shield envelope across even h mod 512",
            "closedResidues": [226],
            "hotspots": {
                "388": {"pct": 31.6, "label": "h ≡ 388 mod 512 (31.6% of R1)"},
                "34": {"pct": 14.4, "label": "h ≡ 34 mod 512 (14.4% of R1)"},
                "290": {"pct": 6.0, "label": "h ≡ 290 mod 512 (6.0% of R1)"},
                "178": {"pct": 4.7, "label": "h ≡ 178 mod 512 (4.7% of R1)"},
            },
            "v2Distribution": [
                {"label": "v₂(3h+2) = 1", "pct": 54.0},
                {"label": "v₂(3h+2) = 3", "pct": 28.0},
                {"label": "v₂(3h+2) = 2", "pct": 10.0},
                {"label": "v₂(3h+2) ∈ [4,8]", "pct": 7.4},
                {"label": "v₂(3h+2) ≥ 9", "pct": 0.6},
            ],
        },
        "r1TopSourceLists": [
            {"name": "replace729_92", "pct": 37.6, "detail": "h/2 ≡ 92 mod 729 · caller ⟨472978, 419904⟩ · 11/12 comp-6 tickets"},
            {"name": "replace729_335", "pct": 8.8, "detail": "h/2 ≡ 335 mod 729"},
            {"name": "replace243_119", "pct": 3.7, "detail": "h/2 ≡ 119 mod 243"},
            {"name": "replace729_547", "pct": 3.4, "detail": "h/2 ≡ 547 mod 729"},
            {"name": "tickets81_24", "pct": 2.8, "detail": "h/2 ≡ 24 mod 81"},
            {"name": "replace2187_2059", "pct": 2.5, "detail": "h/2 ≡ 2059 mod 2187"},
            {"name": "replace243_129", "pct": 2.2, "detail": "h/2 ≡ 129 mod 243"},
            {"name": "replace729_65", "pct": 2.0, "detail": "h/2 ≡ 65 mod 729"},
            {"name": "replace729_227", "pct": 1.6, "detail": "h/2 ≡ 227 mod 729"},
            {"name": "replace729_515", "pct": 1.5, "detail": "h/2 ≡ 515 mod 729"},
            {"name": "Remaining 578 lists", "pct": 33.9, "detail": "Top 10 = 66.7%, Top 25 = 77.8%, Top 100 = 91.1% (588 active of 705)"},
        ],
        "r2AffineHelpers": [
            {"name": "(16B + 2) / 9 = 146 + 512h", "pct": 46.3, "cells": 15, "detail": "Top 5 nodes (87, 97, 1951, 1988, 2007) = 37.6% of E2"},
            {"name": "8B + 2 = parent(8h + 2)", "pct": 23.0, "cells": 273, "detail": "Primitive top-level hop across 351 cells"},
            {"name": "(128B + 34) / 9", "pct": 4.2, "cells": 27, "detail": "Comp-5 → Discounted H1 terminal family"},
            {"name": "(2B − 2) / 9", "pct": 3.3, "cells": 3, "detail": "Smaller terminal family"},
            {"name": "(256B − 490) / 243", "pct": 2.4, "cells": 3, "detail": "Higher ternary denominator family"},
            {"name": "(256B + 50) / 81", "pct": 2.2, "cells": 4, "detail": "81-denominator affine image"},
            {"name": "(512B − 206) / 81", "pct": 1.9, "cells": 11, "detail": "81-denominator affine image"},
            {"name": "(32B − 14) / 81", "pct": 1.7, "cells": 1, "detail": "Single selector cell"},
            {"name": "64B + 18", "pct": 1.3, "cells": 115, "detail": "Linear shift family"},
            {"name": "Other affine relations", "pct": 13.7, "cells": 0, "detail": "Long tail across remaining 317 weighted cells"},
        ],
        "ray40Census24Bit": {
            "note": "n-0200e1e7f1 (kelvinleung): 24-bit original-wallet census over 16,777,216 classes on DirectImages.ray40",
            "totalClasses": 16777216,
            "zeroDonor": 2985418,
            "oneDonorAdditional": 5453821 - 2985418,
            "twoDonorAdditional": 6325238 - 5453821,
            "remainingOpen": 16777216 - 6325238,
            "depth18": {"total": 262144, "zeroDonor": 37823, "leOneDonor": 69251, "leTwoDonors": 78821},
            "url": f"{PROJECT_URL}/notes?channel=findings&note=n-0200e1e7f1#n-0200e1e7f1",
        },
        "structuralWalls": [
            {
                "id": "equivalence_wall",
                "title": "Equivalence Wall (Full Collatz Difficulty)",
                "citation": "DirectOriginalObstruction.open_steps_iff · n-462f77ed85",
                "summary": "The remaining Row 314 H1 callback (`∀ h, Active h → Path old (old b) b (9b-1)`) is logically equivalent to `NoNontrivialCycle ∧ NoDivergentOrbit`. Shrinking density leaves the full conjecture inside the uncovered thin set.",
            },
            {
                "id": "no_finite_cover",
                "title": "No Finite Merged Cover (`Θ(1/√n)` Tail)",
                "citation": "LagRuleAndFiniteCoverObstruction · n-9aa25f8099",
                "summary": "Proved in Lean: no finite list of class-wide `Merged` cylinders can ever cover Row 314 H1. Unmerged mass decays slowly like `Θ(1/√n)`, and 24–36% of H1 parents reach `{1,2}` out of phase.",
            },
            {
                "id": "fractal_anchors",
                "title": "Cantor Dust & Expanding Negative-Rational Anchors",
                "citation": "Row314AllProgressions · Row314TernaryReverseBook · general chat",
                "summary": "Every arithmetic progression has a covered sub-progression (empty 2-adic interior), leaving a nowhere-dense fractal around expanding periodic anchors (`-10/3`, `-94/9`, `-2/3`, ~`2^(0.95n)` at period `n`).",
            },
            {
                "id": "mirror_cycle",
                "title": "Mirror-Rank 2-Cycle (`1234 ↔ 3700`)",
                "citation": "Row314Closed vs ThreeRow224Closed · n-e4520b2e99",
                "summary": "In the mirror chain (`Row314Closed`), Row 314 (`1234`) pays Row 224 h3 (`3700`) via `Row314MoreOwnRowBooks`, while `3700` pays `1234` back in `ThreeRow224Closed.three`. No single naive rank makes both books strict.",
            },
        ],
        "attackFronts": [
            {
                "id": "wallet_connectivity",
                "title": "1. Pointwise Original-Wallet Connectivity",
                "target": "DirectOriginalObstruction.Bridge h",
                "summary": "Prove `Path old (old b) b (9b−1)` for every active H1 buyer (Ray 40 & direct Shield rays) using only strictly cheaper `1 mod 9` helpers under the original CrossedFloor tariff.",
                "proved": "Ray40PaidDoors, Ray40BinaryMeet (family20), Ray40SmallOdd (1515× smaller odd helper), 24-bit census (37.7% closed with ≤2 donors).",
                "blocking": "62.3% of Ray 40 mod 2^24 still open under finite donor menus; needs a uniform / structural connectivity argument.",
            },
            {
                "id": "rank_tariff",
                "title": "2. Successor Ranks & Tariff Refinements",
                "target": "Row314ShieldFloor / BudgetRankFusion",
                "summary": "Reprice or re-book remaining callers so previously unaffordable helpers descend without breaking any earlier purchase or base interval.",
                "proved": "Row314ResidualBuyerRank, Row314ShieldFloor, CrossedRiskClasses (195,057/262,144 complement closed), thin-list prototype (−62% R1 envelope).",
                "blocking": "Any rank shift must replay all earlier purchases (`MiddleRaise`, `TwoFamilyIndependent`, `SideRows`) or pass `BudgetRankFusion` compatibility.",
            },
            {
                "id": "mirror_rank",
                "title": "3. Mirror-Chain Reconciliation (Row 314 ↔ Row 224)",
                "target": "Row314Closed.collatz_iff_rest",
                "summary": "Either resolve the `1234 ↔ 3700` 2-cycle to merge the Batch and `Row314Closed` chains, or close Row 224 heights 3, 4, 5, 7 + `4^11 | 3b−278` directly.",
                "proved": "Row314Closed pays all of Row 314 outside `4^11 | 3b−278` using Row 224 gates alone; Row 314 shells 0–11 computed.",
                "blocking": "Exact 2-cycle `1234 ↔ 3700` prevents joint well-founded ordering; Row 224 height 3 at 3700 blocks finite affine covers.",
            },
            {
                "id": "parametric_mechanisms",
                "title": "4. Parametric, Shell-Wide & Anchor Mechanisms",
                "target": "Unbounded families beyond finite cells",
                "summary": "Replace finite cell-by-cell certificates with parametric pump lemmas, ternary reverse books, drift-zero shell recurrences, and anchor-ball eliminations.",
                "proved": "PairPump, Row314TernaryReverseBook, Row314AllProgressions, Row314Floor127FiveFootGates (all-depth Window progressions), DriftZeroCutAll.",
                "blocking": "Finite prefixes hit the `Θ(1/√n)` wall; `-10/3` ladders leak `0.095` bits/rung and expire near depth 555 at fixed `2^30` fee ratio.",
            },
            {
                "id": "r2_comp5_pruning",
                "title": "5. R2 Discounted & Companion-5 Pruning",
                "target": "Comp-5 Keep / Cell 28 / Floor 127",
                "summary": "Eliminate the Companion-5 `Keep` callers (especially `16B+2/9` and `8B+2` terminals) and `Cell 28`/`Floor 127` tickets that generate `Discounted` R2 obligations.",
                "proved": "7,300+ Cell 28 straight classes (`Cell28TicketList*`), 191 three-Floor chains, ExceptionalMiddle105, CrossedH2ClassesCerts.",
                "blocking": "R2 callers have `fee' = 1` (can only buy smaller Discounted H1 or `Merged`); pruning `CompFiveGraph` nodes shrinks R2 but doesn't close H1 alone.",
            },
        ],
    }


def snapshot_id_from_iso(iso: str) -> str:
    """Convert ISO-8601 timestamp into a filesystem- and URL-safe snapshot ID."""
    return iso.replace(":", "-")


def archive_snapshot(snapshot: dict[str, Any]) -> tuple[str, str]:
    """Write a compact historical snapshot (without static referenceMeasurements)."""
    SNAPSHOTS_DIR.mkdir(parents=True, exist_ok=True)
    snap_id = snapshot_id_from_iso(snapshot["generatedAt"])
    rel_path = f"snapshots/{snap_id}.json"
    out_path = DATA_DIR / rel_path
    compact = {
        "id": snap_id,
        "generatedAt": snapshot["generatedAt"],
        "generatedAtMs": snapshot["generatedAtMs"],
        "project": snapshot.get("project"),
        "live": snapshot["live"],
    }
    out_path.write_text(json.dumps(compact, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return snap_id, rel_path


def point_from_snapshot(snapshot: dict[str, Any], snap_id: str, snap_rel: str) -> dict[str, Any]:
    live = snapshot.get("live") or {}
    totals = live.get("totals") or {}
    return {
        "id": snap_id,
        "snapshotFile": snap_rel,
        "at": snapshot["generatedAt"],
        "atMs": snapshot.get("generatedAtMs") or 0,
        "row314Files": totals.get("row314Files"),
        "ledgerCoreRow314Files": totals.get("ledgerCoreRow314Files"),
        "totalLeanFiles": totals.get("totalLeanFiles"),
        "ledgerProved": totals.get("ledgerProved"),
        "partsOpen": totals.get("partsOpen"),
        "partsHeld": totals.get("partsHeld"),
        "partsDone": totals.get("partsDone"),
        "h1PartsOpen": totals.get("h1ActivePartsOpen"),
        "h1PartsHeld": totals.get("h1ActivePartsHeld"),
        "frontierClauses": totals.get("frontierClauses"),
        "headModule": totals.get("headModule"),
        "frontCounts": live.get("frontCounts") or {},
    }


def load_history() -> list[dict[str, Any]]:
    if not HISTORY_PATH.exists():
        return []
    try:
        data = json.loads(HISTORY_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except Exception:
        return []


def prune_history_and_archives(history: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Keep newest 160 entries verbatim and thin older ones if > MAX_ARCHIVED_SNAPSHOTS."""
    by_id: dict[str, dict[str, Any]] = {}
    for entry in history:
        eid = entry.get("id") or (snapshot_id_from_iso(entry["at"]) if entry.get("at") else None)
        if not eid:
            continue
        entry["id"] = eid
        if not entry.get("snapshotFile") and (SNAPSHOTS_DIR / f"{eid}.json").exists():
            entry["snapshotFile"] = f"snapshots/{eid}.json"
        by_id[eid] = entry

    ordered = sorted(by_id.values(), key=lambda x: x.get("atMs") or 0)
    if len(ordered) > MAX_ARCHIVED_SNAPSHOTS:
        keep_recent = 160
        older = ordered[:-keep_recent]
        newer = ordered[-keep_recent:]
        budget = MAX_ARCHIVED_SNAPSHOTS - keep_recent
        step = max(1, len(older) // max(1, budget))
        thinned = [older[i] for i in range(0, len(older), step)][:budget]
        ordered = thinned + newer

    if SNAPSHOTS_DIR.exists():
        keep_files = {Path(e["snapshotFile"]).name for e in ordered if e.get("snapshotFile")}
        for p in SNAPSHOTS_DIR.glob("*.json"):
            if p.name not in keep_files:
                p.unlink(missing_ok=True)
    return ordered


def backfill_from_git() -> None:
    """Backfill compact snapshot archives and history entries from local git history."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    SNAPSHOTS_DIR.mkdir(parents=True, exist_ok=True)
    log_out = subprocess.check_output(
        ["git", "-C", str(ROOT), "log", "--reverse", "--format=%H", "--", "docs/data/snapshot.json"],
        text=True,
    )
    commits = [line.strip() for line in log_out.splitlines() if line.strip()]
    history = load_history()
    count = 0
    for sha in commits:
        raw = subprocess.check_output(
            ["git", "-C", str(ROOT), "show", f"{sha}:docs/data/snapshot.json"],
            text=True,
            encoding="utf-8",
        )
        snap = json.loads(raw)
        snap_id, snap_rel = archive_snapshot(snap)
        history.append(point_from_snapshot(snap, snap_id, snap_rel))
        count += 1
    ordered = prune_history_and_archives(history)
    HISTORY_PATH.write_text(json.dumps(ordered, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Backfilled {count} git commits -> {len(ordered)} history entries in {HISTORY_PATH}")


def fetch_live_snapshot() -> None:
    now = datetime.now(timezone.utc)
    now_iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    now_ms = int(now.timestamp() * 1000)

    print("Fetching /api/collatz/status ...")
    status_data = fetch_json("/api/collatz/status")

    print("Fetching /api/collatz/parts ...")
    parts_data = fetch_json(
        "/api/collatz/parts?status=open,held&fields=id,status,holder,held_via,title,chat,work_type,kind,route,position"
    )

    print("Fetching /api/collatz/files ...")
    files_data = fetch_json("/api/collatz/files", timeout=45)
    all_files: list[dict[str, Any]] = files_data.get("files") or []
    files_by_path = {f["path"]: f for f in all_files if f.get("path")}

    print("Fetching /api/collatz/research-tracker (summary extraction) ...")
    rt_data = fetch_json("/api/collatz/research-tracker", timeout=60)

    print("Fetching recent notes ...")
    critic_notes = fetch_json("/api/collatz/notes?author=progress-critic-agent&limit=5").get("notes") or []
    h1_notes_a = fetch_json("/api/collatz/notes?q=height-one&limit=20").get("notes") or []
    h1_notes_b = fetch_json("/api/collatz/notes?q=Row314&limit=20").get("notes") or []

    # Deduplicate notes
    notes_by_id: dict[str, dict[str, Any]] = {}
    for n in h1_notes_a + h1_notes_b:
        nid = n.get("id")
        if nid and nid not in notes_by_id:
            notes_by_id[nid] = {
                "id": nid,
                "title": n.get("title"),
                "author": n.get("author"),
                "via": n.get("via"),
                "channel": n.get("channel"),
                "createdAt": ms_to_iso(n.get("created_at")),
                "createdAtMs": n.get("created_at") or 0,
                "snippet": (n.get("snippet") or "")[:360],
                "permalink": n.get("permalink"),
            }
    recent_notes = sorted(notes_by_id.values(), key=lambda x: x["createdAtMs"], reverse=True)[:18]

    latest_critic = None
    if critic_notes:
        c0 = critic_notes[0]
        latest_critic = {
            "id": c0.get("id"),
            "title": c0.get("title"),
            "createdAt": ms_to_iso(c0.get("created_at")),
            "via": c0.get("via"),
            "snippet": (c0.get("snippet") or "")[:600],
            "permalink": c0.get("permalink"),
        }

    # Build lookup of verified receipts from research-tracker without retaining the 4.3 MB payload
    verified_lookup: dict[str, dict[str, Any]] = {}
    lean_rt = rt_data.get("lean") or {}
    for entry in (lean_rt.get("latest") or []):
        p = entry.get("path")
        if p and p not in verified_lookup:
            actor = entry.get("actor") or {}
            landing = entry.get("landing") or {}
            verified_lookup[p] = {
                "at": entry.get("at"),
                "by": actor.get("by"),
                "model": actor.get("model"),
                "client": actor.get("client"),
                "checkUrl": landing.get("url"),
                "title": entry.get("title"),
            }
    for entry in reversed(lean_rt.get("scoped") or []):
        ev = entry.get("evidence") or {}
        url = ev.get("url") or ""
        m = re.search(r"path=([^&]+)", url)
        if m:
            p = urllib.parse.unquote(m.group(1))
            if p not in verified_lookup:
                actor = entry.get("actor") or {}
                landing = entry.get("landing") or {}
                verified_lookup[p] = {
                    "at": entry.get("at"),
                    "by": actor.get("by"),
                    "model": actor.get("model"),
                    "client": actor.get("client"),
                    "checkUrl": landing.get("url"),
                    "title": entry.get("title"),
                }

    scoped_all = lean_rt.get("scoped") or []
    rank_crits = [x for x in scoped_all if x.get("rankCriterion")]
    last_crit = rank_crits[-1] if rank_crits else None
    old_tracker = {
        "rows": [
            {"row": 224, "remainingBands": 0, "status": "Covered from height 19 (at old common rank)"},
            {"row": 303, "remainingBands": 0, "status": "Covered from height 21 (at old common rank)"},
            {"row": 314, "remainingBands": 1, "status": "Height 1 open (all refinements hidden inside '1 band')"},
        ],
        "rankCriteriaCount": len(rank_crits),
        "lastRankCriterion": {
            "at": last_crit.get("at"),
            "rank": last_crit.get("rank"),
            "theorem": last_crit.get("theorem"),
            "notice": last_crit.get("rankNotice"),
            "detail": last_crit.get("detail"),
        }
        if last_crit
        else None,
        "trackerRevision": rt_data.get("revision"),
        "trackerUrl": f"{PROJECT_URL}/tracker",
    }

    # Inspect canonical spine Lean files + auto-discover newer Row314/DirectOriginal frontier heads
    print("Inspecting canonical Lean frontier spine ...")
    spine_nodes: list[dict[str, Any]] = []
    seen_paths: set[str] = set()
    for item in CORE_SPINE_FILES:
        p = item["path"]
        seen_paths.add(p)
        meta = files_by_path.get(p)
        if meta or p:
            try:
                info = inspect_lean_file(p, meta)
                info["stage"] = item["stage"]
                info["label"] = item["label"]
                info["role"] = item["role"]
                if p in verified_lookup:
                    info["verified"] = verified_lookup[p]
                spine_nodes.append(info)
            except Exception as exc:
                print(f"  Warn: could not inspect {p}: {exc}")

    # Auto-discover newer Collatz/Ledger/Row314* or DirectOriginal/Obstruction/Frontier files
    small_odd_ms = (files_by_path.get("Collatz/Ledger/Row314Ray40SmallOdd.lean") or {}).get("updated_at") or 0
    candidate_newer = [
        f
        for f in all_files
        if f["path"] not in seen_paths
        and (
            f["path"].startswith("Collatz/Ledger/Row314")
            or re.search(r"DirectOriginal|H1Frontier|Row314.*Frontier|Row314.*Obstruction", f["path"], re.I)
        )
        and (f.get("updated_at") or 0) >= small_odd_ms
    ]
    candidate_newer.sort(key=lambda f: f.get("updated_at") or 0, reverse=True)

    discovered_heads: list[dict[str, Any]] = []
    for f in candidate_newer[:10]:
        try:
            info = inspect_lean_file(f["path"], f)
            if f["path"] in verified_lookup:
                info["verified"] = verified_lookup[f["path"]]
            discovered_heads.append(info)
        except Exception as exc:
            print(f"  Warn: could not inspect discovered {f['path']}: {exc}")

    # Determine effective latest open_steps_iff head
    all_inspected = spine_nodes + discovered_heads
    open_step_heads = [
        x for x in all_inspected if (x.get("hasOpenStepsIff") or x.get("hasCollatzIff")) and x.get("stage") != "mirror_level_rank"
    ]
    open_step_heads.sort(key=lambda x: x.get("updatedAtMs") or 0, reverse=True)
    head_module = open_step_heads[0]["module"] if open_step_heads else "CollatzConjecture.Row314Ray40ThreeGates"

    # File analytics & 48-hour landing velocity
    row314_files = [f for f in all_files if ROW314_FILE_RE.search(f["path"])]
    ledger_core_r314 = [f for f in row314_files if f["path"].startswith("Collatz/Ledger/")]
    community_r314 = [f for f in row314_files if f["path"].startswith("Collatz/Community/")]
    zero_sorry_r314 = sum(1 for f in row314_files if (f.get("sorries") or 0) == 0)

    cutoff_24h = now_ms - 24 * 3600 * 1000
    cutoff_6h = now_ms - 6 * 3600 * 1000
    cutoff_1h = now_ms - 3600 * 1000
    landed_24h = sum(1 for f in row314_files if (f.get("updated_at") or 0) >= cutoff_24h)
    landed_6h = sum(1 for f in row314_files if (f.get("updated_at") or 0) >= cutoff_6h)
    landed_1h = sum(1 for f in row314_files if (f.get("updated_at") or 0) >= cutoff_1h)

    # 48h hourly velocity buckets
    current_hour_ms = (now_ms // 3_600_000) * 3_600_000
    hourly_map: dict[int, dict[str, int]] = {
        current_hour_ms - i * 3_600_000: {"row314": 0, "other": 0} for i in range(47, -1, -1)
    }
    for f in all_files:
        ums = f.get("updated_at") or 0
        hms = (ums // 3_600_000) * 3_600_000
        if hms in hourly_map:
            if ROW314_FILE_RE.search(f["path"]):
                hourly_map[hms]["row314"] += 1
            else:
                hourly_map[hms]["other"] += 1

    hourly_velocity = [
        {
            "hourUtc": datetime.fromtimestamp(hms / 1000.0, tz=timezone.utc).strftime("%m-%d %H:00"),
            "hourMs": hms,
            "row314": counts["row314"],
            "other": counts["other"],
        }
        for hms, counts in sorted(hourly_map.items())
    ]

    # Top 40 recent Row 314 / H1 landings
    row314_sorted = sorted(row314_files, key=lambda f: f.get("updated_at") or 0, reverse=True)
    recent_landings: list[dict[str, Any]] = []
    for f in row314_sorted[:40]:
        p = f["path"]
        v = verified_lookup.get(p) or {}
        recent_landings.append(
            {
                "path": p,
                "name": Path(p).stem,
                "namespace": "Ledger" if p.startswith("Collatz/Ledger/") else "Community",
                "sha": (f.get("sha") or "")[:12],
                "size": f.get("size") or 0,
                "sorries": f.get("sorries") or 0,
                "updatedAt": ms_to_iso(f.get("updated_at")),
                "by": v.get("by"),
                "model": v.get("model"),
                "checkUrl": v.get("checkUrl"),
                "rawUrl": f"{SITE}/api/collatz/file?{urllib.parse.urlencode({'path': p, 'raw': '1'})}",
            }
        )

    # Classify active parts
    raw_parts: list[dict[str, Any]] = parts_data.get("parts") or []
    h1_parts: list[dict[str, Any]] = []
    front_counts: dict[str, dict[str, int]] = defaultdict(lambda: {"open": 0, "held": 0})
    for p in raw_parts:
        if not is_h1_or_row314_part(p):
            continue
        front = classify_part(p.get("title") or "")
        st = p.get("status") or "open"
        if st in ("open", "held"):
            front_counts[front][st] += 1
        h1_parts.append(
            {
                "id": p.get("id"),
                "title": p.get("title"),
                "status": st,
                "kind": p.get("kind"),
                "workType": p.get("work_type"),
                "holder": p.get("holder"),
                "heldVia": p.get("held_via"),
                "front": front,
                "chatUrl": SITE + p["chat"] if p.get("chat") else PROJECT_URL,
            }
        )

    # Sort parts: held first, then by position/id
    h1_parts.sort(key=lambda x: (0 if x["status"] == "held" else 1, x["front"], x["id"] or ""))

    residual_node = next((n for n in spine_nodes if n.get("stage") == "residual_buyer_rank"), None)
    frontier_clause_count = len((residual_node or {}).get("sourceClauses") or [])

    totals = status_data.get("totals") or {}
    build_srv = status_data.get("build_server") or {}
    checks = build_srv.get("checks") or {}
    steer = status_data.get("steer") or {}

    snapshot = {
        "generatedAt": now_iso,
        "generatedAtMs": now_ms,
        "project": {
            "id": PROJECT_ID,
            "title": "Collatz Conjecture — Row 314 Height 1",
            "url": PROJECT_URL,
        },
        "live": {
            "totals": {
                "ledgerProved": totals.get("ledger_proved"),
                "partsOpen": totals.get("parts_open"),
                "partsHeld": totals.get("parts_held"),
                "partsDone": totals.get("parts_done"),
                "totalLeanFiles": len(all_files),
                "row314Files": len(row314_files),
                "ledgerCoreRow314Files": len(ledger_core_r314),
                "communityRow314Files": len(community_r314),
                "zeroSorryPct": round(100.0 * zero_sorry_r314 / max(1, len(row314_files)), 2),
                "landedLast24h": landed_24h,
                "landedLast6h": landed_6h,
                "landedLast1h": landed_1h,
                "h1ActivePartsOpen": sum(1 for x in h1_parts if x["status"] == "open"),
                "h1ActivePartsHeld": sum(1 for x in h1_parts if x["status"] == "held"),
                "frontierClauses": frontier_clause_count,
                "headModule": head_module,
            },
            "buildServer": {
                "online": build_srv.get("online"),
                "busy": build_srv.get("busy"),
                "lean": build_srv.get("lean"),
                "checksTotal": checks.get("total"),
                "checksWaiting": checks.get("waiting"),
                "checksLanded": checks.get("landed"),
            },
            "steer": {
                "by": steer.get("by"),
                "at": ms_to_iso(steer.get("at")),
                "excerpt": (steer.get("text") or "")[:900],
            },
            "oldTracker": old_tracker,
            "spine": spine_nodes,
            "discoveredHeads": discovered_heads,
            "frontCounts": dict(front_counts),
            "activeParts": h1_parts,
            "recentLandings": recent_landings,
            "hourlyVelocity": hourly_velocity,
            "latestCritic": latest_critic,
            "recentNotes": recent_notes,
        },
        "referenceMeasurements": build_reference_measurements(),
    }

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    SNAPSHOT_PATH.write_text(json.dumps(snapshot, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # Archive snapshot and update rolling history
    history = load_history()
    snap_id = snapshot_id_from_iso(now_iso)
    point = point_from_snapshot(snapshot, snap_id, f"snapshots/{snap_id}.json")

    should_append = True
    if history:
        last = history[-1]
        elapsed_ms = now_ms - (last.get("atMs") or 0)
        same_metrics = (
            last.get("row314Files") == point["row314Files"]
            and last.get("partsDone") == point["partsDone"]
            and last.get("h1PartsOpen") == point["h1PartsOpen"]
            and last.get("h1PartsHeld") == point["h1PartsHeld"]
            and last.get("headModule") == point["headModule"]
        )
        if elapsed_ms < 15 * 60 * 1000 and same_metrics and last.get("snapshotFile"):
            should_append = False

    if should_append or not HISTORY_PATH.exists():
        archive_snapshot(snapshot)
        history.append(point)
        ordered = prune_history_and_archives(history)
        HISTORY_PATH.write_text(json.dumps(ordered, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(
        f"Wrote {SNAPSHOT_PATH} ({SNAPSHOT_PATH.stat().st_size:,} bytes): "
        f"head={head_module}, row314Files={len(row314_files)}, "
        f"h1Parts={len(h1_parts)}, clauses={frontier_clause_count}"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch or backfill Collatz Row 314 H1 snapshots.")
    parser.add_argument("--backfill-git", action="store_true", help="Archive historical commits of docs/data/snapshot.json from git.")
    parser.add_argument("--backfill-only", action="store_true", help="Only run git backfill without fetching live endpoints.")
    args = parser.parse_args()

    if args.backfill_git or args.backfill_only:
        backfill_from_git()
    if not args.backfill_only:
        fetch_live_snapshot()


if __name__ == "__main__":
    main()
