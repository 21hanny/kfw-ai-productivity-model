#!/usr/bin/env python3
"""
Generate a realistic, deterministic 9,000-employee synthetic dataset for KfW Bank
focused on TASK-LEVEL TIME SAVINGS & EFFICIENCY:

    Time Saved (%) = Automation Rate (a) × Task Share (w) × Regulation Factor (R) × KfW Adoption (α)

Where:
    a in [0, 1] : Task AI Automation Rate (% time reduction on that task when unconstrained)
    w in [0, 1] : Task Share of Total Working Time (sum_k w_{i,k} = 1 per employee)
    R in [0, 1] : Regulation Factor (1.0 = No regulation / freely allowed, 0.0 = AI forbidden)
    α in [0, 1] : KfW AI Adoption Rate (bank adoption × dept multiplier × employee readiness, clipped)

Derived Efficiency Metrics:
    Task-Level Time Reduction (%) = a × R × α
    Total Working Time Saved  (G) = sum_k (a_k × w_k × R_k × α)
    Efficiency / Output Gain  (P) = G / (1 - G)   [e.g., 28.6% time saved = +40.0% efficiency]
    Hours Saved per Employee/Wk   = (annual_hours / 52) × G
    Total Hours Saved / Yr        = sum(annual_hours × G_i)
    FTE Time Equivalent           = Total Hours Saved / 1,720

Empirically calibrated to:
  - CCAF (April 2026), Global AI in Financial Services Report (n=628, 149 traditional FIs)
  - Vyas & Choudhary (August 2026), IJARCCE, DOI: 10.17148/IJARCCE.2026.15840
  - Tobias & Zain Literature Matrix: Gathmann et al. (IZA DP 17554), Nurski & Ruer (Bruegel 2024),
    Fouarge et al. (IZA DP 18224), Muehlemann (2024), Novelli et al. (2023), Moharrak & Mogaji (2025),
    Sentinella et al. (2023), Vecchietti et al. (2026), Pouliakas & Santangelo (2025), Sankaran et al. (2021).
"""

from __future__ import annotations

import csv
import json
import random
from pathlib import Path
from typing import Dict, List, Any

SEED = 42
TOTAL_EMPLOYEES = 9000
HOURS_PER_FTE = 1720  # Net productive hrs/yr (39h/wk TVöD/bank standard minus leave, holidays & training)
OUT_DIR = Path(__file__).resolve().parent / "data"

# CCAF (2026) Fig 1.1 Traditional FIs (n=149) weighted midpoint
BASE_ADOPTION = 0.45

