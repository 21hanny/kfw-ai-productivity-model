# KfW Bank — AI Time-Savings & Efficiency Model (Prototype)

An interactive executive simulation analyzing **AI-driven task-level time savings and efficiency** across a **synthetic 9,000-employee KfW Bank dataset** (11 departments, 55 concrete banking tasks), calibrated to official KfW 2025 HR benchmarks, regulatory frameworks, peer-reviewed research, and consulting studies.

## Quick Start

- **Open directly (100% offline, zero external dependencies):** open [index.html](index.html) in any browser.
- **Or serve locally:**
  ```bash
  python3 -m http.server 8765 --bind 127.0.0.1 --directory /Users/sourabhsaini/.gemini/antigravity/scratch/kfw-ai-productivity-model
  ```
  and visit `http://127.0.0.1:8765/`.
- **Regenerate dataset / validate in Python:**
  ```bash
  python3 generate_data.py
  python3 model.py
  ```

## Mathematical Formula (Exact 4-Factor Multiplication)

$$\text{Task Share of Total Working Time Saved} = a_{i,k} \times w_{i,k} \times R_{d,k} \times \alpha_i$$

$$\text{Total Working Time Saved } (G_i) = \sum_{k=1}^{5} \bigl(\, a_{i,k} \times w_{i,k} \times R_{d,k} \times \alpha_i \,\bigr)$$

| Factor | Name | Range | Meaning |
| :--- | :--- | :--- | :--- |
| $a_{i,k}$ | **Automation Rate** | `[0, 1]` | Task % time reduction when unconstrained (e.g., `60%` for HR CV screening) |
| $w_{i,k}$ | **Task Share** | `[0, 1]`, $\sum_k w = 1$ | Share of employee's total working time spent on task $k$ |
| $R_{d,k}$ | **Regulation Factor** | `[0, 1]` | **`1.00` = no regulation**, **`0.00` = AI forbidden** |
| $\alpha_i$ | **KfW AI Adoption Factor** | `[0, 1]` | `clip(α_bank × dept_multiplier × readiness_q_i, 0, 1)` |

Derived efficiency outputs (no monetary clutter):
- **Task-Level Time Reduction (%)**: $a \times R \times \alpha$
- **Efficiency / Throughput Gain (%)**: $P = \frac{G}{1 - G}$ *(e.g., 28.6% less time → +40.0% efficiency)*
- **Hours Saved / Employee / Week**, **Total Hours Saved / Year**, and **FTE Time Equivalent** (`1,720` net hrs/FTE/yr)

## Key Scenarios (`9,000` rows, KfW 2025 official `27.1%` part-time share)

| Scenario | Avg $R$ | Time Saved ($G$) | Efficiency Gain ($P$) | Hrs / Emp / Wk | Total Hrs / Yr | FTE Eq. |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Conservative (Stricter $R$) | 0.54 | 8.61% | +9.42% | 2.63 hrs | 1.23M hrs | 715.0 |
| **CCAF Trad-FI Base ($\alpha$=45%)** | **0.64** | **16.59%** | **+19.90%** | **5.07 hrs** | **2.37M hrs** | **1,378.2** |
| AI-Mature / Ambitious ($\alpha$=74%) | 0.72 | 34.56% | +52.81% | 10.55 hrs | 4.94M hrs | 2,870.1 |
| No Regulation ($R$=1, $\alpha$=1) | 1.00 | 50.42% | +101.71% | 15.39 hrs | 7.20M hrs | 4,187.6 |
| AI Forbidden ($R$=0) | 0.00 | 0.00% | +0.00% | 0.00 hrs | 0.00M hrs | 0.0 |

## Sources Integrated (All Visible in the *Papers & Evidence* Tab)

- **Official KfW & Regulatory:** KfW Reporting Portal 2025 (`9,137` Group staff, `27.1%` part-time, `44.4 yrs` avg age, `2.0%` turnover), KfW Careers (`jobs.kfw.de`), EBA Nov 2025 EU AI Act mapping, European Commission AI Act (Digital Omnibus `Dec 2, 2027` Annex III timeline), OECD.AI / GPAI, Stanford HAI AI Index.
- **Core PDFs:** CCAF (April 2026, `n = 628`, 149 traditional FIs), Vyas & Choudhary (August 2026, `IJARCCE`, DOI `10.17148/IJARCCE.2026.15840`).
- **Tier 1 Academic (Tobias & Zain):** All 24 links from your table — including Gathmann et al. (`IZA DP 17554`), Nurski & Ruer (`Bruegel 2024`), Fouarge et al. (`IZA DP 18224`, −10% handling time), Muehlemann (`2024`, +14% apprenticeships), Pouliakas & Santangelo (`2025`), Novelli et al. (`AI & SOCIETY 2023`), Moharrak & Mogaji (`IJBM 2025`), Sentinella et al. (`St. Gallen 2023`), Vecchietti et al. (`IMM 2026`), Sankaran et al. (`2021`), `IJRTI2510006`, privacy & SME studies.
- **Tier 2 Consulting (Sourabh):** McKinsey (Dec 2025, corporate credit), BCG (Apr 2026, Nov 2025, Jan 2025), Bain (Jun 2026).
- **Tier 3 Databases & Data Repositories:** Google Scholar, ScienceDirect, ScienceOpen, JSTOR, ResearchGate, IEEE DataPort, MPG RDM.

> **Disclaimer:** Employee-level rows, task shares, automation rates, and regulation factors are **synthetic illustrative inputs** calibrated conceptually to the cited literature—not audited KfW internal metrics or legal advice.
