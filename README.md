# Collatz Row 314 · Height 1 Progress Visualizer

Live dashboard: **https://jlambs.github.io/collatz-h1-tracker/**

A zero-dependency progress visualization specifically focused on the remaining **Collatz Row 314, Own Height 1** case (`B = 82 + 288h`, even `h`, i.e. `B ≡ 82 mod 576`) from the [Principia Collatz Conjecture campaign](https://principia-math.com/projects/21101d29c1c16bddbe4be7f9951c8db5).

## Why a new visualizer?

The original Principia Research Tracker counts coarse height bands across rows 224, 303, and 314 and has stayed at **1 height band left (Row 314, height 1)** since the `ThreeRow314OwnHeightOneRank` cutoff. All ongoing reductions, successor-rank refinements, Ray 40 original-wallet reductions, and Companion-5/Cell-28 pruning happen *inside* that single band.

This dashboard tracks:
1. **Live Lean Reduction Spine** — inspects the canonical `Collatz/Ledger/Row314*` and `Collatz/Community/Ledger/Row314*` frontier files directly from Principia, parsing all 15 `Row314ResidualBuyerRank.Source` exclusion clauses and auto-discovering newer `open_steps_iff` frontier heads.
2. **The 5 Active Attack Fronts & 4 Structural Walls** — groups open and held Principia parts into concrete remaining workstreams while keeping proven obstructions (`DirectOriginalObstruction` equivalence wall, `LagRuleAndFiniteCoverObstruction`, Cantor-dust anchors, and the `1234 ↔ 3700` mirror-rank 2-cycle) front and center.
3. **Quantitative Anatomy of H1 (`R1 Shield` vs `R2 Discounted`)** — interactive 256-cell `h mod 512` residue map, `ThreeBatchSeedRank.W` fee-tier ladder, R1/R2 source concentration charts, and Kelvin's 24-bit Ray 40 census.
4. **Live Workstreams & 48h Velocity** — hourly landing velocity, searchable active H1 parts, latest 40 landed `.lean` files with `0 sorry` badges and check receipts, and recent Progress Critic / Findings notes.

## Automated Updates

GitHub Actions (`.github/workflows/update.yml`) runs every **30 minutes** (`*/30 * * * *`) and on manual `workflow_dispatch`:
1. Executes `python scripts/fetch_h1_snapshot.py` (pure Python 3.12 stdlib, zero external dependencies).
2. Updates `docs/data/snapshot.json` and appends a rolling checkpoint to `docs/data/history.json`.
3. Commits data changes and deploys `docs/` directly to GitHub Pages.

## Local Preview & Manual Refresh

```bash
python scripts/fetch_h1_snapshot.py
python -m http.server 8000 --directory docs
```