# ---------------------------------------------------------------------------
# 1. Empirical Evidence & Literature Bundle
# ---------------------------------------------------------------------------
EVIDENCE: Dict[str, Any] = {
    "primarySources": [
        {
            "id": "CCAF2026",
            "short": "CCAF (2026)",
            "title": "The 2026 Global AI in Financial Services Report: Adoption, impact and risks",
            "authors": "Cambridge Centre for Alternative Finance (CCAF), University of Cambridge Judge Business School; with Fii, BIS, IMF, WEF, World Bank, IDB, CGAP & AMF",
            "date": "April 2026",
            "sample": "n = 628 institutions across 151 jurisdictions (203 fintechs, 149 traditional FIs, 146 AI vendors, 130 central banks/regulators)",
        },
        {
            "id": "VYAS2026",
            "short": "Vyas & Choudhary (2026)",
            "title": "Reskilling the Banking Workforce in the Age of Artificial Intelligence",
            "authors": "Dr. Avadhesh Vyas & Virendra Choudhary",
            "date": "August 2026",
            "journal": "IJARCCE, Vol. 15, Issue 8, pp. 310–320",
            "doi": "10.17148/IJARCCE.2026.15840",
            "sample": "Synthesis of 25+ peer-reviewed studies, WEF (2025), McKinsey (2023), RBI FREE-AI (2025) & draft MRM (2026)",
        },
    ],
    "tobiasZainPapers": [
        {
            "title": "AI, Task Changes in Jobs, and Worker Reallocation",
            "authors": "Gathmann, C., Grimm, F. & Winkler, E.",
            "year": "2024/25",
            "venue": "IZA DP No. 17554",
            "contributor": "Zain",
            "factor": "Task Share (w)",
            "finding": "AI alters task composition *within* occupations (reducing info gathering, raising high-level monitoring) rather than wiping out jobs; low aggregate displacement, workers reallocate.",
            "link": "https://iza.org/publications/dp/17554/ai-task-changes-in-jobs-and-worker-reallocation",
        },
        {
            "title": "Exposure to Generative AI in the European Labour Market",
            "authors": "Nurski, L. & Ruer, N.",
            "year": "2024",
            "venue": "Bruegel WP 06/2024 (resrep58150)",
            "contributor": "Tobias",
            "factor": "Task Share (w) & Automation (a)",
            "finding": "Task-based exposure beats ability-based analysis. Less-experienced workers gain the largest GenAI productivity boosts; women, younger & highly educated workers most exposed in Europe.",
            "link": "https://www.jstor.org/stable/resrep58150",
        },
        {
            "title": "How AI-Augmented Training Improves Worker Productivity",
            "authors": "Fouarge, D., Fregin, M.-C., Janssen, S., Levels, M. et al.",
            "year": "2025",
            "venue": "IZA DP No. 18224 (resrep72967)",
            "contributor": "Tobias",
            "factor": "Automation (a) & Adoption (α)",
            "finding": "Causal field evidence in financial services: AI-augmented training cut call-handling time by 10%, with strongest time reductions among short-tenured employees.",
            "link": "https://www.jstor.org/stable/resrep72967",
        },
        {
            "title": "Generative AI in Banking: Empirical Insights in a Regulated Industry",
            "authors": "Moharrak, M. & Mogaji, E.",
            "year": "2025",
            "venue": "Int. Journal of Bank Marketing (IJBM)",
            "contributor": "Tobias",
            "factor": "Regulation (R) & Adoption (α)",
            "finding": "Proposes 5R banking framework (Recognition, Requirement, Reliability, Regulatory, Responsiveness). Back-office efficiency leads while customer-facing tasks remain compliance-gated.",
            "link": "https://doi.org/10.1108/IJBM-08-2024-0490",
        },
        {
            "title": "Taking AI Risks Seriously: A New Assessment Model for the AI Act",
            "authors": "Novelli, C., Casolari, F., Rotolo, A., Taddeo, M. & Floridi, L.",
            "year": "2023",
            "venue": "AI & SOCIETY (Springer)",
            "contributor": "Tobias",
            "factor": "Regulation Factor (R)",
            "finding": "Critiques static EU AI Act tiers; proposes dynamic scenario-based risk scoring (hazard × vulnerability × exposure) — justifies our continuous R ∈ [0, 1] per task rather than binary bans.",
            "link": "https://link.springer.com/article/10.1007/s00146-023-01723-z",
        },
        {
            "title": "A Management Control-Oriented Governance Framework for AI",
            "authors": "Sentinella, R., Schnegg, M. & Möller, K.",
            "year": "2023",
            "venue": "St. Gallen / JSTOR 27312413 (part. German)",
            "contributor": "Tobias",
            "factor": "Regulation (R) & Controlling",
            "finding": "Integrates AI governance into German-context management control systems (MCS) — directly informs KfW Controlling KPIs, oversight accountability, and human-in-the-loop checkpoints.",
            "link": "https://www.jstor.org/stable/27312413",
        },
        {
            "title": "The Sovereign Reliance Privacy Framework in AI-Driven B2B Banking",
            "authors": "Vecchietti, G., Liyanaarachchi, G., Romero, J. C. & Viglia, G.",
            "year": "2026",
            "venue": "Industrial Marketing Management, Vol. 139",
            "contributor": "Tobias",
            "factor": "Regulation Factor (R)",
            "finding": "Balances data privacy and personalization in B2B banking — informs KfW's promotional/corporate client advisory regulatory factor and sovereign data posture.",
            "link": "https://doi.org/10.1016/j.indmarman.2026.11.005",
        },
        {
            "title": "AI Adoption and Workplace Training",
            "authors": "Muehlemann, S.",
            "year": "2024",
            "venue": "J. Economic Behavior & Org. (resrep69537)",
            "contributor": "Tobias",
            "factor": "Adoption (α) & Reskilling",
            "finding": "AI adoption reduces routine incumbent training, shifts hiring toward high-skill roles, and lifts new apprenticeships by +14% — supports structured KfW talent pipelines.",
            "link": "https://www.jstor.org/stable/resrep69537",
        },
        {
            "title": "Are AI Skills a Reward or a Gamble? AI Wage Premium in Europe",
            "authors": "Pouliakas, K. & Santangelo, G.",
            "year": "2025",
            "venue": "Eurasian Business Review (resrep70203)",
            "contributor": "Tobias",
            "factor": "Workforce Context (EU)",
            "finding": "Using ESJS2 European microdata, specialized AI skills yield a wage premium but with high dispersion driven by evolving job designs and performance pay.",
            "link": "https://www.jstor.org/stable/resrep70203",
        },
        {
            "title": "Perception of Autonomy and Reactance in Everyday AI Interactions",
            "authors": "Sankaran, S., Zhang, C., Aarts, H. & Markopoulos, P.",
            "year": "2021",
            "venue": "Frontiers in Psychology, 713074",
            "contributor": "Tobias",
            "factor": "Adoption Factor (α)",
            "finding": "Survey (n=328): psychological reactance to AI is context-dependent; 'why' explanations boost perceived autonomy and lower pushback — shapes employee adoption variance q_i.",
            "link": "https://doi.org/10.3389/fpsyg.2021.713074",
        },
        {
            "title": "The New Normal: Status Quo of AI Adoption in SMEs",
            "authors": "Multiple authors (JSBM 2025)",
            "year": "2025",
            "venue": "J. Small Business Management",
            "contributor": "Tobias",
            "factor": "KfW Mittelstand Context",
            "finding": "Documents structural SME adoption patterns and resource gaps — relevant to KfW's promotional mandate advising German Mittelstand borrowers.",
            "link": "https://doi.org/10.1080/00472778.2024.2379999",
        },
        {
            "title": "AI Misuse & Data Privacy Concerns (2024 Reviews)",
            "authors": "ISJ (2024) & Curr. Opin. Psych. (2024)",
            "year": "2024",
            "venue": "isj.12544 · copsyc.2024.101829",
            "contributor": "Tobias",
            "factor": "Regulation Factor (R)",
            "finding": "Validates information-privacy risk constructs and AI misuse concerns underpinning strict GDPR / German data-protection factors in HR, Compliance & Client Advisory.",
            "link": "https://doi.org/10.1111/isj.12544",
        },
        {
            "title": "Recruiting in the Banking Industry (AI Screening)",
            "authors": "IJRTI (Vol. 10, Issue 10)",
            "year": "2025",
            "venue": "IJRTI2510006",
            "contributor": "Team",
            "factor": "Automation (a) — HR",
            "finding": "Examines AI-assisted recruiting & CV screening in banking — directly grounds our worked HR example (a = 60% time reduction if unconstrained, gated by EU AI Act Annex III R = 0.40).",
            "link": "https://www.ijrti.org/papers/IJRTI2510006.pdf",
        },
        {
            "title": "Toward a Multilayered Framework of Privacy-Related Decision-Making in B2B",
            "authors": "J. Business Research (2025)",
            "year": "2025",
            "venue": "DOI: j.jbusres.2025.115243",
            "contributor": "Tobias",
            "factor": "Regulation Factor (R)",
            "finding": "Models multi-layered organizational privacy decision-making in B2B contexts — complements Vecchietti et al. (2026) for KfW corporate/Mittelstand client data.",
            "link": "https://doi.org/10.1016/j.jbusres.2025.115243",
        },
        {
            "title": "AI in Business & Innovation Management (2020 Reviews)",
            "authors": "J. Bus. Res. & Tech. Forecasting (2020)",
            "year": "2020",
            "venue": "jbusres.2020.11.001 · techfore.2020.120392",
            "contributor": "Tobias",
            "factor": "Adoption Context",
            "finding": "Foundational enterprise AI adoption and innovation-management frameworks establishing organizational readiness and strategy alignment.",
            "link": "https://doi.org/10.1016/j.jbusres.2020.11.001",
        },
        {
            "title": "Adjacent Adoption, Attitudes & Behavioral Studies (4 Papers)",
            "authors": "Sci. Rep. 2024 · IJMPB 2024 · JMC 2025 · Springer 2025",
            "year": "2024–25",
            "venue": "Adjacent behavioral / adoption",
            "contributor": "Tobias",
            "factor": "Adoption (α) — Attitudes",
            "finding": "Personality/attitude bias toward AI outputs (s41598-024-54294-4), excitement vs. anxiety in GenAI adoption (13527266.2025.2497259), AI in project mgmt (IJMPB-03-2024-0068) & academic publishing (978-3-658-08460-8_85-1).",
            "link": "https://doi.org/10.1080/13527266.2025.2497259",
        },
        {
            "title": "Foundational Automation & Pre-GenAI Baseline (2018–2019)",
            "authors": "Acemoglu & Restrepo (2019); Agrawal et al. (2019); 2018 Update",
            "year": "2018–19",
            "venue": "JSTOR 26621237, 26621238, 26556859",
            "contributor": "Tobias",
            "factor": "Task Model Theory",
            "finding": "Classic task-based displacement vs. reinstatement framework motivating decomposition of jobs into weighted task shares (w_k) — flagged as pre-GenAI context.",
            "link": "https://www.jstor.org/stable/26621237",
        },
    ],
    "secondaryReferences": [
        {"cite": "WEF (2025)", "note": "The Future of Jobs Report 2025 — 39% of core workforce skills changing by 2030."},
        {"cite": "Anthropic (2026)", "note": "Economic Index (cited in CCAF p. 52) — directive task delegation rose 27%→39% in 8 months."},
        {"cite": "BIS / Gambacorta & Shreeti (2025)", "note": "The AI supply chain & Project Noor explainability tools (BISIH, HKMA, FCA)."},
        {"cite": "Lee, Scheepers, Lui & Ngai (2023)", "note": "AI implementation succeeds only when organizational readiness & employee capability keep pace."},
        {"cite": "Weber, Carl & Hinz (2023)", "note": "XAI in finance is a distinct professional competency, not just a technical add-on."},
        {"cite": "Evite, Svetlova & Bucur (2026)", "note": "Explainability trilemma between accuracy, transparency and regulatory compliance."},
    ],
    "workforcePrepTradFI": [
        {"tier": "Highly Prepared", "pct": 4, "n": 6, "maturePct": 21, "qRange": [1.22, 1.40]},
        {"tier": "Moderately Prepared", "pct": 41, "n": 59, "maturePct": 62, "qRange": [0.99, 1.21]},
        {"tier": "Limited Preparedness", "pct": 47, "n": 67, "maturePct": 15, "qRange": [0.76, 0.98]},
        {"tier": "Not Prepared", "pct": 8, "n": 11, "maturePct": 2, "qRange": [0.55, 0.75]},
    ],
    "useCasesCCAF": [
        {"useCase": "Process automation", "total": 79, "full": 32, "pilot": 47, "tradFI": 78, "dept": "OPERATIONS"},
        {"useCase": "Data visualisation", "total": 75, "full": 34, "pilot": 41, "tradFI": 77, "dept": "CONTROLLING"},
        {"useCase": "Software development", "total": 75, "full": 42, "pilot": 33, "tradFI": 72, "dept": "IT"},
        {"useCase": "AI customer support", "total": 73, "full": 27, "pilot": 46, "tradFI": 67, "dept": "CLIENT_ADVISORY"},
        {"useCase": "Data & knowledge mgmt", "total": 69, "full": 30, "pilot": 39, "tradFI": None, "dept": "IT"},
        {"useCase": "Sales, CRM & outreach", "total": 67, "full": 22, "pilot": 45, "tradFI": None, "dept": "CLIENT_ADVISORY"},
        {"useCase": "Fraud detection", "total": 57, "full": 29, "pilot": 28, "tradFI": None, "dept": "RISK"},
        {"useCase": "Credit risk & underwriting", "total": 54, "full": 26, "pilot": 28, "tradFI": None, "dept": "RISK"},
        {"useCase": "AML/CFT & KYC", "total": 52, "full": 24, "pilot": 28, "tradFI": None, "dept": "COMPLIANCE"},
        {"useCase": "Investment research", "total": 52, "full": 18, "pilot": 34, "tradFI": 49, "dept": "STRATEGY"},
        {"useCase": "Cybersecurity", "total": 48, "full": 19, "pilot": 29, "tradFI": 53, "dept": "IT"},
        {"useCase": "HR & workforce mgmt", "total": 45, "full": 11, "pilot": 34, "tradFI": None, "dept": "HR"},
        {"useCase": "Legal", "total": 43, "full": 12, "pilot": 31, "tradFI": None, "dept": "COMPLIANCE"},
        {"useCase": "Regulatory compliance", "total": 41, "full": 14, "pilot": 27, "tradFI": None, "dept": "COMPLIANCE"},
        {"useCase": "Finance & FP&A", "total": 37, "full": 11, "pilot": 26, "tradFI": None, "dept": "FINANCE"},
        {"useCase": "Treasury & ALM", "total": 23, "full": 6, "pilot": 17, "tradFI": None, "dept": "FINANCE"},
        {"useCase": "Environmental & climate risk", "total": 12, "full": 3, "pilot": 9, "tradFI": None, "dept": "STRATEGY"},
    ],
    "topRisks": [
        {"risk": "Data privacy & protection", "industry": 74, "vendor": 65, "regulator": 80, "combined": 73},
        {"risk": "Hallucinations & unreliable outputs", "industry": 70, "vendor": 67, "regulator": 70, "combined": 69},
        {"risk": "Loss of human oversight / forgetting", "industry": 55, "vendor": 51, "regulator": 42, "combined": 51},
        {"risk": "Adversarial & AI cyber threats", "industry": 50, "vendor": 35, "regulator": 57, "combined": 48},
        {"risk": "Cyber & operational resilience", "industry": 46, "vendor": 32, "regulator": 59, "combined": 45},
        {"risk": "Algorithmic bias & fairness", "industry": 42, "vendor": 43, "regulator": 50, "combined": 44},
        {"risk": "Model opacity & explainability", "industry": 37, "vendor": 43, "regulator": 56, "combined": 42},
        {"risk": "Governance & control gaps", "industry": 33, "vendor": 41, "regulator": 50, "combined": 38},
    ],
    "reskillingStages": [
        {"stage": 1, "name": "Skill-Gap Identification", "desc": "Map current tasks, AI exposure & skill gaps by role (Gathmann et al.; Vyas 2026)."},
        {"stage": 2, "name": "Role-Based Skill Mapping", "desc": "Tailor AI analytics & governance training to task profile — not generic courses."},
        {"stage": 3, "name": "Targeted AI Training", "desc": "AI-augmented feedback cuts handling time ~10% (Fouarge et al., IZA 18224)."},
        {"stage": 4, "name": "Task Reallocation & Mobility", "desc": "Shift freed hours from routine execution into advisory & oversight (IZA 17554)."},
        {"stage": 5, "name": "Continuous Capability Tracking", "desc": "Measure task time saved & quality — not just course hours attended."},
        {"stage": 6, "name": "Explainability & Anti-Bias", "desc": "Provide 'why' rationale to curb reactance (Sankaran 2021) & automation bias."},
    ],
        "keyStats": {
        "ccafSample": 628,
        "largeFirmMeasureDifficultyPct": 76,
        "hallucinationRiskPct": 70,
        "wefCoreSkillsChange2030Pct": 39,
        "fouargeTimeReductionPct": 10,
        "muehlemannApprenticeshipLiftPct": 14,
        "europeActiveRegPct": 59,
    },
    "kfwOfficial2025": {
        "sourceUrl": "https://www.kfw.de/About-KfW/Reporting-Portal/Berichterstattung-2025_EN/Mitarbeiterinnen-und-Mitarbeiter/",
        "asOf": "December 2025 (KfW Reporting Portal)",
        "totalGroupHeadcount": 9137,
        "simulatedHeadcount": 9000,
        "entities": [
            {"name": "KfW (Parent)", "headcount": 7141, "color": "#003B73"},
            {"name": "KfW IPEX-Bank", "headcount": 1043, "color": "#0070B8"},
            {"name": "DEG", "headcount": 827, "color": "#009EE3"},
            {"name": "KfW Capital", "headcount": 128, "color": "#059669"},
        ],
        "avgAge": 44.4,
        "partTimePct": 27.1,
        "turnoverPct": 2.0,
        "vocationalTrainingPct": 4.2,
        "careerBeginners": 282,
        "womenTeamHeadsPct": 40.5,
        "womenDeptHeadsPct": 42.5,
        "womenDivHeadsPct": 24.0,
    },
    "euAiActTimeline": [
        {"date": "Feb 2, 2025", "status": "Live", "label": "Prohibitions & AI Literacy", "detail": "Art. 4 AI literacy & ban on workplace emotion recognition (R = 0)."},
        {"date": "Aug 2, 2026", "status": "Live", "label": "Transparency (Art. 50)", "detail": "Disclosure when staff/clients interact with AI systems."},
        {"date": "Dec 2, 2027", "status": "Upcoming", "label": "Annex III High-Risk", "detail": "Digital Omnibus (Reg. EU 2026/1744) deadline: HR recruitment/CV (Pt. 4) & natural-person credit scoring (Pt. 5b)."},
    ],
    "ebaMappingNote": "EBA (Nov 2025): EU AI Act creates 'no parallel compliance universe' for banks — overlaps with CRR/CRD governance & DORA resilience. Corporate credit models for legal entities fall outside Annex III Pt. 5(b), though still governed by MaRisk.",
    "consultingSources": [
        {
            "title": "The future is agentic: AI’s role in the end-to-end corporate credit process",
            "org": "McKinsey & Company",
            "date": "12/12/2025",
            "authors": "A. Nuzzo, A. Kremer, A. Tavakoli, H. Harreis, S. Schneider & S. Beitz",
            "contributor": "Sourabh",
            "factor": "Automation (a) — Credit",
            "tier": "Semi-Scientific / Consulting",
            "finding": "Multi-agent redesign of end-to-end wholesale corporate credit workflows shows up to 80% potential productivity improvement (parallel data gathering, checks & drafting), retaining human oversight on complex/high-exposure credits.",
            "link": "https://www.mckinsey.com/capabilities/risk-and-resilience/our-insights/the-future-is-agentic-ais-role-in-the-end-to-end-corporate-credit-process/",
        },
        {
            "title": "AI Will Reshape More Jobs Than It Replaces",
            "org": "BCG (Henderson Institute)",
            "date": "03/04/2026",
            "authors": "G. Emerson, M. Kropp, J. Bedard, L. Krayer, V. Romanov et al.",
            "contributor": "Sourabh",
            "factor": "Task Share (w) & Roles",
            "tier": "Semi-Scientific / Consulting",
            "finding": "50–55% of jobs substantially reshaped in 2–3 yrs vs. 10–15% replaced in 4–5+ yrs. Entry-level/junior roles are most exposed because routine tasks form their traditional training ground.",
            "link": "https://www.bcg.com/publications/2026/ai-will-reshape-more-jobs-than-it-replaces",
        },
        {
            "title": "To Unlock the Full Value of AI, Invest in Your People",
            "org": "BCG",
            "date": "10/11/2025",
            "authors": "J. Bedard, J. Beidelman, E. Lyle & R. Messenböck",
            "contributor": "Sourabh",
            "factor": "Adoption (α) & Readiness",
            "tier": "Semi-Scientific / Consulting",
            "finding": "Technology alone yields limited gains; workflow redesign, role-specific upskilling, psychological safety & curbing 'Shadow AI' drive realized adoption.",
            "link": "https://www.bcg.com/publications/2025/to-unlock-the-full-value-of-ai-invest-in-your-people",
        },
        {
            "title": "Five Ways to Make the Most of Your Reskilling Investments",
            "org": "BCG",
            "date": "31/01/2025",
            "authors": "S. Goel, S. Sohoni, O. Kovács-Ondrejkovic, S. Rangarajan & A. Bailey",
            "contributor": "Sourabh",
            "factor": "Reskilling Lift",
            "tier": "Semi-Scientific / Consulting",
            "finding": "Practical playbook tying reskilling investments directly to role-based demand and measurable task capability rather than generic courses.",
            "link": "https://www.bcg.com/publications/2025/five-ways-to-make-the-most-of-reskilling-investments",
        },
        {
            "title": "What Financial Services Leaders Are Wrestling with on AI and Organizational Transformation",
            "org": "Bain & Company",
            "date": "04/06/2026",
            "authors": "L. van Dijk, M. Alves, R. Fleming & B. Mehta",
            "contributor": "Sourabh",
            "factor": "Adoption (α) & Reg (R)",
            "tier": "Must-Read · Consulting",
            "finding": "Highlights the 'weeks vs. year' ratio (build in weeks, clear governance/compliance in a year), shifting oversight from committee meetings to code, assigning human 'owners' to AI agents, and rising value of deep domain expertise.",
            "link": "https://www.bain.com/insights/what-financial-services-leaders-are-wrestling-with-on-ai-and-organizational-transformation/",
        },
    ],
    "regulatoryAndObservatories": [
        {"name": "EBA — EU AI Act Implications for Banking", "date": "Nov 2025", "kind": "Regulatory", "link": "https://www.eba.europa.eu/sites/default/files/2025-11/d8b999ce-a1d9-4964-9606-971bbc2aaf89/AI%20Act%20implications%20for%20the%20EU%20banking%20sector.pdf"},
        {"name": "European Commission — AI Act Framework", "date": "2024–2027", "kind": "Regulatory", "link": "https://digital-strategy.ec.europa.eu/en/policies/regulatory-framework-ai"},
        {"name": "OECD.AI / GPAI Policy Observatory", "date": "Ongoing", "kind": "Policy", "link": "https://oecd.ai/en/"},
        {"name": "Stanford HAI — AI Index", "date": "Annual", "kind": "Benchmark", "link": "https://hai.stanford.edu/ai-index"},
        {"name": "KfW Reporting Portal — Employees 2025", "date": "2025", "kind": "Official KfW", "link": "https://www.kfw.de/About-KfW/Reporting-Portal/Berichterstattung-2025_EN/Mitarbeiterinnen-und-Mitarbeiter/"},
        {"name": "KfW Careers Portal (Labor Demand)", "date": "Live", "kind": "Official KfW", "link": "https://jobs.kfw.de/index.php?ac=search_result&search_criterion_channel[]=12&restoreLastSearch=1&language=2"},
    ],
    "sourceTaxonomy": {
        "scientificDatabases": [
            {"name": "Google Scholar", "link": "https://scholar.google.com/"},
            {"name": "ScienceDirect", "link": "https://www.sciencedirect.com/"},
            {"name": "ScienceOpen", "link": "https://www.scienceopen.com/"},
            {"name": "JSTOR", "link": "https://www.jstor.org/"},
            {"name": "ResearchGate", "link": "https://www.researchgate.net/"},
        ],
        "dataRepositories": [
            {"name": "IEEE DataPort", "link": "https://ieee-dataport.org/"},
            {"name": "MPG RDM Repositories", "link": "https://rdm.mpdl.mpg.de/after-research/repositories/"},
        ],
    },
}

