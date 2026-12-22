#!/usr/bin/env python3
"""
Standalone Python implementation & validator for the KfW AI Time-Savings & Efficiency Model.

Core Formula (exact 4-factor multiplication):
    G_i = sum_{k=1}^{5} ( a_{i,k} * w_{i,k} * R_{d,k} * alpha_i )

Where:
    a_{i,k} in [0, 1] : Task AI Automation Rate (% time reduction on task k when unconstrained)
    w_{i,k} in [0, 1] : Task Share of Total Working Time (sum_k w_{i,k} = 1)
    R_{d,k} in [0, 1] : Regulation Factor (1.0 = no regulation, 0.0 = AI forbidden)
    alpha_i in [0, 1] : KfW AI Adoption Factor (clip(alpha_bank * m_d * q_i, 0, 1))

Derived Efficiency Outputs:
    Task-Level Time Reduction (%) = a * R * alpha
    Efficiency Gain (%)           = G / (1 - G)
    Hours Saved / Employee / Wk   = (H_i / 52) * G_i
    Total Hours Saved / Yr        = sum(H_i * G_i)
    FTE Time Equivalent           = Total Hours Saved / 1,720
"""

from __future__ import annotations

import csv
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List

DATA_DIR = Path(__file__).resolve().parent / "data"


def clip(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))


@dataclass
class Scenario:
    name: str
    adoption_rate: float         # alpha_bank in [0, 1]
    automation_delta_pp: float   # additive shift on a
    reg_factor_delta_pp: float   # additive shift on R (negative = stricter regulation)
    qa_overhead: float = 0.0     # optional human QA/review tax
    realization_rate: float = 1.0


def load_catalog():
    tasks_by_dept: Dict[str, List[dict]] = {}
    with (DATA_DIR / "kfw_task_catalog.csv").open(encoding="utf-8") as f:
        for row in csv.DictReader(f):
            tasks_by_dept.setdefault(row["dept_id"], []).append({
                "id": row["task_id"],
                "name": row["task_name"],
                "w": float(row["task_share_w"]),
                "a": float(row["automation_rate_a"]),
                "R": float(row["regulation_factor_R"]),
            })
    depts: Dict[str, dict] = {}
    with (DATA_DIR / "kfw_departments.csv").open(encoding="utf-8") as f:
        for row in csv.DictReader(f):
            depts[row["dept_id"]] = {
                "name": row["dept_name"],
                "short": row["short_name"],
                "adoption_multiplier": float(row["adoption_multiplier"]),
            }
    return depts, tasks_by_dept


def evaluate(scenario: Scenario) -> dict:
    depts, tasks_by_dept = load_catalog()
    hours_per_fte = 1720.0
    total_n = 0
    total_hours = 0.0
    theo_hours = 0.0
    reg_hours = 0.0
    saved_hours = 0.0
    sum_R_h = 0.0

    with (DATA_DIR / "kfw_employees_9000.csv").open(encoding="utf-8") as f:
        for row in csv.DictReader(f):
            dept_id = row["dept_id"]
            tasks = tasks_by_dept[dept_id]
            d_meta = depts[dept_id]
            hrs = float(row["annual_hours"])
            q = float(row["digital_readiness_q"])

            w_i = [float(row[f"w{k}"]) for k in range(1, 6)]
            a_i = [clip(float(row[f"a{k}"]) + scenario.automation_delta_pp / 100.0, 0.0, 0.98) for k in range(1, 6)]
            R_i = [clip(tasks[k]["R"] + scenario.reg_factor_delta_pp / 100.0, 0.0, 1.0) for k in range(5)]

            alpha_i = clip(scenario.adoption_rate * d_meta["adoption_multiplier"] * q, 0.0, 1.0)

            g_theo = sum(a * w for a, w in zip(a_i, w_i))
            g_reg = sum(a * w * R for a, w, R in zip(a_i, w_i, R_i))
            g_net = clip(g_reg * alpha_i * (1.0 - scenario.qa_overhead) * scenario.realization_rate, 0.0, 0.95)

            total_n += 1
            total_hours += hrs
            theo_hours += hrs * g_theo
            reg_hours += hrs * g_reg
            saved_hours += hrs * g_net
            sum_R_h += hrs * sum(w * R for w, R in zip(w_i, R_i))

    g_avg = saved_hours / total_hours
    p_avg = g_avg / (1.0 - g_avg)
    return {
        "scenario": scenario.name,
        "employees": total_n,
        "avg_R": round(sum_R_h / total_hours, 3),
        "theo_pct": round(100 * theo_hours / total_hours, 2),
        "reg_ceiling_pct": round(100 * reg_hours / total_hours, 2),
        "time_saved_pct": round(100 * g_avg, 2),
        "efficiency_gain_pct": round(100 * p_avg, 2),
        "hrs_saved_per_emp_wk": round((saved_hours / total_n) / 52.0, 2),
        "total_hrs_saved_m": round(saved_hours / 1e6, 2),
        "fte_equiv": round(saved_hours / hours_per_fte, 1),
    }


if __name__ == "__main__":
    print("Worked Example — HR CV Screening (a=60%, w=24%, R=0.40, α=0.45):")
    task_red = 0.60 * 0.40 * 0.45
    total_share = 0.60 * 0.24 * 0.40 * 0.45
    print(f"  Task-level time reduction = {task_red*100:.2f}%  (efficiency on task: +{task_red/(1-task_red)*100:.2f}%)")
    print(f"  Share of total HR time    = {total_share*100:.2f}%  (a × w × R × α)")

    for s in [
        Scenario("Conservative (Stricter R)", adoption_rate=0.30, automation_delta_pp=-5.0, reg_factor_delta_pp=-10.0),
        Scenario("CCAF Trad-FI Base (45%)", adoption_rate=0.45, automation_delta_pp=0.0, reg_factor_delta_pp=0.0),
        Scenario("AI-Mature / Ambitious (74%)", adoption_rate=0.74, automation_delta_pp=8.0, reg_factor_delta_pp=8.0),
        Scenario("Unregulated Theoretical (R=1, α=1)", adoption_rate=1.00, automation_delta_pp=0.0, reg_factor_delta_pp=100.0),
        Scenario("AI Forbidden (R=0)", adoption_rate=0.45, automation_delta_pp=0.0, reg_factor_delta_pp=-100.0),
    ]:
        r = evaluate(s)
        print(f"\n=== {r['scenario']} (avg R={r['avg_R']:.3f}) ===")
        print(f"  Time Saved (G)      : {r['time_saved_pct']:.2f}%  (Theo {r['theo_pct']:.2f}% | Reg Ceiling {r['reg_ceiling_pct']:.2f}%)")
        print(f"  Efficiency Gain (P) : +{r['efficiency_gain_pct']:.2f}%")
        print(f"  Hrs Saved / Emp / Wk: {r['hrs_saved_per_emp_wk']:.2f} hrs/wk")
        print(f"  Total Hrs Saved / Yr: {r['total_hrs_saved_m']:.2f}M hrs  ({r['fte_equiv']:.1f} FTE eq.)")