# ---------------------------------------------------------------------------
# 2. Department & Task Definitions (exact sum = 9,000 employees)
#    Explicitly stores R = Regulation Factor (1.0 = no regulation, 0.0 = AI forbidden)
# ---------------------------------------------------------------------------
DEPARTMENTS: List[Dict[str, Any]] = [
    {
        "id": "OPERATIONS",
        "name": "Operations & Loan Processing",
        "short": "Operations",
        "color": "#003B73",
        "headcount": 1950,
        "adoption_multiplier": 1.12,
        "ccaf_ref_pct": 78,
        "default_reg_profile": "High",
        "description": "Domestic promotional loans, grant administration, disbursement, and collateral servicing.",
        "tasks": [
            {"id": "OPS_1", "name": "Loan application intake & doc extraction", "w": 0.28, "a": 0.72, "R": 0.72, "tier": "Limited", "autonomy": "HOTL", "ccaf_uc": 79, "reg_note": "CCAF: Process auto 79%; GDPR PII masking"},
            {"id": "OPS_2", "name": "Eligibility & KfW program rule checks", "w": 0.24, "a": 0.60, "R": 0.55, "tier": "High-Risk", "autonomy": "HITL", "ccaf_uc": 54, "reg_note": "EU AI Act Annex III credit-adjacent; XAI required"},
            {"id": "OPS_3", "name": "Collateral & disbursement administration", "w": 0.22, "a": 0.48, "R": 0.50, "tier": "High-Risk", "autonomy": "HITL", "ccaf_uc": 47, "reg_note": "MaRisk four-eyes principle (Vier-Augen-Prinzip)"},
            {"id": "OPS_4", "name": "Applicant & partner bank status inquiries", "w": 0.16, "a": 0.65, "R": 0.78, "tier": "Limited", "autonomy": "HOTL", "ccaf_uc": 73, "reg_note": "Fouarge et al. (2025): -10% handling time via AI coaching"},
            {"id": "OPS_5", "name": "Complex exceptions & manual escalations", "w": 0.10, "a": 0.25, "R": 0.38, "tier": "High-Risk", "autonomy": "Support", "ccaf_uc": 28, "reg_note": "Mandatory human judgment & override authority"},
        ],
    },
    {
        "id": "IT",
        "name": "IT & Digital Technology",
        "short": "IT",
        "color": "#0070B8",
        "headcount": 1450,
        "adoption_multiplier": 1.22,
        "ccaf_ref_pct": 72,
        "default_reg_profile": "Moderate",
        "description": "Core banking platforms, cloud infrastructure, data/AI engineering, and cybersecurity.",
        "tasks": [
            {"id": "IT_1", "name": "Software coding, refactoring & unit tests", "w": 0.30, "a": 0.68, "R": 0.80, "tier": "Minimal", "autonomy": "HOTL", "ccaf_uc": 75, "reg_note": "CCAF #1 mature (42% full); AI-code cyber review"},
            {"id": "IT_2", "name": "Incident triage, logs & L1/L2 ops", "w": 0.22, "a": 0.62, "R": 0.76, "tier": "Minimal", "autonomy": "HOTL", "ccaf_uc": 69, "reg_note": "DORA operational resilience change controls"},
            {"id": "IT_3", "name": "Technical documentation & specs", "w": 0.16, "a": 0.70, "R": 0.85, "tier": "Minimal", "autonomy": "Autonomous", "ccaf_uc": 69, "reg_note": "Internal-only knowledge base; low regulatory friction"},
            {"id": "IT_4", "name": "Cybersecurity & vulnerability analysis", "w": 0.17, "a": 0.52, "R": 0.62, "tier": "Limited", "autonomy": "HITL", "ccaf_uc": 48, "reg_note": "DORA / adversarial AI defense controls"},
            {"id": "IT_5", "name": "Enterprise architecture & vendor alignment", "w": 0.15, "a": 0.22, "R": 0.70, "tier": "Limited", "autonomy": "Support", "ccaf_uc": 35, "reg_note": "3rd-party cloud/FM concentration risk (BIS/FSB)"},
        ],
    },
    {
        "id": "CLIENT_ADVISORY",
        "name": "Client Advisory & Business Units",
        "short": "Client Advisory",
        "color": "#009EE3",
        "headcount": 1180,
        "adoption_multiplier": 0.98,
        "ccaf_ref_pct": 67,
        "default_reg_profile": "Moderate",
        "description": "Domestic SME (Mittelstand), municipal, export & project finance relationship management.",
        "tasks": [
            {"id": "CLI_1", "name": "Client briefings & market research prep", "w": 0.25, "a": 0.66, "R": 0.80, "tier": "Limited", "autonomy": "HOTL", "ccaf_uc": 52, "reg_note": "Citation checks & B2B privacy (Vecchietti 2026)"},
            {"id": "CLI_2", "name": "Financing proposal & term-sheet drafting", "w": 0.22, "a": 0.54, "R": 0.65, "tier": "Limited", "autonomy": "HITL", "ccaf_uc": 40, "reg_note": "Moharrak & Mogaji (2025): compliance review gate"},
            {"id": "CLI_3", "name": "CRM logging, call notes & follow-ups", "w": 0.18, "a": 0.72, "R": 0.75, "tier": "Limited", "autonomy": "HOTL", "ccaf_uc": 67, "reg_note": "GDPR minimization; sovereign data handling"},
            {"id": "CLI_4", "name": "Live relationship negotiations & advisory", "w": 0.25, "a": 0.16, "R": 0.55, "tier": "Limited", "autonomy": "Support", "ccaf_uc": 28, "reg_note": "High human trust & Mittelstand fiduciary role"},
            {"id": "CLI_5", "name": "Portfolio monitoring & covenant tracking", "w": 0.10, "a": 0.58, "R": 0.68, "tier": "Limited", "autonomy": "HITL", "ccaf_uc": 47, "reg_note": "RM validation of automated early warnings"},
        ],
    },
    {
        "id": "RISK",
        "name": "Risk Management & Credit",
        "short": "Risk Mgmt",
        "color": "#1E5AA8",
        "headcount": 920,
        "adoption_multiplier": 0.92,
        "ccaf_ref_pct": 54,
        "default_reg_profile": "Very High",
        "description": "Credit underwriting, market/liquidity/ESG risk, model validation, and CRR/MaRisk oversight.",
        "tasks": [
            {"id": "RSK_1", "name": "Credit file summarization & spreading", "w": 0.28, "a": 0.64, "R": 0.58, "tier": "High-Risk", "autonomy": "HITL", "ccaf_uc": 54, "reg_note": "MaRisk documentation & audit trail"},
            {"id": "RSK_2", "name": "Credit scoring & rating model execution", "w": 0.22, "a": 0.46, "R": 0.32, "tier": "High-Risk", "autonomy": "HITL", "ccaf_uc": 54, "reg_note": "EU AI Act Annex III; Novelli et al. scenario risk"},
            {"id": "RSK_3", "name": "Stress testing & scenario analysis", "w": 0.20, "a": 0.52, "R": 0.52, "tier": "High-Risk", "autonomy": "HITL", "ccaf_uc": 39, "reg_note": "Model governance & reproducibility"},
            {"id": "RSK_4", "name": "Early-warning & counterparty news checks", "w": 0.15, "a": 0.66, "R": 0.74, "tier": "Limited", "autonomy": "HOTL", "ccaf_uc": 57, "reg_note": "CCAF: Fraud/anomaly monitoring 57%"},
            {"id": "RSK_5", "name": "Risk committee sign-off & vote memos", "w": 0.15, "a": 0.24, "R": 0.28, "tier": "High-Risk", "autonomy": "Support", "ccaf_uc": 25, "reg_note": "Statutory human oversight & sign-off"},
        ],
    },
    {
        "id": "FINANCE",
        "name": "Finance & Accounting",
        "short": "Finance",
        "color": "#0F766E",
        "headcount": 780,
        "adoption_multiplier": 0.86,
        "ccaf_ref_pct": 37,
        "default_reg_profile": "High",
        "description": "Treasury, capital markets funding ops, IFRS/HGB reporting, general ledger, and ALM.",
        "tasks": [
            {"id": "FIN_1", "name": "Invoice, reconciliation & GL postings", "w": 0.27, "a": 0.74, "R": 0.72, "tier": "Limited", "autonomy": "HOTL", "ccaf_uc": 79, "reg_note": "Internal control (IKS) & audit log"},
            {"id": "FIN_2", "name": "IFRS / HGB close & financial reporting", "w": 0.24, "a": 0.52, "R": 0.48, "tier": "High-Risk", "autonomy": "HITL", "ccaf_uc": 37, "reg_note": "Statutory auditability & external attestation"},
            {"id": "FIN_3", "name": "Treasury & funding cash-flow forecasting", "w": 0.19, "a": 0.56, "R": 0.60, "tier": "Limited", "autonomy": "HITL", "ccaf_uc": 23, "reg_note": "CCAF: Treasury & ALM 23%"},
            {"id": "FIN_4", "name": "Regulatory COREP / FINREP submissions", "w": 0.16, "a": 0.48, "R": 0.38, "tier": "High-Risk", "autonomy": "HITL", "ccaf_uc": 22, "reg_note": "BaFin/Bundesbank accuracy & sign-off"},
            {"id": "FIN_5", "name": "Investor relations & board commentary", "w": 0.14, "a": 0.44, "R": 0.66, "tier": "Limited", "autonomy": "Support", "ccaf_uc": 37, "reg_note": "Capital markets disclosure review"},
        ],
    },
    {
        "id": "COMPLIANCE",
        "name": "Compliance, AML & Legal",
        "short": "Compliance",
        "color": "#B45309",
        "headcount": 640,
        "adoption_multiplier": 0.82,
        "ccaf_ref_pct": 43,
        "default_reg_profile": "Very High",
        "description": "KYC/AML, sanctions screening, BaFin/MaRisk compliance, EU AI Act governance, and legal counsel.",
        "tasks": [
            {"id": "CMP_1", "name": "KYC/AML alerts & sanctions screening", "w": 0.26, "a": 0.60, "R": 0.44, "tier": "High-Risk", "autonomy": "HITL", "ccaf_uc": 52, "reg_note": "CCAF: AML/KYC 52%; GwG/AMLA validation"},
            {"id": "CMP_2", "name": "Regulatory horizon scanning & mapping", "w": 0.20, "a": 0.66, "R": 0.62, "tier": "Limited", "autonomy": "HOTL", "ccaf_uc": 41, "reg_note": "CCAF: Reg compliance 41%; legal citation check"},
            {"id": "CMP_3", "name": "Contract review & legal clause drafting", "w": 0.22, "a": 0.56, "R": 0.50, "tier": "High-Risk", "autonomy": "HITL", "ccaf_uc": 43, "reg_note": "Attorney liability & confidentiality rules"},
            {"id": "CMP_4", "name": "Policy Q&A & internal guidance notes", "w": 0.16, "a": 0.62, "R": 0.66, "tier": "Limited", "autonomy": "HOTL", "ccaf_uc": 69, "reg_note": "Approved RAG knowledge base only"},
            {"id": "CMP_5", "name": "BaFin investigations & SAR decisions", "w": 0.16, "a": 0.18, "R": 0.20, "tier": "High-Risk", "autonomy": "Support", "ccaf_uc": 11, "reg_note": "Near-prohibited automation: non-delegable sign-off"},
        ],
    },
    {
        "id": "PROCUREMENT_SERVICES",
        "name": "Procurement & Corporate Services",
        "short": "Procurement",
        "color": "#475569",
        "headcount": 580,
        "adoption_multiplier": 0.96,
        "ccaf_ref_pct": 55,
        "default_reg_profile": "Low-Moderate",
        "description": "Strategic sourcing, vendor management, tendering, facilities, and corporate services.",
        "tasks": [
            {"id": "PRC_1", "name": "RFP drafting & vendor bid comparisons", "w": 0.26, "a": 0.66, "R": 0.72, "tier": "Limited", "autonomy": "HOTL", "ccaf_uc": 69, "reg_note": "Public procurement law (VgV/GWB) fairness"},
            {"id": "PRC_2", "name": "PO processing & supplier invoice checks", "w": 0.24, "a": 0.76, "R": 0.82, "tier": "Minimal", "autonomy": "Autonomous", "ccaf_uc": 79, "reg_note": "High permissible automation; dual threshold"},
            {"id": "PRC_3", "name": "Contract & SLA renewal tracking", "w": 0.18, "a": 0.64, "R": 0.78, "tier": "Minimal", "autonomy": "HOTL", "ccaf_uc": 69, "reg_note": "Standard vendor governance"},
            {"id": "PRC_4", "name": "Third-party risk & DORA questionnaires", "w": 0.14, "a": 0.54, "R": 0.58, "tier": "Limited", "autonomy": "HITL", "ccaf_uc": 41, "reg_note": "BAIT/DORA & 3rd-party concentration checks"},
            {"id": "PRC_5", "name": "Facilities, logistics & onsite ops", "w": 0.18, "a": 0.18, "R": 0.85, "tier": "Minimal", "autonomy": "Support", "ccaf_uc": 18, "reg_note": "Physical onsite work limits a (not R)"},
        ],
    },
    {
        "id": "CONTROLLING",
        "name": "Controlling & FP&A",
        "short": "Controlling",
        "color": "#0284C7",
        "headcount": 520,
        "adoption_multiplier": 1.04,
        "ccaf_ref_pct": 75,
        "default_reg_profile": "Moderate",
        "description": "Cost controlling, budgeting/forecasting, KPI dashboards, and St. Gallen AI management control.",
        "tasks": [
            {"id": "CTL_1", "name": "Data consolidation & variance checks", "w": 0.28, "a": 0.72, "R": 0.80, "tier": "Minimal", "autonomy": "HOTL", "ccaf_uc": 75, "reg_note": "CCAF: Data viz 75% (77% Trad FI)"},
            {"id": "CTL_2", "name": "Monthly MIS decks & KPI commentary", "w": 0.24, "a": 0.66, "R": 0.78, "tier": "Minimal", "autonomy": "HOTL", "ccaf_uc": 75, "reg_note": "Sentinella et al. (2023): AI MCS governance"},
            {"id": "CTL_3", "name": "Budgeting, planning & driver modeling", "w": 0.22, "a": 0.58, "R": 0.72, "tier": "Limited", "autonomy": "HITL", "ccaf_uc": 37, "reg_note": "Assumption transparency for board review"},
            {"id": "CTL_4", "name": "Cost allocation & chargeback analysis", "w": 0.14, "a": 0.64, "R": 0.76, "tier": "Minimal", "autonomy": "HOTL", "ccaf_uc": 69, "reg_note": "Internal data lineage controls"},
            {"id": "CTL_5", "name": "Business partner challenge meetings", "w": 0.12, "a": 0.22, "R": 0.80, "tier": "Minimal", "autonomy": "Support", "ccaf_uc": 20, "reg_note": "Human judgment & negotiation"},
        ],
    },
    {
        "id": "HR",
        "name": "Human Resources",
        "short": "HR",
        "color": "#7C3AED",
        "headcount": 440,
        "adoption_multiplier": 0.84,
        "ccaf_ref_pct": 45,
        "default_reg_profile": "High",
        "description": "Recruiting & CV screening, learning/reskilling, payroll, and works council relations.",
        "tasks": [
            {"id": "HR_1", "name": "CV screening, JDs & interview scheduling", "w": 0.24, "a": 0.60, "R": 0.40, "tier": "High-Risk", "autonomy": "HITL", "ccaf_uc": 45, "reg_note": "EU AI Act Annex III employment (worked example: a=60%, R=0.40)"},
            {"id": "HR_2", "name": "Employee self-service & policy inquiries", "w": 0.22, "a": 0.72, "R": 0.74, "tier": "Limited", "autonomy": "HOTL", "ccaf_uc": 73, "reg_note": "Works council notice & transparency"},
            {"id": "HR_3", "name": "Targeted reskilling & skill-gap mapping", "w": 0.20, "a": 0.68, "R": 0.72, "tier": "Limited", "autonomy": "HITL", "ccaf_uc": 45, "reg_note": "Vyas (2026) & Muehlemann (2024): +14% apprenticeships"},
            {"id": "HR_4", "name": "Payroll, benefits & HR admin workflows", "w": 0.16, "a": 0.56, "R": 0.56, "tier": "Limited", "autonomy": "HITL", "ccaf_uc": 45, "reg_note": "GDPR sensitivity for employee personal data"},
            {"id": "HR_5", "name": "Performance, mediation & works council", "w": 0.18, "a": 0.16, "R": 0.22, "tier": "High-Risk", "autonomy": "Support", "ccaf_uc": 15, "reg_note": "Mitbestimmung (§87 BetrVG) strict human role"},
        ],
    },
    {
        "id": "STRATEGY",
        "name": "Strategy & Sustainability",
        "short": "Strategy",
        "color": "#059669",
        "headcount": 310,
        "adoption_multiplier": 0.96,
        "ccaf_ref_pct": 49,
        "default_reg_profile": "Low-Moderate",
        "description": "Corporate strategy, ESG/green transition policy, innovation lab, and executive staff.",
        "tasks": [
            {"id": "STR_1", "name": "Market, peer & policy desk research", "w": 0.26, "a": 0.74, "R": 0.84, "tier": "Minimal", "autonomy": "HOTL", "ccaf_uc": 52, "reg_note": "Minimal restriction; fact-check citations"},
            {"id": "STR_2", "name": "Executive slides, briefs & drafting", "w": 0.24, "a": 0.64, "R": 0.82, "tier": "Minimal", "autonomy": "HOTL", "ccaf_uc": 69, "reg_note": "Confidentiality classification check"},
            {"id": "STR_3", "name": "ESG / climate risk & CSRD synthesis", "w": 0.20, "a": 0.54, "R": 0.62, "tier": "Limited", "autonomy": "HITL", "ccaf_uc": 12, "reg_note": "CCAF lowest use case (12%); CSRD auditability"},
            {"id": "STR_4", "name": "Strategic portfolio & scenario modeling", "w": 0.16, "a": 0.46, "R": 0.76, "tier": "Minimal", "autonomy": "Support", "ccaf_uc": 40, "reg_note": "Executive judgment on trade-offs"},
            {"id": "STR_5", "name": "Board & political stakeholder alignment", "w": 0.14, "a": 0.18, "R": 0.74, "tier": "Minimal", "autonomy": "Support", "ccaf_uc": 15, "reg_note": "Human diplomacy & accountability"},
        ],
    },
    {
        "id": "INTERNAL_AUDIT",
        "name": "Internal Audit",
        "short": "Internal Audit",
        "color": "#DC2626",
        "headcount": 230,
        "adoption_multiplier": 0.80,
        "ccaf_ref_pct": 33,
        "default_reg_profile": "Very High",
        "description": "Independent third line of defense covering credit, IT, compliance, and AI audits.",
        "tasks": [
            {"id": "AUD_1", "name": "Evidence sampling & anomaly detection", "w": 0.28, "a": 0.64, "R": 0.64, "tier": "Limited", "autonomy": "HITL", "ccaf_uc": 57, "reg_note": "Reproducibility & audit working papers"},
            {"id": "AUD_2", "name": "Workpaper & test-script summarization", "w": 0.22, "a": 0.62, "R": 0.70, "tier": "Limited", "autonomy": "HOTL", "ccaf_uc": 69, "reg_note": "Strict data isolation (read-only)"},
            {"id": "AUD_3", "name": "Audit findings & remediation tracking", "w": 0.20, "a": 0.56, "R": 0.62, "tier": "Limited", "autonomy": "HITL", "ccaf_uc": 41, "reg_note": "Independent auditor review required"},
            {"id": "AUD_4", "name": "Control design walkthroughs & interviews", "w": 0.16, "a": 0.22, "R": 0.56, "tier": "Limited", "autonomy": "Support", "ccaf_uc": 24, "reg_note": "Human professional skepticism"},
            {"id": "AUD_5", "name": "Formal audit opinion & BaFin reporting", "w": 0.14, "a": 0.16, "R": 0.26, "tier": "High-Risk", "autonomy": "Support", "ccaf_uc": 14, "reg_note": "Non-delegable statutory audit opinion"},
        ],
    },
]

LOCATIONS = [
    ("Frankfurt am Main", 0.52),
    ("Berlin", 0.22),
    ("Bonn", 0.16),
    ("Cologne", 0.07),
    ("International", 0.03),
]

BANDS = [
    ("Junior / Analyst", 0.18, 0.05),       # Nurski & Ruer (2024): younger/less-exp workers gain more
    ("Specialist", 0.34, 0.02),
    ("Senior Specialist", 0.27, 0.00),
    ("Team Lead / Manager", 0.15, -0.04),
    ("Director / Executive", 0.06, -0.07),
]

# CCAF (2026) Fig. 3.3 Traditional FIs workforce preparedness distribution
PREP_TIERS = [
    (0, "Highly Prepared", 0.04, 1.22, 1.40),
    (1, "Moderately Prepared", 0.41, 0.99, 1.21),
    (2, "Limited Preparedness", 0.47, 0.76, 0.98),
    (3, "Not Prepared", 0.08, 0.55, 0.75),
]

assert sum(d["headcount"] for d in DEPARTMENTS) == TOTAL_EMPLOYEES
for d in DEPARTMENTS:
    assert abs(sum(t["w"] for t in d["tasks"]) - 1.0) < 1e-9, f"{d['id']} task shares must sum to 1.0"


def weighted_choice(rng: random.Random, items: List[tuple], weight_idx: int = 1) -> tuple:
    u = rng.random()
    acc = 0.0
    for item in items:
        acc += item[weight_idx]
        if u <= acc:
            return item
    return items[-1]


def clip(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))


def main() -> None:
    rng = random.Random(SEED)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Departments CSV
    with (OUT_DIR / "kfw_departments.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["dept_id", "dept_name", "short_name", "headcount", "adoption_multiplier", "ccaf_ref_adoption_pct", "reg_profile", "description"])
        for d in DEPARTMENTS:
            w.writerow([d["id"], d["name"], d["short"], d["headcount"], d["adoption_multiplier"], d["ccaf_ref_pct"], d["default_reg_profile"], d["description"]])

    # 2. Task Catalog CSV (with explicit Regulation Factor R: 1=free, 0=forbidden)
    with (OUT_DIR / "kfw_task_catalog.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["dept_id", "task_id", "task_name", "task_share_w", "automation_rate_a", "regulation_factor_R", "eu_ai_act_tier", "ccaf_autonomy", "ccaf_usecase_pct", "reg_note"])
        for d in DEPARTMENTS:
            for t in d["tasks"]:
                w.writerow([d["id"], t["id"], t["name"], t["w"], t["a"], t["R"], t["tier"], t["autonomy"], t["ccaf_uc"], t["reg_note"]])

    # 3. Employees CSV + Compact JS Bundle (time-savings centered, no money column clutter)
    emp_compact_rows: List[List[Any]] = []
    loc_names = [x[0] for x in LOCATIONS]
    band_names = [x[0] for x in BANDS]
    prep_names = [x[1] for x in PREP_TIERS]
    emp_seq = 1
    prep_counts = [0, 0, 0, 0]

    with (OUT_DIR / "kfw_employees_9000.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow([
            "employee_id", "dept_id", "dept_name", "location", "role_band",
            "fte", "annual_hours", "hours_per_week",
            "prep_tier", "digital_readiness_q", "effective_adoption_alpha",
            "w1", "w2", "w3", "w4", "w5",
            "a1", "a2", "a3", "a4", "a5",
            "weighted_a", "weighted_R", "time_saved_g", "efficiency_gain_p", "hours_saved_yr", "hours_saved_wk",
        ])

        for d_idx, d in enumerate(DEPARTMENTS):
            tasks = d["tasks"]
            for _ in range(d["headcount"]):
                emp_id = f"KFW-{emp_seq:05d}"
                emp_seq += 1

                loc = weighted_choice(rng, LOCATIONS)[0]
                l_idx = loc_names.index(loc)
                band_name, _, prep_bias = weighted_choice(rng, BANDS)
                b_idx = band_names.index(band_name)

                p_idx, p_name, _, q_lo, q_hi = weighted_choice(rng, PREP_TIERS, weight_idx=2)
                prep_counts[p_idx] += 1
                digital_readiness = round(clip(rng.uniform(q_lo, q_hi) + prep_bias, 0.55, 1.45), 3)

                # Part-time share calibrated to official KfW 2025 Reporting Portal: 27.1% part-time (72.9% full-time)
                u_fte = rng.random()
                if u_fte < 0.729:
                    fte = 1.0
                elif u_fte < 0.840:
                    fte = 0.8
                elif u_fte < 0.925:
                    fte = 0.75
                elif u_fte < 0.975:
                    fte = 0.6
                else:
                    fte = 0.5
                annual_hours = round(fte * HOURS_PER_FTE, 1)
                hrs_per_wk = round(annual_hours / 52.0, 2)

                w_raw = [max(0.02, t["w"] * rng.gauss(1.0, 0.14)) for t in tasks]
                w_sum = sum(w_raw)
                w_i = [round(x / w_sum, 4) for x in w_raw]
                w_i[-1] = round(1.0 - sum(w_i[:-1]), 4)

                a_i = [round(clip(t["a"] + rng.gauss(0.0, 0.055), 0.02, 0.95), 4) for t in tasks]
                R_i = [t["R"] for t in tasks]

                alpha_i = clip(BASE_ADOPTION * d["adoption_multiplier"] * digital_readiness, 0.0, 1.0)
                weighted_a = sum(w * a for w, a in zip(w_i, a_i))
                weighted_R = sum(w * R for w, R in zip(w_i, R_i))
                # Core 4-factor product: a × w × R × α
                g_i = sum(a * w * R * alpha_i for a, w, R in zip(a_i, w_i, R_i))
                p_i = g_i / (1.0 - g_i) if g_i < 0.99 else 0.0
                hrs_saved_yr = annual_hours * g_i
                hrs_saved_wk = hrs_saved_yr / 52.0

                writer.writerow([
                    emp_id, d["id"], d["short"], loc, band_name,
                    fte, annual_hours, hrs_per_wk,
                    p_name, digital_readiness, round(alpha_i, 4),
                    *w_i, *a_i,
                    round(weighted_a, 4), round(weighted_R, 4),
                    round(g_i, 4), round(p_i, 4), round(hrs_saved_yr, 1), round(hrs_saved_wk, 2),
                ])

                # Compact row (no money!): [idNum, deptIdx, locIdx, bandIdx, fte, readinessQ, w1..w5_e4, a1..a5_e3, prepIdx]
                emp_compact_rows.append([
                    emp_seq - 1, d_idx, l_idx, b_idx,
                    round(fte, 2), round(digital_readiness, 3),
                    *[round(w * 10000) for w in w_i],
                    *[round(a * 1000) for a in a_i],
                    p_idx,
                ])

    bundle = {
        "meta": {
            "bank": "KfW Bankengruppe",
            "datasetType": "Time-Savings & Efficiency Synthetic Dataset (N = 9,000)",
            "formula": "G_i = Σ (a_{i,k} × w_{i,k} × R_{d,k} × α_i)",
            "regDefinition": "R = 1.0 (no regulation) to R = 0.0 (AI forbidden)",
            "seed": SEED,
            "totalEmployees": TOTAL_EMPLOYEES,
            "hoursPerFte": HOURS_PER_FTE,
            "baseAdoptionRate": BASE_ADOPTION,
            "generatedAt": "2026-12-22",
        },
        "locations": loc_names,
        "bands": band_names,
        "prepTiers": prep_names,
        "prepCounts": prep_counts,
        "departments": DEPARTMENTS,
        "evidence": EVIDENCE,
        "rowSchema": [
            "idNum", "deptIdx", "locIdx", "bandIdx", "fte", "readinessQ",
            "w1_e4", "w2_e4", "w3_e4", "w4_e4", "w5_e4",
            "a1_e3", "a2_e3", "a3_e3", "a4_e3", "a5_e3", "prepIdx",
        ],
        "employees": emp_compact_rows,
    }

    js_path = OUT_DIR / "kfw_model_data.js"
    with js_path.open("w", encoding="utf-8") as f:
        f.write("// Auto-generated by generate_data.py — Time Savings & Efficiency Model (N=9,000)\n")
        f.write("window.KFW_DATA = ")
        json.dump(bundle, f, separators=(",", ":"))
        f.write(";\n")

    print(f"Generated {len(emp_compact_rows)} employees across {len(DEPARTMENTS)} departments.")
    print("Formula: Time Saved = a × w × R × α  (R=1 no reg, R=0 forbidden)")
    print(f"  Browser Data JS: {js_path} ({js_path.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
