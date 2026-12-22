/* KfW Bank — AI Time-Savings & Efficiency Mathematical Model (N = 9,000)
   Core 4-factor multiplication: G_i = Σ (a_{i,k} × w_{i,k} × R_{d,k} × α_i)
   Where R = 1.0 (no regulation) to R = 0.0 (AI forbidden) */
(() => {
  "use strict";

  const DATA = window.KFW_DATA;
  if (!DATA || !Array.isArray(DATA.employees)) {
    document.body.innerHTML = "<p style='padding:2rem;font-family:sans-serif'>Dataset missing. Run <code>python3 generate_data.py</code> first.</p>";
    return;
  }

  const HOURS_PER_FTE = DATA.meta.hoursPerFte || 1720;
  const DEPTS = DATA.departments;
  const LOCS = DATA.locations;
  const BANDS = DATA.bands;
  const PREP_SHORT = ["High", "Moderate", "Limited", "None"];
  const PREP_COLORS = ["#059669", "#0070B8", "#D97706", "#DC2626"];
  const EVIDENCE = DATA.evidence || null;
  const EMP_RAW = DATA.employees;
  const N_EMP = EMP_RAW.length;

  const cloneBaseTasks = () => DEPTS.map((d) => d.tasks.map((t) => ({ ...t })));

  // Global state (no money variables — pure time savings & efficiency!)
  const state = {
    mode: "pure",            // "pure" | "adjusted"
    preset: "base",          // "conservative" | "base" | "ambitious" | "theoretical" | "forbidden" | "custom"
    deptFilter: "ALL",
    selectedTaskDept: "HR",  // defaults to HR so CV Screening is front & center!
    calcTask: { dept: "HR", k: 0 }, // defaults to HR CV Screening (a=60%, w=24%, R=0.40)
    activeTab: "overview",
    adoption: 0.45,          // KfW AI adoption factor α_bank [0..1]
    regDeltaPP: 0,           // shift on R in percentage points (-100..+100)
    autoDeltaPP: 0,          // shift on a in percentage points (-30..+30)
    mixMode: "baseline",
    qaOverhead: 0.14,        // γ human verification tax (optional Real-World QA mode)
    realization: 0.85,       // ρ usable time capture (optional Real-World QA mode)
    reskillLift: 0.0,        // Vyas (2026) & Fouarge et al. (2025) readiness lift
    tasks: cloneBaseTasks(),
    scMax: 0.80,
    scT0: 2027.8,
    scK: 1.2,
    empSearch: "",
    empSort: "g_desc",
    empPage: 1,
    empPageSize: 25,
    mcResults: null,
  };

  let lastResults = null;
  let scatterHitPoints = [];

  const PRESETS = {
    conservative: { label: "Conservative (Stricter R)", adoption: 0.30, autoDeltaPP: -5, regDeltaPP: -10, qaOverhead: 0.18, realization: 0.78, reskillLift: 0.0 },
    base:         { label: "CCAF Trad-FI Base (45%)",   adoption: 0.45, autoDeltaPP: 0,  regDeltaPP: 0,   qaOverhead: 0.14, realization: 0.85, reskillLift: 0.0 },
    ambitious:    { label: "AI-Mature / Ambitious (74%)",adoption: 0.74, autoDeltaPP: 8,  regDeltaPP: 8,   qaOverhead: 0.08, realization: 0.92, reskillLift: 0.6 },
    theoretical:  { label: "No Regulation (R=1, α=1)",  adoption: 1.00, autoDeltaPP: 0,  regDeltaPP: 100, qaOverhead: 0.00, realization: 1.00, reskillLift: 1.0 },
    forbidden:    { label: "AI Forbidden (R = 0)",      adoption: 0.45, autoDeltaPP: 0,  regDeltaPP: -100,qaOverhead: 0.00, realization: 1.00, reskillLift: 0.0 },
  };

  const clip = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
  const fmtPct = (x, dec = 1) => `${(x * 100).toFixed(dec)}%`;
  const fmtSignedPct = (x, dec = 1) => `${x >= 0 ? "+" : "−"}${(Math.abs(x) * 100).toFixed(dec)}%`;
  const fmtPP = (x, dec = 1) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(dec)} pp`;
  const fmtInt = (x) => Math.round(x).toLocaleString("en-US");
  const fmtNum = (x, dec = 1) => x.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const fmtHrsM = (hrs) => `${(hrs / 1e6).toFixed(2)}M hrs`;
  const $ = (id) => document.getElementById(id);

  const tooltipEl = $("chart-tooltip");
  function showTip(evt, html) {
    tooltipEl.innerHTML = html;
    tooltipEl.classList.add("visible");
    const pad = 14;
    let x = evt.clientX, y = evt.clientY - 10;
    const tw = tooltipEl.offsetWidth || 180;
    if (x < tw / 2 + pad) x = tw / 2 + pad;
    if (x > window.innerWidth - tw / 2 - pad) x = window.innerWidth - tw / 2 - pad;
    if (y < 90) y = evt.clientY + 120;
    tooltipEl.style.left = `${x}px`;
    tooltipEl.style.top = `${y}px`;
  }
  function hideTip() { tooltipEl.classList.remove("visible"); }

  function applyMixWeights(rawW, baseTaskA, mixMode) {
    if (mixMode === "baseline") {
      const s = rawW[0] + rawW[1] + rawW[2] + rawW[3] + rawW[4];
      return rawW.map((x) => x / s);
    }
    const adj = new Array(5);
    let s = 0;
    for (let k = 0; k < 5; k++) {
      const a = baseTaskA[k];
      let mult = 1;
      if (mixMode === "routine") mult = a >= 0.58 ? 1.25 : 0.80;
      else if (mixMode === "judgment") mult = a <= 0.45 ? 1.35 : 0.86;
      else if (mixMode === "rebalanced") mult = a < 0.50 ? 1.18 : 0.90;
      adj[k] = Math.max(0.01, rawW[k] * mult);
      s += adj[k];
    }
    for (let k = 0; k < 5; k++) adj[k] /= s;
    return adj;
  }

  // ---------------- CORE 9,000-EMPLOYEE TIME-SAVINGS ENGINE ----------------
  // Exact row schema: [idNum, deptIdx, locIdx, bandIdx, fte, readinessQ, w1..w5_e4, a1..a5_e3, prepIdx]
  function runSimulation(override = null) {
    const t0 = performance.now();

    const adoptionBank = override?.adoption ?? state.adoption;
    const regDelta = (override?.regDeltaPP ?? state.regDeltaPP) / 100;
    const autoDelta = (override?.autoDeltaPP ?? state.autoDeltaPP) / 100;
    const mixMode = override?.mixMode ?? state.mixMode;
    const deptFilter = override?.deptFilter ?? state.deptFilter;
    const isAdjusted = (override?.mode ?? state.mode) === "adjusted";
    const qa = isAdjusted ? (override?.qaOverhead ?? state.qaOverhead) : 0;
    const rho = isAdjusted ? (override?.realization ?? state.realization) : 1;
    const reskill = isAdjusted ? (override?.reskillLift ?? state.reskillLift) : 0;
    const adjMult = (1 - qa) * rho;

    const deptTaskAOffset = DEPTS.map((d, dIdx) => d.tasks.map((t, k) => state.tasks[dIdx][k].a - t.a));
    const deptTaskWScale  = DEPTS.map((d, dIdx) => d.tasks.map((t, k) => (t.w > 0 ? state.tasks[dIdx][k].w / t.w : 1)));
    const deptTaskREff    = DEPTS.map((d, dIdx) => state.tasks[dIdx].map((t) => clip(t.R + regDelta, 0, 1)));
    const deptBaseA       = DEPTS.map((d, dIdx) => state.tasks[dIdx].map((t) => t.a));

    const deptAgg = DEPTS.map((d) => ({
      id: d.id, name: d.name, short: d.short, color: d.color,
      n: 0, fte: 0, hours: 0,
      theoH: 0, regH: 0, adoptH: 0, netH: 0,
      sumA_H: 0, sumR_H: 0, sumAlpha_H: 0,
      tasks: [0, 1, 2, 3, 4].map(() => ({ wH: 0, theoH: 0, regH: 0, adoptH: 0, netH: 0 })),
    }));
    const locAgg = LOCS.map((name) => ({ name, n: 0, hours: 0, fte: 0, netH: 0 }));
    const bandAgg = BANDS.map((name) => ({ name, n: 0, hours: 0, fte: 0, netH: 0, sumAlpha: 0 }));

    let totalN = 0, totalFte = 0, totalHours = 0;
    let theoHours = 0, regHours = 0, adoptHours = 0, netHours = 0;
    let sumA_H = 0, sumR_H = 0, sumAlpha_H = 0;
    let sensA = 0, sensR = 0, sensAlpha = 0;

    const recordRows = !override;
    const empRecords = recordRows ? [] : null;
    const gValues = recordRows ? [] : null;

    for (let i = 0; i < N_EMP; i++) {
      const row = EMP_RAW[i];
      const dIdx = row[1];
      const dMeta = DEPTS[dIdx];
      const inFilter = deptFilter === "ALL" || dMeta.id === deptFilter;

      const lIdx = row[2];
      const bIdx = row[3];
      const fte = row[4];
      const qBase = row[5];
      const q = reskill > 0 ? qBase + reskill * Math.max(0, 1.16 - qBase) * 0.75 : qBase;
      const hrs = fte * HOURS_PER_FTE;

      const wScale = deptTaskWScale[dIdx];
      const rawW = [
        row[6] * wScale[0],
        row[7] * wScale[1],
        row[8] * wScale[2],
        row[9] * wScale[3],
        row[10] * wScale[4],
      ];
      const wArr = applyMixWeights(rawW, deptBaseA[dIdx], mixMode);
      const aOff = deptTaskAOffset[dIdx];
      const REff = deptTaskREff[dIdx];
      const prepIdx = row[16] ?? 1;

      const alphaI = clip(adoptionBank * dMeta.adoption_multiplier * q, 0, 1);

      let gTheo = 0, gReg = 0, wA = 0, wR = 0;
      let dSensA = 0, dSensR = 0;
      const da = deptAgg[dIdx];

      for (let k = 0; k < 5; k++) {
        const w = wArr[k];
        const a = clip(row[11 + k] / 1000 + aOff[k] + autoDelta, 0, 0.98);
        const R = REff[k]; // 1.0 = no regulation, 0.0 = AI forbidden

        // Core 4-factor multiplication: a × w × R × α
        const tTheo = a * w;
        const tReg = tTheo * R;
        const tAdopt = tReg * alphaI;
        const tNet = tAdopt * adjMult;

        gTheo += tTheo;
        gReg += tReg;
        wA += tTheo;
        wR += w * R;

        dSensA += w * R * alphaI * adjMult;
        dSensR += w * a * alphaI * adjMult;

        const tk = da.tasks[k];
        tk.wH += w * hrs;
        tk.theoH += tTheo * hrs;
        tk.regH += tReg * hrs;
        tk.adoptH += tAdopt * hrs;
        tk.netH += tNet * hrs;
      }

      const gAdopt = gReg * alphaI;
      const gNet = clip(gAdopt * adjMult, 0, 0.95);
      const savedH = hrs * gNet;

      da.n += 1; da.fte += fte; da.hours += hrs;
      da.theoH += hrs * gTheo; da.regH += hrs * gReg; da.adoptH += hrs * gAdopt; da.netH += savedH;
      da.sumA_H += hrs * wA; da.sumR_H += hrs * wR; da.sumAlpha_H += hrs * alphaI;

      if (!inFilter) continue;

      totalN += 1; totalFte += fte; totalHours += hrs;
      theoHours += hrs * gTheo; regHours += hrs * gReg; adoptHours += hrs * gAdopt; netHours += savedH;
      sumA_H += hrs * wA; sumR_H += hrs * wR; sumAlpha_H += hrs * alphaI;
      sensA += hrs * dSensA;
      sensR += hrs * dSensR;
      if (alphaI < 0.9999 && adoptionBank > 0) {
        sensAlpha += hrs * gReg * dMeta.adoption_multiplier * q * adjMult;
      }

      const la = locAgg[lIdx];
      la.n += 1; la.hours += hrs; la.fte += fte; la.netH += savedH;
      const ba = bandAgg[bIdx];
      ba.n += 1; ba.hours += hrs; ba.fte += fte; ba.netH += savedH; ba.sumAlpha += alphaI * hrs;

      if (recordRows) {
        gValues.push(gNet);
        empRecords.push({
          id: `KFW-${String(row[0]).padStart(5, "0")}`,
          dIdx, dept: dMeta.short, deptId: dMeta.id, color: dMeta.color,
          loc: LOCS[lIdx], band: BANDS[bIdx], prepIdx, prepLabel: PREP_SHORT[prepIdx] || "Mod.",
          fte, hours: hrs, wA, wR, alphaI, g: gNet,
          p: gNet < 0.99 ? gNet / (1 - gNet) : 0,
          savedH, savedWk: savedH / 52,
        });
      }
    }

    const gAvg = totalHours > 0 ? netHours / totalHours : 0;
    const pAvg = gAvg < 0.99 ? gAvg / (1 - gAvg) : 0;
    const theoPct = totalHours > 0 ? theoHours / totalHours : 0;
    const regPct = totalHours > 0 ? regHours / totalHours : 0;
    const adoptPct = totalHours > 0 ? adoptHours / totalHours : 0;
    const avgA = totalHours > 0 ? sumA_H / totalHours : 0;
    const avgR = totalHours > 0 ? sumR_H / totalHours : 0;
    const avgAlpha = totalHours > 0 ? sumAlpha_H / totalHours : 0;
    const naiveProduct = avgA * avgR * avgAlpha * adjMult;

    return {
      elapsedMs: performance.now() - t0,
      totalN, totalFte, totalHours,
      theoPct, regPct, adoptPct, gAvg, pAvg,
      netHours,
      hrsSavedPerEmpWk: totalN > 0 ? (netHours / totalN) / 52 : 0,
      avgNetHrsWk: totalN > 0 ? (totalHours / totalN) / 52 : 0,
      fteEquiv: netHours / HOURS_PER_FTE,
      avgA, avgR, avgAlpha, adjMult, naiveProduct,
      covEffect: gAvg - naiveProduct,
      sensA: totalHours > 0 ? sensA / totalHours : 0,
      sensR: totalHours > 0 ? sensR / totalHours : 0,
      sensAlpha: totalHours > 0 ? sensAlpha / totalHours : 0,
      deptAgg, locAgg, bandAgg, empRecords, gValues, isAdjusted,
    };
  }

  function percentile(sorted, p) {
    if (!sorted.length) return 0;
    const idx = (sorted.length - 1) * p;
    const lo = Math.floor(idx), hi = Math.ceil(idx);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  }

  // ---------------- CONTROL LABELS & KPIs ----------------
  function updateControlLabels(res) {
    $("val-auto").textContent = state.autoDeltaPP === 0 ? "±0 pp" : fmtPP(state.autoDeltaPP, 0);
    $("val-reg").textContent = state.regDeltaPP === 0 ? "±0.00" : `${state.regDeltaPP >= 0 ? "+" : "−"}${Math.abs(state.regDeltaPP / 100).toFixed(2)}`;
    $("val-adoption").textContent = `${Math.round(state.adoption * 100)}%`;
    const mixNames = { baseline: "Baseline", routine: "Routine+", judgment: "Judgment+", rebalanced: "Rebal." };
    $("val-mix").textContent = mixNames[state.mixMode] || "Custom";
    $("val-qa").textContent = `${Math.round(state.qaOverhead * 100)}%`;
    $("val-real").textContent = `${Math.round(state.realization * 100)}%`;
    $("val-reskill").textContent = `${Math.round(state.reskillLift * 100)}%`;

    $("hint-avg-a").textContent = `avg ${fmtPct(res.avgA, 1)}`;
    $("hint-avg-r").textContent = `avg R = ${res.avgR.toFixed(2)}`;

    $("sl-auto").value = state.autoDeltaPP;
    $("sl-reg").value = clip(state.regDeltaPP, -100, 100);
    $("sl-adoption").value = Math.round(state.adoption * 100);
    $("sl-mix").value = state.mixMode;
    $("sl-qa").value = Math.round(state.qaOverhead * 100);
    $("sl-real").value = Math.round(state.realization * 100);
    $("sl-reskill").value = Math.round(state.reskillLift * 100);

    $("adjusted-controls").classList.toggle("hidden", state.mode !== "adjusted");
    $("mode-pure").classList.toggle("active", state.mode === "pure");
    $("mode-adjusted").classList.toggle("active", state.mode === "adjusted");
    document.querySelectorAll(".preset-btn").forEach((b) => b.classList.toggle("active", b.dataset.preset === state.preset));

    $("rail-n").textContent = fmtInt(res.totalN);
    $("rail-fte").textContent = fmtNum(res.totalFte, 1);
    $("rail-hrs").textContent = `${(res.totalHours / 1e6).toFixed(2)}M`;
    $("rail-wk").textContent = `${res.avgNetHrsWk.toFixed(1)} hrs`;
    $("rail-ms").textContent = res.elapsedMs.toFixed(1);
  }

  function renderKPIs(res) {
    $("kpi-g").textContent = fmtPct(res.gAvg, 2);
    $("kpi-g-sub").textContent = `of ${(res.totalHours / 1e6).toFixed(2)}M total working hrs/yr`;
    $("kpi-p").textContent = fmtSignedPct(res.pAvg, 2);
    $("kpi-hrswk").textContent = `${res.hrsSavedPerEmpWk.toFixed(2)} hrs`;
    $("kpi-hrswk-sub").textContent = `of ${res.avgNetHrsWk.toFixed(1)} net hrs/wk avg`;
    $("kpi-hrsyr").textContent = fmtHrsM(res.netHours);
    $("kpi-hrsyr-sub").textContent = `${fmtInt(res.fteEquiv)} FTE time equivalent`;
    $("kpi-reg").textContent = res.avgR.toFixed(2);
    $("kpi-reg-sub").textContent = res.avgR === 0 ? "AI completely forbidden" : res.avgR >= 0.99 ? "No regulatory constraint" : "1.00 = free · 0.00 = forbidden";
  }

  // ---------------- WORKED SINGLE-TASK CALCULATOR (CV SCREENING DEFAULT) ----------------
  function renderWorkedTaskCalculator(res) {
    document.querySelectorAll(".ex-pill").forEach((b) => {
      b.classList.toggle("active", b.dataset.dept === state.calcTask.dept && +b.dataset.k === state.calcTask.k);
    });

    const dIdx = DEPTS.findIndex((d) => d.id === state.calcTask.dept);
    const dMeta = DEPTS[dIdx];
    const da = res.deptAgg[dIdx];
    const task = state.tasks[dIdx][state.calcTask.k];
    const tk = da.tasks[state.calcTask.k];

    const selTask = $("calc-task-select");
    if (selTask) selTask.value = `${dMeta.id}:${state.calcTask.k}`;

    const a = clip(task.a + state.autoDeltaPP / 100, 0, 0.98);
    const w = da.hours > 0 ? tk.wH / da.hours : task.w;
    const R = clip(task.R + state.regDeltaPP / 100, 0, 1);
    const alpha = da.sumAlpha_H / da.hours;
    const adj = res.isAdjusted ? res.adjMult : 1;

    const taskTimeSaved = a * R * alpha * adj;
    const taskEff = taskTimeSaved < 0.99 ? taskTimeSaved / (1 - taskTimeSaved) : 0;
    const totalShareSaved = taskTimeSaved * w;

    $("calc-task-title").textContent = `${dMeta.short} — ${task.name}`;
    $("calc-task-note").textContent = `${task.tier} · ${task.autonomy} · R=${R.toFixed(2)}`;
    $("calc-a").textContent = fmtPct(a, 0);
    $("calc-w").textContent = fmtPct(w, 1);
    $("calc-R").textContent = R.toFixed(2);
    $("calc-alpha").textContent = fmtPct(alpha, 1);
    $("calc-extra-wrap").classList.toggle("hidden", !res.isAdjusted);
    $("calc-adj").textContent = fmtPct(adj, 1);
    $("calc-total").textContent = `${fmtPct(totalShareSaved, 2)} of total ${dMeta.short} time`;
    $("calc-task-eff").innerHTML = `On this task: <strong>−${(taskTimeSaved * 100).toFixed(1)}% time</strong> (<strong>+${(taskEff * 100).toFixed(1)}% eff.</strong>) · vs. −${Math.round(a * 100)}% if R=1 &amp; α=100%`;

    const avgEmpWk = (da.hours / da.n) / 52;
    const taskBeforeWk = avgEmpWk * w;
    const taskAfterWk = taskBeforeWk * (1 - taskTimeSaved);
    const taskUnconWk = taskBeforeWk * (1 - a);

    $("ba-before").style.width = "100%";
    $("ba-after").style.width = `${Math.max(2, (1 - taskTimeSaved) * 100)}%`;
    $("ba-uncon").style.width = `${Math.max(2, (1 - a) * 100)}%`;
    $("ba-before-lbl").textContent = `${taskBeforeWk.toFixed(2)} hrs/wk`;
    $("ba-after-lbl").textContent = `${taskAfterWk.toFixed(2)} hrs/wk (−${(taskBeforeWk - taskAfterWk).toFixed(2)})`;
    $("ba-uncon-lbl").textContent = `${taskUnconWk.toFixed(2)} hrs/wk (−${(taskBeforeWk - taskUnconWk).toFixed(2)})`;
  }

  // ---------------- WATERFALL CHART ----------------
  function renderWaterfall(res) {
    const steps = [
      { label: "Theoretical\n(a × w)", start: 0, end: res.theoPct, val: res.theoPct, color: "#0070B8", kind: "total" },
      { label: "Blocked by\nReg (1 − R)", start: res.regPct, end: res.theoPct, val: res.regPct - res.theoPct, color: "#D97706", kind: "drop" },
      { label: "Permissible\n(a × w × R)", start: 0, end: res.regPct, val: res.regPct, color: "#3B82F6", kind: "total" },
      { label: "Adoption\nGap (1 − α)", start: res.adoptPct, end: res.regPct, val: res.adoptPct - res.regPct, color: "#EF4444", kind: "drop" },
    ];
    if (res.isAdjusted) {
      steps.push({ label: "QA & Capture\nFriction", start: res.gAvg, end: res.adoptPct, val: res.gAvg - res.adoptPct, color: "#8B5CF6", kind: "drop" });
    }
    steps.push({ label: "Realized\nTime Saved", start: 0, end: res.gAvg, val: res.gAvg, color: "#003B73", kind: "final" });

    const W = 540, H = 248, pad = { l: 42, r: 16, t: 28, b: 46 };
    const cw = W - pad.l - pad.r, ch = H - pad.t - pad.b;
    const maxY = Math.max(0.65, Math.ceil((res.theoPct + 0.08) * 10) / 10);
    const y = (v) => pad.t + ch * (1 - v / maxY);
    const slotW = cw / steps.length, barW = Math.min(54, slotW * 0.62);

    let svg = `<svg viewBox="0 0 ${W} ${H}">`;
    for (let i = 0; i <= 4; i++) {
      const gv = (maxY * i) / 4, gy = y(gv);
      svg += `<line x1="${pad.l}" y1="${gy}" x2="${W - pad.r}" y2="${gy}" stroke="#E5ECF4"/>`;
      svg += `<text x="${pad.l - 7}" y="${gy + 4}" text-anchor="end" font-size="10.5" fill="#64748B">${(gv * 100).toFixed(0)}%</text>`;
    }
    steps.forEach((st, idx) => {
      const cx = pad.l + slotW * idx + slotW / 2, bx = cx - barW / 2;
      const yTop = y(Math.max(st.start, st.end)), bh = Math.max(2, y(Math.min(st.start, st.end)) - yTop);
      const valText = st.kind === "drop" ? fmtPP(st.val * 100, 1) : fmtPct(st.val, 1);
      if (idx < steps.length - 1) {
        const nextTop = st.kind === "drop" ? y(st.start) : y(st.end);
        svg += `<line x1="${cx + barW / 2}" y1="${nextTop}" x2="${pad.l + slotW * (idx + 1) + slotW / 2 - barW / 2}" y2="${nextTop}" stroke="#94A3B8" stroke-dasharray="3 3"/>`;
      }
      svg += `<rect class="wf-bar" data-idx="${idx}" x="${bx}" y="${yTop}" width="${barW}" height="${bh}" rx="4" fill="${st.color}" style="cursor:pointer"/>`;
      svg += `<text x="${cx}" y="${yTop - 7}" text-anchor="middle" font-size="11" font-weight="700" fill="${st.kind === "drop" ? "#92400E" : "#0F2942"}">${valText}</text>`;
      st.label.split("\n").forEach((ln, li) => {
        svg += `<text x="${cx}" y="${H - pad.b + 16 + li * 13}" text-anchor="middle" font-size="10.5" fill="#475569">${ln}</text>`;
      });
    });
    svg += `</svg>`;
    const wrap = $("chart-waterfall");
    wrap.innerHTML = svg;
    wrap.querySelectorAll(".wf-bar").forEach((el) => {
      const st = steps[+el.dataset.idx];
      el.addEventListener("mousemove", (e) => {
        const hrs = Math.abs(st.val) * res.totalHours;
        showTip(e, `<strong>${st.label.replace("\n", " ")}</strong>Share of working time: <b>${st.kind === "drop" ? fmtPP(st.val * 100, 2) : fmtPct(st.val, 2)}</b><br/>Hours equiv: ${fmtHrsM(hrs)}/yr<br/>FTE equiv: ${fmtInt(hrs / HOURS_PER_FTE)}`);
      });
      el.addEventListener("mouseleave", hideTip);
    });
  }

  // ---------------- INSIGHTS ----------------
  function renderInsights(res) {
    const sorted = [...res.deptAgg].sort((a, b) => (b.netH / b.hours) - (a.netH / a.hours));
    const top = sorted[0], low = sorted[sorted.length - 1];
    const topPct = top.netH / top.hours, lowPct = low.netH / low.hours;
    const topEff = topPct < 0.99 ? topPct / (1 - topPct) : 0;
    const regDropPP = (res.theoPct - res.regPct) * 100;
    const hrsPer10ppAlpha = res.sensAlpha * 0.10 * res.totalHours;

    const items = [
      { color: "#003B73", title: `Fastest Time Savings: ${top.short} (${fmtPct(topPct, 1)} saved · +${fmtPct(topEff, 1).replace("%", "")}% eff.)`,
        body: `Slowest is ${low.short} (${fmtPct(lowPct, 1)} saved) due to stricter Regulation Factor (avg R = ${(low.sumR_H / low.hours).toFixed(2)}) and human-judgment tasks.` },
      { color: "#D97706", title: `Regulation Removes ${regDropPP.toFixed(1)} pp of Technical Potential`,
        body: `Without regulation (R = 1), ceiling is ${fmtPct(res.theoPct, 1)}; current avg R = ${res.avgR.toFixed(2)} caps permissible savings at ${fmtPct(res.regPct, 1)}.` },
      { color: "#009EE3", title: `Adoption Lever: +10 pp α frees ${fmtHrsM(hrsPer10ppAlpha)}/yr`,
        body: `Equivalent to +${fmtInt(hrsPer10ppAlpha / HOURS_PER_FTE)} FTE of capacity. Fouarge et al. (IZA 18224) observed −10% handling time from AI-augmented training in finance.` },
      { color: "#059669", title: `Low 2.0% Turnover → Reskilling Beats Layoffs`,
        body: `KfW’s official 2025 turnover is 2.0% (27.1% part-time; 9,137 Group staff). BCG (Apr 2026) expects 50–55% of jobs reshaped vs. 10–15% replaced — redirecting ${res.hrsSavedPerEmpWk.toFixed(2)} hrs/emp/wk internally.` },
    ];
    $("insights-list").innerHTML = items.map((it) => `
      <div class="insight-item">
        <span class="insight-dot" style="background:${it.color}"></span>
        <div><strong>${it.title}</strong><p>${it.body}</p></div>
      </div>
    `).join("");
  }

  // ---------------- DEPARTMENT STACKED BARS ----------------
  function renderDeptBars(res) {
    const rows = [...res.deptAgg].sort((a, b) => (b.netH / b.hours) - (a.netH / a.hours));
    const W = 940, rowH = 31, pad = { l: 165, r: 132, t: 14, b: 28 };
    const H = pad.t + pad.b + rows.length * rowH;
    const cw = W - pad.l - pad.r;
    const maxV = Math.max(0.65, ...rows.map((r) => r.theoH / r.hours)) * 1.05;
    const x = (v) => pad.l + cw * (v / maxV);

    let svg = `<svg viewBox="0 0 ${W} ${H}">`;
    for (let i = 0; i <= 5; i++) {
      const gv = (maxV * i) / 5, gx = x(gv);
      svg += `<line x1="${gx}" y1="${pad.t}" x2="${gx}" y2="${H - pad.b}" stroke="#E5ECF4"/>`;
      svg += `<text x="${gx}" y="${H - pad.b + 16}" text-anchor="middle" font-size="10.5" fill="#64748B">${(gv * 100).toFixed(0)}%</text>`;
    }
    rows.forEach((d, idx) => {
      const cy = pad.t + idx * rowH, by = cy + 6, bh = 18;
      const theo = d.theoH / d.hours, reg = d.regH / d.hours, net = d.netH / d.hours;
      const eff = net < 0.99 ? net / (1 - net) : 0;
      const isSelected = state.deptFilter === d.id;

      svg += `<g class="dept-bar-row" data-dept="${d.id}" style="cursor:pointer;opacity:${state.deptFilter === "ALL" || isSelected ? 1 : 0.45}">`;
      if (isSelected) svg += `<rect x="4" y="${cy + 1}" width="${W - 8}" height="${rowH - 2}" rx="5" fill="#E6F2FA"/>`;
      svg += `<text x="${pad.l - 10}" y="${by + 13}" text-anchor="end" font-size="12" font-weight="${isSelected ? 800 : 600}" fill="${isSelected ? "#003B73" : "#1E293B"}">${d.short} <tspan fill="#94A3B8" font-weight="400" font-size="10.5">(${d.n})</tspan></text>`;
      const wNet = Math.max(0, x(net) - pad.l);
      const wGap = Math.max(0, x(reg) - x(net));
      const wReg = Math.max(0, x(theo) - x(reg));
      svg += `<rect x="${pad.l}" y="${by}" width="${wNet}" height="${bh}" rx="3" fill="#003B73"/>`;
      svg += `<rect x="${pad.l + wNet}" y="${by}" width="${wGap}" height="${bh}" fill="#60A5FA"/>`;
      svg += `<rect x="${pad.l + wNet + wGap}" y="${by}" width="${wReg}" height="${bh}" rx="3" fill="#F59E0B"/>`;
      svg += `<text x="${pad.l + wNet + wGap + wReg + 8}" y="${by + 13}" font-size="11" font-weight="700" fill="#003B73">${fmtPct(net, 1)} <tspan fill="#059669" font-weight="600">(+${(eff * 100).toFixed(0)}% eff.)</tspan></text>`;
      svg += `</g>`;
    });
    svg += `</svg>`;
    const wrap = $("chart-dept-bars");
    wrap.innerHTML = svg;
    wrap.querySelectorAll(".dept-bar-row").forEach((el) => {
      const id = el.dataset.dept, d = rows.find((r) => r.id === id);
      el.addEventListener("mousemove", (e) => {
        const net = d.netH / d.hours;
        showTip(e, `<strong>${d.name} (${fmtInt(d.n)} emp)</strong>Time Saved: <b>${fmtPct(net, 1)}</b> (+${(net / (1 - net) * 100).toFixed(1)}% eff.)<br/>Avg Reg Factor R: ${(d.sumR_H / d.hours).toFixed(2)}<br/>Saved/emp/wk: ${((d.netH / d.n) / 52).toFixed(2)} hrs<br/>Total: ${fmtHrsM(d.netH)}/yr (${fmtInt(d.netH / HOURS_PER_FTE)} FTE eq.)`);
      });
      el.addEventListener("mouseleave", hideTip);
      el.addEventListener("click", () => {
        state.deptFilter = state.deptFilter === id ? "ALL" : id;
        state.selectedTaskDept = id;
        $("dept-filter").value = state.deptFilter;
        state.empPage = 1;
        updateAll();
      });
    });
  }

  function renderSimpleBars(containerId, items, color) {
    const sorted = [...items].filter((x) => x.hours > 0).sort((a, b) => (b.netH / b.hours) - (a.netH / a.hours));
    const W = 470, rowH = 34, pad = { l: 138, r: 108, t: 10, b: 14 };
    const H = pad.t + pad.b + Math.max(1, sorted.length) * rowH;
    const cw = W - pad.l - pad.r;
    const maxV = Math.max(0.05, ...sorted.map((s) => s.netH / s.hours)) * 1.15;

    let svg = `<svg viewBox="0 0 ${W} ${H}">`;
    sorted.forEach((it, i) => {
      const pct = it.netH / it.hours, bw = Math.max(2, cw * (pct / maxV)), cy = pad.t + i * rowH;
      svg += `<g class="sb-row" data-idx="${i}" style="cursor:pointer">`;
      svg += `<text x="${pad.l - 8}" y="${cy + 19}" text-anchor="end" font-size="11.5" font-weight="600" fill="#334155">${it.name}</text>`;
      svg += `<rect x="${pad.l}" y="${cy + 6}" width="${cw}" height="18" rx="4" fill="#EEF3F8"/>`;
      svg += `<rect x="${pad.l}" y="${cy + 6}" width="${bw}" height="18" rx="4" fill="${color}"/>`;
      svg += `<text x="${pad.l + cw + 8}" y="${cy + 19}" font-size="11" font-weight="700" fill="#0F2942">${fmtPct(pct, 1)} <tspan fill="#64748B" font-weight="400">(${((it.netH / it.n) / 52).toFixed(1)}h/w)</tspan></text>`;
      svg += `</g>`;
    });
    svg += `</svg>`;
    const wrap = $(containerId);
    wrap.innerHTML = svg;
    wrap.querySelectorAll(".sb-row").forEach((el) => {
      const it = sorted[+el.dataset.idx];
      el.addEventListener("mousemove", (e) => {
        showTip(e, `<strong>${it.name}</strong>Headcount: ${fmtInt(it.n)}<br/>Time Saved: <b>${fmtPct(it.netH / it.hours, 2)}</b><br/>Saved/emp/wk: ${((it.netH / it.n) / 52).toFixed(2)} hrs<br/>Total: ${fmtHrsM(it.netH)}/yr (${fmtInt(it.netH / HOURS_PER_FTE)} FTE eq.)`);
      });
      el.addEventListener("mouseleave", hideTip);
    });
  }

  // ---------------- TAB 2: TASK MATRIX ----------------
  let renderedTaskDept = null;
  function updateDeptSummaryAndPill(dMeta, da, tasks) {
    const netPct = da.netH / da.hours, effPct = netPct < 0.99 ? netPct / (1 - netPct) : 0;
    $("dept-detail-summary").innerHTML = `
      <div class="dept-mini-kpi"><span>Headcount</span><strong>${fmtInt(da.n)}</strong></div>
      <div class="dept-mini-kpi"><span>Avg Reg Factor R</span><strong>${(da.sumR_H / da.hours).toFixed(2)}</strong></div>
      <div class="dept-mini-kpi"><span>Avg Adopt <em style="text-transform:none;font-size:11.5px">α</em></span><strong>${fmtPct(da.sumAlpha_H / da.hours, 1)}</strong></div>
      <div class="dept-mini-kpi"><span>Time Saved (G)</span><strong style="color:#0070B8">${fmtPct(netPct, 1)}</strong></div>
      <div class="dept-mini-kpi"><span>Efficiency Gain</span><strong style="color:#059669">+${(effPct * 100).toFixed(1)}%</strong></div>
      <div class="dept-mini-kpi"><span>Saved / Emp / Wk</span><strong>${((da.netH / da.n) / 52).toFixed(2)} hrs</strong></div>
    `;
    $("task-table-title").textContent = `${dMeta.name} — Task Matrix`;
    $("task-table-desc").textContent = dMeta.description;
    const wSum = tasks.reduce((s, t) => s + t.w, 0);
    const wPill = $("task-w-check");
    wPill.className = `weight-pill ${Math.abs(wSum - 1) < 0.005 ? "ok" : "warn"}`;
    wPill.textContent = Math.abs(wSum - 1) < 0.005 ? `Σ w = ${(wSum * 100).toFixed(1)}%` : `Σ w = ${(wSum * 100).toFixed(1)}% (auto-norm.)`;
  }

  function renderDepartmentMatrix(res, forceRebuild = false) {
    const chipsWrap = $("dept-chips");
    chipsWrap.innerHTML = DEPTS.map((d) => `
      <button class="dept-chip ${d.id === state.selectedTaskDept ? "active" : ""}" data-dept="${d.id}">
        <span class="chip-swatch" style="background:${d.color}"></span>${d.short} <span class="chip-n">${d.headcount}</span>
      </button>
    `).join("");
    chipsWrap.querySelectorAll(".dept-chip").forEach((b) => {
      b.addEventListener("click", () => { state.selectedTaskDept = b.dataset.dept; renderDepartmentMatrix(lastResults, true); });
    });

    const dIdx = DEPTS.findIndex((d) => d.id === state.selectedTaskDept);
    const dMeta = DEPTS[dIdx], da = res.deptAgg[dIdx], tasks = state.tasks[dIdx];
    updateDeptSummaryAndPill(dMeta, da, tasks);

    const tbody = $("task-table-body");
    const needsRebuild = forceRebuild || renderedTaskDept !== dMeta.id || tbody.children.length !== tasks.length;
    if (needsRebuild) {
      renderedTaskDept = dMeta.id;
      tbody.innerHTML = tasks.map((t, k) => {
        const tk = da.tasks[k];
        const taskRed = tk.wH > 0 ? tk.netH / tk.wH : 0;
        const taskEff = taskRed < 0.99 ? taskRed / (1 - taskRed) : 0;
        const effG = tk.netH / da.hours;
        return `
          <tr data-k="${k}">
            <td><div class="task-name-main">${t.name}</div><div class="task-reg-note">${t.reg_note}</div></td>
            <td><span class="tier-badge tier-${t.tier}">${t.tier}</span><div><span class="autonomy-tag">${t.autonomy || "HITL"}</span></div></td>
            <td><div class="inline-slider-cell"><input type="range" min="0" max="95" step="1" value="${Math.round(t.a * 100)}" data-field="a" data-k="${k}" /><span data-lbl="a-${k}">${Math.round(t.a * 100)}%</span></div></td>
            <td><div class="inline-slider-cell"><input type="range" min="2" max="60" step="1" value="${Math.round(t.w * 100)}" data-field="w" data-k="${k}" /><span data-lbl="w-${k}">${Math.round(t.w * 100)}%</span></div></td>
            <td><div class="inline-slider-cell"><input type="range" min="0" max="100" step="1" value="${Math.round(t.R * 100)}" data-field="R" data-k="${k}" /><span data-lbl="R-${k}">${t.R.toFixed(2)}</span></div></td>
            <td class="num" data-cell="red-${k}"><strong>−${(taskRed * 100).toFixed(1)}%</strong></td>
            <td class="num" data-cell="eff-${k}" style="color:#059669;font-weight:700">+${(taskEff * 100).toFixed(1)}%</td>
            <td class="num" data-cell="g-${k}"><strong>${fmtPct(effG, 2)}</strong></td>
            <td class="num" data-cell="hrs-${k}">${fmtInt(tk.netH)}</td>
          </tr>
        `;
      }).join("");

      tbody.querySelectorAll("input[type='range']").forEach((inp) => {
        inp.addEventListener("input", () => {
          state.tasks[dIdx][+inp.dataset.k][inp.dataset.field] = +inp.value / 100;
          state.preset = "custom";
          updateAll();
        });
      });
    } else {
      // Update slider labels & calculated cells in-place so active drag focus is preserved
      tasks.forEach((t, k) => {
        const tk = da.tasks[k];
        const taskRed = tk.wH > 0 ? tk.netH / tk.wH : 0;
        const taskEff = taskRed < 0.99 ? taskRed / (1 - taskRed) : 0;
        const effG = tk.netH / da.hours;
        const lblA = tbody.querySelector(`[data-lbl="a-${k}"]`);
        const lblW = tbody.querySelector(`[data-lbl="w-${k}"]`);
        const lblR = tbody.querySelector(`[data-lbl="R-${k}"]`);
        if (lblA) lblA.textContent = `${Math.round(t.a * 100)}%`;
        if (lblW) lblW.textContent = `${Math.round(t.w * 100)}%`;
        if (lblR) lblR.textContent = t.R.toFixed(2);
        const cRed = tbody.querySelector(`[data-cell="red-${k}"]`);
        const cEff = tbody.querySelector(`[data-cell="eff-${k}"]`);
        const cG = tbody.querySelector(`[data-cell="g-${k}"]`);
        const cHrs = tbody.querySelector(`[data-cell="hrs-${k}"]`);
        if (cRed) cRed.innerHTML = `<strong>−${(taskRed * 100).toFixed(1)}%</strong>`;
        if (cEff) cEff.textContent = `+${(taskEff * 100).toFixed(1)}%`;
        if (cG) cG.innerHTML = `<strong>${fmtPct(effG, 2)}</strong>`;
        if (cHrs) cHrs.textContent = fmtInt(tk.netH);
      });
    }

    renderTaskCompareChart(da, tasks);
    renderTaskBubbleChart(da, tasks);
  }

  function renderTaskCompareChart(da, tasks) {
    const W = 490, rowH = 44, pad = { l: 175, r: 58, t: 22, b: 14 };
    const H = pad.t + pad.b + tasks.length * rowH, cw = W - pad.l - pad.r;
    const maxW = Math.max(0.32, ...da.tasks.map((tk) => tk.wH / da.hours)) * 1.1;
    let svg = `<svg viewBox="0 0 ${W} ${H}"><text x="${pad.l}" y="12" font-size="10.5" fill="#64748B"><tspan fill="#93C5FD">■</tspan> Task Share (wₖ)   <tspan fill="#003B73">■</tspan> Saved (a·w·R·α)</text>`;
    tasks.forEach((t, k) => {
      const tk = da.tasks[k], wShare = tk.wH / da.hours, gShare = tk.netH / da.hours, cy = pad.t + k * rowH;
      svg += `<text x="${pad.l - 8}" y="${cy + 20}" text-anchor="end" font-size="11" font-weight="600" fill="#334155">${t.name.length > 26 ? t.name.slice(0, 25) + "…" : t.name}</text>`;
      svg += `<rect x="${pad.l}" y="${cy + 6}" width="${cw * (wShare / maxW)}" height="11" rx="3" fill="#93C5FD"/>`;
      svg += `<rect x="${pad.l}" y="${cy + 19}" width="${cw * (gShare / maxW)}" height="11" rx="3" fill="#003B73"/>`;
      svg += `<text x="${pad.l + cw + 6}" y="${cy + 15}" font-size="10" fill="#475569">${fmtPct(wShare, 0)}</text>`;
      svg += `<text x="${pad.l + cw + 6}" y="${cy + 28}" font-size="10" font-weight="700" fill="#003B73">${fmtPct(gShare, 1)}</text>`;
    });
    svg += `</svg>`;
    $("chart-task-compare").innerHTML = svg;
  }

  function renderTaskBubbleChart(da, tasks) {
    const W = 490, H = 242, pad = { l: 48, r: 22, t: 18, b: 38 };
    const cw = W - pad.l - pad.r, ch = H - pad.t - pad.b;
    const x = (v) => pad.l + cw * v, y = (v) => pad.t + ch * (1 - v);
    let svg = `<svg viewBox="0 0 ${W} ${H}"><rect x="${x(0.5)}" y="${y(1)}" width="${cw * 0.5}" height="${ch * 0.5}" fill="#ECFDF5" opacity="0.7"/><text x="${x(0.98)}" y="${y(0.93)}" text-anchor="end" font-size="10" font-weight="700" fill="#059669">Quick-Win Zone</text>`;
    for (let i = 0; i <= 4; i++) {
      const v = i / 4;
      svg += `<line x1="${pad.l}" y1="${y(v)}" x2="${W - pad.r}" y2="${y(v)}" stroke="#E5ECF4"/><line x1="${x(v)}" y1="${pad.t}" x2="${x(v)}" y2="${H - pad.b}" stroke="#E5ECF4"/>`;
      svg += `<text x="${pad.l - 7}" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="#64748B">${v.toFixed(2)}</text>`;
      svg += `<text x="${x(v)}" y="${H - pad.b + 15}" text-anchor="middle" font-size="10" fill="#64748B">${Math.round(v * 100)}%</text>`;
    }
    svg += `<text x="${pad.l + cw / 2}" y="${H - 6}" text-anchor="middle" font-size="11" font-weight="600" fill="#475569">Automation Rate (aₖ)</text>`;
    svg += `<text transform="rotate(-90)" x="${-(pad.t + ch / 2)}" y="14" text-anchor="middle" font-size="11" font-weight="600" fill="#475569">Regulation Factor Rₖ (1=Free)</text>`;
    const tierColor = { Minimal: "#059669", Limited: "#0070B8", "High-Risk": "#D97706" };
    tasks.forEach((t, k) => {
      const tk = da.tasks[k];
      const R = clip(t.R + state.regDeltaPP / 100, 0, 1), a = clip(t.a + state.autoDeltaPP / 100, 0, 0.98);
      const radius = 9 + 18 * Math.sqrt(tk.wH / da.hours);
      svg += `<circle class="tb-dot" data-k="${k}" cx="${x(a)}" cy="${y(R)}" r="${radius}" fill="${tierColor[t.tier] || "#0070B8"}" fill-opacity="0.72" stroke="#fff" stroke-width="2" style="cursor:pointer"/>`;
      svg += `<text x="${x(a)}" y="${y(R) + 3.5}" text-anchor="middle" font-size="10" font-weight="700" fill="#fff" pointer-events="none">T${k + 1}</text>`;
    });
    svg += `</svg>`;
    const wrap = $("chart-task-bubble");
    wrap.innerHTML = svg;
    wrap.querySelectorAll(".tb-dot").forEach((el) => {
      const k = +el.dataset.k, t = tasks[k], tk = da.tasks[k];
      el.addEventListener("mousemove", (e) => {
        showTip(e, `<strong>T${k + 1}: ${t.name}</strong>a = ${fmtPct(t.a, 0)} · R = ${clip(t.R + state.regDeltaPP / 100, 0, 1).toFixed(2)} · w = ${fmtPct(tk.wH / da.hours, 1)}<br/>Hours saved: <b>${fmtInt(tk.netH)} hrs/yr</b>`);
      });
      el.addEventListener("mouseleave", hideTip);
    });
  }

  // ---------------- TAB 3: SENSITIVITY & SCENARIOS ----------------
  function renderSensitivityTab(res) {
    renderTornado(res); renderHeatmap(); renderSCurve(); renderScenarioTable(res);
  }

  function renderTornado(baseRes) {
    const basePP = baseRes.gAvg * 100;
    const drivers = [
      { label: "KfW Adoption (α ±10 pp)", low: runSimulation({ adoption: clip(state.adoption - 0.10, 0, 1) }).gAvg * 100 - basePP, high: runSimulation({ adoption: clip(state.adoption + 0.10, 0, 1) }).gAvg * 100 - basePP },
      { label: "Regulation Factor (R ±0.10)", low: runSimulation({ regDeltaPP: state.regDeltaPP - 10 }).gAvg * 100 - basePP, high: runSimulation({ regDeltaPP: state.regDeltaPP + 10 }).gAvg * 100 - basePP },
      { label: "Automation Rate (a ±10 pp)", low: runSimulation({ autoDeltaPP: state.autoDeltaPP - 10 }).gAvg * 100 - basePP, high: runSimulation({ autoDeltaPP: state.autoDeltaPP + 10 }).gAvg * 100 - basePP },
      { label: "Task Share Mix Shift", low: runSimulation({ mixMode: "judgment" }).gAvg * 100 - basePP, high: runSimulation({ mixMode: "routine" }).gAvg * 100 - basePP },
    ].sort((a, b) => Math.abs(b.high - b.low) - Math.abs(a.high - a.low));

    const maxAbs = Math.max(2, ...drivers.flatMap((d) => [Math.abs(d.low), Math.abs(d.high)])) * 1.28;
    const W = 520, rowH = 44, pad = { l: 196, r: 42, t: 22, b: 28 };
    const H = pad.t + pad.b + drivers.length * rowH, cw = W - pad.l - pad.r;
    const x = (v) => pad.l + cw * ((v + maxAbs) / (2 * maxAbs)), x0 = x(0);

    let svg = `<svg viewBox="0 0 ${W} ${H}">`;
    [-maxAbs, -maxAbs / 2, 0, maxAbs / 2, maxAbs].forEach((gv) => {
      svg += `<line x1="${x(gv)}" y1="${pad.t}" x2="${x(gv)}" y2="${H - pad.b}" stroke="${gv === 0 ? "#475569" : "#E5ECF4"}" stroke-width="${gv === 0 ? 1.5 : 1}"/>`;
      svg += `<text x="${x(gv)}" y="${H - pad.b + 15}" text-anchor="middle" font-size="10" fill="#64748B">${gv >= 0 ? "+" : "−"}${Math.abs(gv).toFixed(1)}</text>`;
    });
    drivers.forEach((d, i) => {
      const by = pad.t + i * rowH + 10, loMin = Math.min(d.low, 0), hiMax = Math.max(d.high, 0);
      svg += `<text x="${pad.l - 10}" y="${by + 15}" text-anchor="end" font-size="11.5" font-weight="600" fill="#334155">${d.label}</text>`;
      svg += `<rect x="${x(loMin)}" y="${by}" width="${Math.max(1, x0 - x(loMin))}" height="22" rx="3" fill="#EF4444" fill-opacity="0.85"/>`;
      svg += `<rect x="${x0}" y="${by}" width="${Math.max(1, x(hiMax) - x0)}" height="22" rx="3" fill="#059669" fill-opacity="0.85"/>`;
      svg += `<text x="${x(loMin) - 5}" y="${by + 15}" text-anchor="end" font-size="10" font-weight="700" fill="#991B1B">${d.low.toFixed(1)}</text>`;
      svg += `<text x="${x(hiMax) + 5}" y="${by + 15}" font-size="10" font-weight="700" fill="#065F46">+${d.high.toFixed(1)}</text>`;
    });
    svg += `</svg>`;
    $("chart-tornado").innerHTML = svg;
  }

  function renderHeatmap() {
    const alphas = [0.20, 0.35, 0.45, 0.60, 0.75, 0.90];
    const regShifts = [20, 10, 0, -10, -20]; // positive = freer regulation (higher R)
    let html = `<div class="heatmap-grid" style="grid-template-columns: 74px repeat(${alphas.length}, 1fr)"><div class="hm-header">ΔR \\ α</div>`;
    alphas.forEach((a) => { html += `<div class="hm-header">${Math.round(a * 100)}%</div>`; });
    regShifts.forEach((rShift) => {
      html += `<div class="hm-header">${rShift === 0 ? "±0.00" : `${rShift > 0 ? "+" : "−"}${Math.abs(rShift / 100).toFixed(2)}`}</div>`;
      alphas.forEach((a) => {
        const sim = runSimulation({ adoption: a, regDeltaPP: rShift });
        const norm = clip(sim.gAvg / 0.45, 0, 1);
        const bg = `hsl(206, ${Math.round(45 + norm * 42)}%, ${Math.round(93 - norm * 58)}%)`;
        const fg = norm > 0.52 ? "#fff" : "#0F2942";
        const isCur = Math.abs(state.adoption - a) < 0.06 && Math.abs(state.regDeltaPP - rShift) <= 5;
        html += `<div class="hm-cell ${isCur ? "active" : ""}" data-a="${a}" data-r="${rShift}" style="background:${bg};color:${fg}" title="α=${Math.round(a*100)}%, ΔR=${(rShift/100).toFixed(2)} → ${fmtPct(sim.gAvg,1)} saved (${sim.hrsSavedPerEmpWk.toFixed(1)} hrs/wk)">${fmtPct(sim.gAvg, 1)}</div>`;
      });
    });
    html += `</div>`;
    const wrap = $("chart-heatmap");
    wrap.innerHTML = html;
    wrap.querySelectorAll(".hm-cell").forEach((c) => c.addEventListener("click", () => {
      state.adoption = +c.dataset.a; state.regDeltaPP = +c.dataset.r; state.preset = "custom"; updateAll();
    }));
  }

  function renderSCurve() {
    $("val-smax").textContent = `${Math.round(state.scMax * 100)}%`;
    $("val-st0").textContent = state.scT0.toFixed(1);
    $("val-sk").textContent = state.scK.toFixed(1);
    const years = [2026.0, 2026.5, 2027.0, 2027.5, 2028.0, 2028.5, 2029.0, 2029.5, 2030.0];
    const logistic = (t, maxA, t0, k) => maxA / (1 + Math.exp(-k * (t - t0)));
    const curves = [
      { name: "Ambitious", color: "#059669", maxA: Math.min(0.98, state.scMax + 0.12), t0: state.scT0 - 0.5, k: state.scK + 0.25, reg: 8 },
      { name: "Base Trajectory", color: "#003B73", maxA: state.scMax, t0: state.scT0, k: state.scK, reg: 0 },
      { name: "Conservative", color: "#D97706", maxA: Math.max(0.30, state.scMax - 0.20), t0: state.scT0 + 0.6, k: Math.max(0.5, state.scK - 0.2), reg: -10 },
    ].map((c) => ({
      ...c,
      pts: years.map((yr) => {
        const a = logistic(yr, c.maxA, c.t0, c.k);
        const sim = runSimulation({ adoption: a, regDeltaPP: c.reg });
        return { yr, a, g: sim.gAvg, hrsWk: sim.hrsSavedPerEmpWk, fte: sim.fteEquiv };
      }),
    }));

    const W = 940, H = 248, pad = { l: 50, r: 195, t: 22, b: 36 };
    const cw = W - pad.l - pad.r, ch = H - pad.t - pad.b;
    const x = (yr) => pad.l + cw * ((yr - 2026) / 4);
    const maxG = Math.max(0.35, ...curves.flatMap((c) => c.pts.map((p) => p.g))) * 1.15;
    const y = (g) => pad.t + ch * (1 - g / maxG);

    let svg = `<svg viewBox="0 0 ${W} ${H}">`;
    for (let i = 0; i <= 4; i++) {
      const v = (maxG * i) / 4;
      svg += `<line x1="${pad.l}" y1="${y(v)}" x2="${W - pad.r}" y2="${y(v)}" stroke="#E5ECF4"/>`;
      svg += `<text x="${pad.l - 8}" y="${y(v) + 4}" text-anchor="end" font-size="10.5" fill="#64748B">${(v * 100).toFixed(0)}%</text>`;
    }
    [2026, 2027, 2028, 2029, 2030].forEach((yr) => {
      svg += `<line x1="${x(yr)}" y1="${pad.t}" x2="${x(yr)}" y2="${H - pad.b}" stroke="#F1F5F9"/>`;
      svg += `<text x="${x(yr)}" y="${H - pad.b + 18}" text-anchor="middle" font-size="11" font-weight="600" fill="#475569">${yr}</text>`;
    });
    curves.forEach((c) => {
      svg += `<path d="${c.pts.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.yr).toFixed(1)},${y(p.g).toFixed(1)}`).join(" ")}" fill="none" stroke="${c.color}" stroke-width="2.6"/>`;
      const last = c.pts[c.pts.length - 1];
      svg += `<text x="${x(last.yr) + 8}" y="${y(last.g) + 4}" font-size="11" font-weight="700" fill="${c.color}">${c.name} (${fmtPct(last.g, 1)})</text>`;
      c.pts.forEach((p, i) => {
        svg += `<circle class="sc-dot" data-c="${c.name}" data-yr="${p.yr}" data-a="${p.a}" data-g="${p.g}" data-hw="${p.hrsWk}" data-fte="${p.fte}" cx="${x(p.yr)}" cy="${y(p.g)}" r="${i % 2 === 0 ? 4.2 : 2.8}" fill="${c.color}" stroke="#fff" stroke-width="1.5" style="cursor:pointer"/>`;
      });
    });
    svg += `</svg>`;
    const wrap = $("chart-scurve");
    wrap.innerHTML = svg;
    wrap.querySelectorAll(".sc-dot").forEach((el) => {
      el.addEventListener("mousemove", (e) => {
        showTip(e, `<strong>${el.dataset.c} — ${el.dataset.yr}</strong>Adoption α(t): ${fmtPct(+el.dataset.a, 1)}<br/>Time Saved: <b>${fmtPct(+el.dataset.g, 1)}</b><br/>Saved/emp/wk: ${(+el.dataset.hw).toFixed(2)} hrs<br/>FTE eq.: ${fmtInt(+el.dataset.fte)}`);
      });
      el.addEventListener("mouseleave", hideTip);
    });
  }

  function renderScenarioTable(liveRes) {
    const rows = [
      { ...PRESETS.conservative }, { ...PRESETS.base }, { ...PRESETS.ambitious },
      { ...PRESETS.theoretical }, { ...PRESETS.forbidden },
      { label: "★ Your Active Run", adoption: state.adoption, autoDeltaPP: state.autoDeltaPP, regDeltaPP: state.regDeltaPP, isLive: true },
    ];
    $("scenario-table-body").innerHTML = rows.map((r) => {
      const sim = r.isLive ? liveRes : runSimulation({ adoption: r.adoption, autoDeltaPP: r.autoDeltaPP, regDeltaPP: r.regDeltaPP, mode: "pure" });
      return `
        <tr class="${r.isLive ? "current-row" : ""}">
          <td>${r.label}</td>
          <td class="num">${fmtPct(r.adoption, 0)}</td>
          <td class="num">${r.autoDeltaPP === 0 ? "±0 pp" : fmtPP(r.autoDeltaPP, 0)}</td>
          <td class="num">${sim.avgR.toFixed(2)}</td>
          <td class="num">${fmtPct(sim.theoPct, 1)}</td>
          <td class="num"><strong>${fmtPct(sim.gAvg, 2)}</strong></td>
          <td class="num">${fmtSignedPct(sim.pAvg, 2)}</td>
          <td class="num">${sim.hrsSavedPerEmpWk.toFixed(2)} h</td>
          <td class="num">${fmtHrsM(sim.netHours)}</td>
          <td class="num"><strong>${fmtInt(sim.fteEquiv)}</strong></td>
        </tr>
      `;
    }).join("");
  }

  // ---------------- TAB 4: 9,000 EMPLOYEE EXPLORER ----------------
  function renderEmployeeExplorer(res) {
    $("hist-n").textContent = fmtInt(res.totalN);
    $("scat-n").textContent = fmtInt(res.totalN);
    renderHistogram(res);
    renderScatterCanvas(res);
    renderEmployeeTable(res);
  }

  function renderHistogram(res) {
    const sorted = [...res.gValues].sort((a, b) => a - b);
    $("dist-stats-pills").innerHTML = `<span class="dist-pill">P10 ${fmtPct(percentile(sorted, 0.1), 1)}</span><span class="dist-pill">Med ${fmtPct(percentile(sorted, 0.5), 1)}</span><span class="dist-pill">P90 ${fmtPct(percentile(sorted, 0.9), 1)}</span>`;
    const bins = 24, maxV = Math.max(0.45, Math.ceil(percentile(sorted, 0.995) * 20) / 20);
    const counts = new Array(bins).fill(0);
    res.gValues.forEach((v) => counts[clip(Math.floor((v / maxV) * bins), 0, bins - 1)]++);
    const maxC = Math.max(1, ...counts);
    const W = 500, H = 260, pad = { l: 46, r: 16, t: 22, b: 36 };
    const cw = W - pad.l - pad.r, ch = H - pad.t - pad.b, bw = cw / bins;
    const x = (v) => pad.l + cw * (v / maxV), y = (c) => pad.t + ch * (1 - c / (maxC * 1.12));

    let svg = `<svg viewBox="0 0 ${W} ${H}">`;
    for (let i = 0; i <= 4; i++) {
      const v = Math.round((maxC * 1.12 * i) / 4);
      svg += `<line x1="${pad.l}" y1="${y(v)}" x2="${W - pad.r}" y2="${y(v)}" stroke="#E5ECF4"/><text x="${pad.l - 7}" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="#64748B">${v}</text>`;
    }
    counts.forEach((c, i) => {
      svg += `<rect class="hist-bar" data-lo="${(i / bins) * maxV}" data-hi="${((i + 1) / bins) * maxV}" data-c="${c}" x="${pad.l + i * bw + 1}" y="${y(c)}" width="${Math.max(1, bw - 2)}" height="${H - pad.b - y(c)}" rx="2" fill="#0070B8" fill-opacity="0.82"/>`;
    });
    const mx = x(res.gAvg);
    svg += `<line x1="${mx}" y1="${pad.t}" x2="${mx}" y2="${H - pad.b}" stroke="#003B73" stroke-width="2" stroke-dasharray="4 3"/>`;
    svg += `<text x="${mx}" y="${pad.t - 6}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#003B73">Mean ${fmtPct(res.gAvg, 1)}</text>`;
    for (let i = 0; i <= 5; i++) {
      const tv = (maxV * i) / 5;
      svg += `<text x="${x(tv)}" y="${H - pad.b + 16}" text-anchor="middle" font-size="10" fill="#64748B">${(tv * 100).toFixed(0)}%</text>`;
    }
    svg += `<text x="${pad.l + cw / 2}" y="${H - 4}" text-anchor="middle" font-size="11" font-weight="600" fill="#475569">Individual Time Saved Share (Gᵢ)</text></svg>`;
    const wrap = $("chart-histogram");
    wrap.innerHTML = svg;
    wrap.querySelectorAll(".hist-bar").forEach((el) => {
      el.addEventListener("mousemove", (e) => showTip(e, `<strong>${fmtPct(+el.dataset.lo, 1)} – ${fmtPct(+el.dataset.hi, 1)}</strong>Employees: <b>${fmtInt(+el.dataset.c)}</b>`));
      el.addEventListener("mouseleave", hideTip);
    });
  }

  function renderScatterCanvas(res) {
    const canvas = $("canvas-scatter");
    const rect = canvas.parentElement.getBoundingClientRect();
    const width = Math.max(300, Math.floor(rect.width || 480)), height = Math.max(220, Math.floor(rect.height || 290));
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr; canvas.height = height * dpr;
    canvas.style.width = `${width}px`; canvas.style.height = `${height}px`;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const pad = { l: 44, r: 16, t: 14, b: 36 };
    const cw = width - pad.l - pad.r, ch = height - pad.t - pad.b;
    const maxY = Math.max(0.45, Math.ceil(Math.max(...res.gValues, 0.25) * 10) / 10);

    ctx.strokeStyle = "#E5ECF4"; ctx.font = "10px -apple-system, sans-serif"; ctx.fillStyle = "#64748B";
    for (let i = 0; i <= 4; i++) {
      const gv = (maxY * i) / 4, py = pad.t + ch * (1 - gv / maxY);
      ctx.beginPath(); ctx.moveTo(pad.l, py); ctx.lineTo(width - pad.r, py); ctx.stroke();
      ctx.textAlign = "right"; ctx.fillText(`${Math.round(gv * 100)}%`, pad.l - 6, py + 3);
      const px = pad.l + cw * (i / 4);
      ctx.beginPath(); ctx.moveTo(px, pad.t); ctx.lineTo(px, height - pad.b); ctx.stroke();
      ctx.textAlign = "center"; ctx.fillText(`${Math.round(i * 25)}%`, px, height - pad.b + 14);
    }
    ctx.fillStyle = "#475569"; ctx.font = "600 11px -apple-system, sans-serif";
    ctx.fillText("Employee AI Adoption Factor (αᵢ)", pad.l + cw / 2, height - 5);

    ctx.globalAlpha = res.totalN > 2000 ? 0.28 : 0.55;
    scatterHitPoints = new Array(res.empRecords.length);
    for (let i = 0; i < res.empRecords.length; i++) {
      const e = res.empRecords[i];
      const px = pad.l + cw * e.alphaI, py = pad.t + ch * (1 - e.g / maxY);
      ctx.fillStyle = e.color; ctx.beginPath(); ctx.arc(px, py, res.totalN > 2000 ? 2.1 : 2.8, 0, Math.PI * 2); ctx.fill();
      scatterHitPoints[i] = { x: px, y: py, emp: e };
    }
    ctx.globalAlpha = 1;
  }

  function bindScatterHover() {
    const canvas = $("canvas-scatter");
    canvas.addEventListener("mousemove", (e) => {
      if (!scatterHitPoints.length) return;
      const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      let best = null, bestD2 = 64;
      for (let i = 0; i < scatterHitPoints.length; i++) {
        const pt = scatterHitPoints[i], dx = pt.x - mx, dy = pt.y - my, d2 = dx * dx + dy * dy;
        if (d2 < bestD2) { bestD2 = d2; best = pt.emp; }
      }
      if (best) showTip(e, `<strong>${best.id} · ${best.dept}</strong>${best.band} · Prep: ${best.prepLabel}<br/>a=${fmtPct(best.wA, 1)} · R=${best.wR.toFixed(2)} · α=${fmtPct(best.alphaI, 1)}<br/>Time Saved: <b>${fmtPct(best.g, 1)}</b> (+${(best.p * 100).toFixed(1)}% eff.)<br/>Saved: <b>${best.savedWk.toFixed(2)} hrs/wk</b> (${fmtNum(best.savedH, 0)} hrs/yr)`);
      else hideTip();
    });
    canvas.addEventListener("mouseleave", hideTip);
  }

  function getFilteredSortedEmployees(res) {
    const q = state.empSearch.trim().toLowerCase();
    let list = res.empRecords;
    if (q) list = list.filter((e) => e.id.toLowerCase().includes(q) || e.dept.toLowerCase().includes(q) || e.band.toLowerCase().includes(q) || e.prepLabel.toLowerCase().includes(q));
    const copy = [...list];
    switch (state.empSort) {
      case "g_desc": copy.sort((a, b) => b.g - a.g); break;
      case "g_asc": copy.sort((a, b) => a.g - b.g); break;
      case "hrs_desc": copy.sort((a, b) => b.savedWk - a.savedWk); break;
      case "alpha_desc": copy.sort((a, b) => b.alphaI - a.alphaI); break;
      default: copy.sort((a, b) => a.id.localeCompare(b.id)); break;
    }
    return copy;
  }

  function renderEmployeeTable(res) {
    const list = getFilteredSortedEmployees(res), total = list.length;
    const totalPages = Math.max(1, Math.ceil(total / state.empPageSize));
    state.empPage = clip(state.empPage, 1, totalPages);
    const start = (state.empPage - 1) * state.empPageSize, slice = list.slice(start, start + state.empPageSize);
    $("emp-table-body").innerHTML = slice.map((e) => `
      <tr>
        <td class="mono" style="font-weight:700;color:#003B73">${e.id}</td>
        <td><span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${e.color};margin-right:6px"></span>${e.dept}</td>
        <td>${e.band}</td>
        <td><span class="prep-dot" style="background:${PREP_COLORS[e.prepIdx] || "#64748B"}"></span>${e.prepLabel}</td>
        <td class="num">${e.fte.toFixed(2)}</td>
        <td class="num">${fmtPct(e.wA, 1)}</td>
        <td class="num">${e.wR.toFixed(2)}</td>
        <td class="num">${fmtPct(e.alphaI, 1)}</td>
        <td class="num"><strong>${fmtPct(e.g, 1)}</strong></td>
        <td class="num" style="color:#059669;font-weight:700">+${(e.p * 100).toFixed(1)}%</td>
        <td class="num"><strong>${e.savedWk.toFixed(2)}</strong></td>
        <td class="num">${fmtNum(e.savedH, 0)}</td>
      </tr>
    `).join("") || `<tr><td colspan="12" style="text-align:center;color:#64748B;padding:24px">No employees match.</td></tr>`;
    $("page-info").textContent = total ? `Showing ${fmtInt(start + 1)}–${fmtInt(Math.min(total, start + state.empPageSize))} of ${fmtInt(total)}` : "Showing 0 of 0";
    $("page-num").textContent = `Page ${state.empPage} / ${totalPages}`;
    $("page-prev").disabled = state.empPage <= 1;
    $("page-next").disabled = state.empPage >= totalPages;
  }

  // ---------------- TAB 5: PAPERS & EVIDENCE ----------------
  function renderEvidenceTab(res) {
    if (!EVIDENCE) return;
    $("ev-freed-fte").textContent = fmtInt(res.fteEquiv);

    // Official KfW Group 2025 Workforce Benchmark
    const kf = EVIDENCE.kfwOfficial2025;
    if (kf) {
      $("ev-kfw-official").innerHTML = `
        <div class="kfw-fact-grid">
          <div class="kfw-fact"><span>KfW Group (Dec 2025)</span><strong>${fmtInt(kf.totalGroupHeadcount)}</strong><small>vs. 9,000 modeled</small></div>
          <div class="kfw-fact"><span>Part-Time Share</span><strong>${kf.partTimePct}%</strong><small>calibrated in rows</small></div>
          <div class="kfw-fact"><span>Average Age</span><strong>${kf.avgAge} yrs</strong><small>KfW Group 2025</small></div>
          <div class="kfw-fact"><span>Turnover Rate</span><strong>${kf.turnoverPct.toFixed(1)}%</strong><small>GRI standard (low!)</small></div>
          <div class="kfw-fact"><span>Training Rate</span><strong>${kf.vocationalTrainingPct}%</strong><small>${kf.careerBeginners} beginners</small></div>
          <div class="kfw-fact"><span>Women in Mgmt</span><strong>${kf.womenDeptHeadsPct}%</strong><small>Dept · ${kf.womenTeamHeadsPct}% Team</small></div>
        </div>
        <div class="entity-bar">${kf.entities.map((e) => {
          const pct = (e.headcount / kf.totalGroupHeadcount) * 100;
          return `<div class="entity-seg" style="width:${pct}%;background:${e.color}" title="${e.name}: ${fmtInt(e.headcount)} (${pct.toFixed(1)}%)">${pct > 8 ? `${e.name.replace(" (Parent)", "")} ${pct.toFixed(0)}%` : ""}</div>`;
        }).join("")}</div>
        <div class="entity-legend">${kf.entities.map((e) => `<span><i style="background:${e.color}"></i><strong>${e.name}:</strong> ${fmtInt(e.headcount)}</span>`).join("")}</div>
      `;
    }

    // EU AI Act Timeline & EBA Nov 2025 Mapping
    if (EVIDENCE.euAiActTimeline) {
      $("ev-eu-timeline").innerHTML = `
        <div class="timeline-grid">${EVIDENCE.euAiActTimeline.map((t) => `
          <div class="tl-card ${t.status === "Live" ? "live" : "upcoming"}">
            <div class="tl-top"><span class="tl-date">${t.date}</span><span class="tl-status">${t.status}</span></div>
            <strong>${t.label}</strong><p>${t.detail}</p>
          </div>`).join("")}
        </div>
        <div class="eba-note"><strong>EBA Mapping:</strong> ${EVIDENCE.ebaMappingNote || ""}</div>
      `;
    }

    // Tobias & Zain peer-reviewed literature table
    $("tz-papers-body").innerHTML = (EVIDENCE.tobiasZainPapers || []).map((p) => `
      <tr>
        <td><a class="paper-link" href="${p.link}" target="_blank" rel="noopener">${p.title}</a><div class="task-reg-note">${p.authors}</div></td>
        <td><div style="font-weight:600">${p.year}</div><div class="task-reg-note">${p.venue}</div></td>
        <td>${p.contributor}</td>
        <td><span class="factor-chip">${p.factor}</span></td>
        <td style="font-size:11.8px;color:#475569">${p.finding}</td>
      </tr>
    `).join("");

    // Semi-Scientific / Consulting Benchmarks (McKinsey, BCG, Bain)
    if (EVIDENCE.consultingSources) {
      $("consulting-body").innerHTML = EVIDENCE.consultingSources.map((c) => `
        <tr>
          <td><a class="paper-link" href="${c.link}" target="_blank" rel="noopener">${c.title}</a><div class="task-reg-note">${c.authors}</div></td>
          <td><div style="font-weight:700">${c.org}</div><div class="task-reg-note">${c.date} · ${c.tier}</div></td>
          <td><span class="factor-chip">${c.factor}</span></td>
          <td style="font-size:11.8px;color:#475569">${c.finding}</td>
        </tr>
      `).join("");
    }

    // Source Taxonomy (3 tiers)
    if (EVIDENCE.sourceTaxonomy && EVIDENCE.regulatoryAndObservatories) {
      $("ev-taxonomy").innerHTML = `
        <div class="tax-grid">
          <div class="tax-col">
            <h4>Regulatory, Policy &amp; Official KfW</h4>
            <div class="tax-link-list">${EVIDENCE.regulatoryAndObservatories.map((x) => `<a class="tax-pill" href="${x.link}" target="_blank" rel="noopener">${x.name} <small>${x.kind}</small></a>`).join("")}</div>
          </div>
          <div class="tax-col">
            <h4>Scientific Databases</h4>
            <div class="tax-link-list">${EVIDENCE.sourceTaxonomy.scientificDatabases.map((x) => `<a class="tax-pill" href="${x.link}" target="_blank" rel="noopener">${x.name}</a>`).join("")}</div>
          </div>
          <div class="tax-col">
            <h4>Open Data Repositories</h4>
            <div class="tax-link-list">${EVIDENCE.sourceTaxonomy.dataRepositories.map((x) => `<a class="tax-pill" href="${x.link}" target="_blank" rel="noopener">${x.name}</a>`).join("")}</div>
          </div>
        </div>
      `;
    }

    // CCAF Use-Case chart
    const uc = EVIDENCE.useCasesCCAF.slice(0, 12);
    const W1 = 500, rowH1 = 24, pad1 = { l: 158, r: 44, t: 16, b: 22 };
    const H1 = pad1.t + pad1.b + uc.length * rowH1, cw1 = W1 - pad1.l - pad1.r;
    let svg1 = `<svg viewBox="0 0 ${W1} ${H1}"><text x="${pad1.l}" y="10" font-size="9.5" fill="#64748B"><tspan fill="#003B73">■</tspan> Full Deployment   <tspan fill="#60A5FA">■</tspan> Pilot / In Dev</text>`;
    [0, 25, 50, 75, 100].forEach((gv) => {
      const gx = pad1.l + (cw1 * gv) / 100;
      svg1 += `<line x1="${gx}" y1="${pad1.t}" x2="${gx}" y2="${H1 - pad1.b}" stroke="#E5ECF4"/><text x="${gx}" y="${H1 - pad1.b + 14}" text-anchor="middle" font-size="9.5" fill="#64748B">${gv}%</text>`;
    });
    uc.forEach((u, i) => {
      const y = pad1.t + i * rowH1, wf = (cw1 * u.full) / 100, wp = (cw1 * u.pilot) / 100;
      svg1 += `<text x="${pad1.l - 7}" y="${y + 15}" text-anchor="end" font-size="10.5" font-weight="600" fill="#334155">${u.useCase}</text>`;
      svg1 += `<rect x="${pad1.l}" y="${y + 4}" width="${wf}" height="14" rx="2" fill="#003B73"/><rect x="${pad1.l + wf}" y="${y + 4}" width="${wp}" height="14" rx="2" fill="#60A5FA"/>`;
      svg1 += `<text x="${pad1.l + wf + wp + 5}" y="${y + 15}" font-size="10" font-weight="700" fill="#0F2942">${u.total}%</text>`;
    });
    svg1 += `</svg>`;
    $("chart-ev-usecases").innerHTML = svg1;

    // Top AI Risks (wide left padding prevents label clipping)
    const rk = EVIDENCE.topRisks;
    const W2 = 520, rowH2 = 34, pad2 = { l: 212, r: 24, t: 10, b: 22 };
    const H2 = pad2.t + pad2.b + rk.length * rowH2, cw2 = W2 - pad2.l - pad2.r;
    let svg2 = `<svg viewBox="0 0 ${W2} ${H2}">`;
    [0, 25, 50, 75, 100].forEach((gv) => {
      const gx = pad2.l + (cw2 * gv) / 100;
      svg2 += `<line x1="${gx}" y1="${pad2.t}" x2="${gx}" y2="${H2 - pad2.b}" stroke="#E5ECF4"/><text x="${gx}" y="${H2 - pad2.b + 14}" text-anchor="middle" font-size="9.5" fill="#64748B">${gv}%</text>`;
    });
    rk.forEach((r, i) => {
      const y = pad2.t + i * rowH2;
      svg2 += `<text x="${pad2.l - 7}" y="${y + 19}" text-anchor="end" font-size="10.2" font-weight="600" fill="#334155">${r.risk}</text>`;
      svg2 += `<rect x="${pad2.l}" y="${y + 4}" width="${(cw2 * r.industry) / 100}" height="7" rx="2" fill="#059669"/>`;
      svg2 += `<rect x="${pad2.l}" y="${y + 12}" width="${(cw2 * r.vendor) / 100}" height="7" rx="2" fill="#DC2626"/>`;
      svg2 += `<rect x="${pad2.l}" y="${y + 20}" width="${(cw2 * r.regulator) / 100}" height="7" rx="2" fill="#003B73"/>`;
    });
    svg2 += `</svg>`;
    $("chart-ev-risks").innerHTML = svg2;

    // Workforce Preparedness stacked bar
    const wp = EVIDENCE.workforcePrepTradFI;
    const W3 = 480, H3 = 152, pad3 = { l: 118, r: 16, t: 22, b: 36 }, cw3 = W3 - pad3.l - pad3.r;
    let svg3 = `<svg viewBox="0 0 ${W3} ${H3}">`;
    [{ label: "Traditional FIs\n(KfW Baseline)", key: "pct" }, { label: "AI-Mature Firms\n(Reskill Target)", key: "maturePct" }].forEach((row, ri) => {
      const y = pad3.t + ri * 48;
      row.label.split("\n").forEach((ln, li) => svg3 += `<text x="${pad3.l - 8}" y="${y + 13 + li * 12}" text-anchor="end" font-size="10.5" font-weight="${li === 0 ? 700 : 400}" fill="${li === 0 ? "#1E293B" : "#64748B"}">${ln}</text>`);
      let cx = pad3.l;
      wp.forEach((t, ti) => {
        const w = (cw3 * t[row.key]) / 100;
        svg3 += `<rect x="${cx}" y="${y + 2}" width="${w}" height="28" fill="${PREP_COLORS[ti]}" stroke="#fff"/>`;
        if (t[row.key] >= 7) svg3 += `<text x="${cx + w / 2}" y="${y + 20}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#fff">${t[row.key]}%</text>`;
        cx += w;
      });
    });
    let lx = 24;
    const legLabels = ["Highly (4→21%)", "Moderately (41→62%)", "Limited (47→15%)", "Not Prep. (8→2%)"];
    const legStep = [104, 134, 114, 96];
    legLabels.forEach((lb, ti) => {
      svg3 += `<rect x="${lx}" y="${H3 - 18}" width="9" height="9" rx="2" fill="${PREP_COLORS[ti]}"/><text x="${lx + 12}" y="${H3 - 10}" font-size="9.5" fill="#475569">${lb}</text>`;
      lx += legStep[ti];
    });
    svg3 += `</svg>`;
    $("chart-ev-prep").innerHTML = svg3;

    $("ev-reskill-stages").innerHTML = EVIDENCE.reskillingStages.map((s) => `<div class="reskill-card"><span class="rs-num">Stage ${s.stage}</span><strong>${s.name}</strong><p>${s.desc}</p></div>`).join("");
    const primHtml = EVIDENCE.primarySources.map((p) => `<div class="bib-primary"><span class="bib-tag">Primary Source · ${p.short}</span><h4>${p.title}</h4><p><strong>Authors / Partners:</strong> ${p.authors} (${p.date})${p.journal ? ` · ${p.journal}` : ""}</p><p><strong>Scope:</strong> ${p.sample}${p.doi ? ` · DOI: <code>${p.doi}</code>` : ""}</p></div>`).join("");
    const secHtml = `<div class="bib-sec-grid">${EVIDENCE.secondaryReferences.map((s) => `<div class="bib-sec"><strong>${s.cite}:</strong> ${s.note}</div>`).join("")}</div>`;
    $("ev-bibliography").innerHTML = primHtml + secHtml;
  }

  // ---------------- TAB 6: MONTE CARLO & METHODOLOGY ----------------
  function randNormal() {
    let u = 0, v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function runMonteCarlo(res) {
    const runs = 1000, out = new Array(runs);
    // Precompute per-dept covariance adjustment so MC median matches exact task-level micro-sim
    const covRatios = res.deptAgg.map((row) => {
      const baseProd = row.hours * (row.sumA_H / row.hours) * (row.sumR_H / row.hours) * (row.sumAlpha_H / row.hours) * res.adjMult;
      return baseProd > 0 ? row.netH / baseProd : 1;
    });
    for (let i = 0; i < runs; i++) {
      const da = randNormal() * 0.06, dR = randNormal() * 0.07, dAl = randNormal() * 0.08;
      let savedH = 0, totH = 0;
      for (let d = 0; d < res.deptAgg.length; d++) {
        const row = res.deptAgg[d];
        if (state.deptFilter !== "ALL" && row.id !== state.deptFilter) continue;
        const aD = clip(row.sumA_H / row.hours + da, 0.05, 0.98);
        const rD = clip(row.sumR_H / row.hours + dR, 0.0, 1.0);
        const alD = clip(row.sumAlpha_H / row.hours + dAl, 0.0, 1.0);
        savedH += clip(aD * rD * alD * res.adjMult * covRatios[d], 0, 0.95) * row.hours;
        totH += row.hours;
      }
      out[i] = totH > 0 ? (savedH / totH) * 100 : 0; // % working time saved
    }
    out.sort((a, b) => a - b);
    const p10 = percentile(out, 0.10), p50 = percentile(out, 0.50), p90 = percentile(out, 0.90);
    $("mc-summary").innerHTML = `
      <div class="mc-box"><span>P10 Downside</span><strong>${p10.toFixed(1)}%</strong></div>
      <div class="mc-box p50"><span>P50 Median</span><strong>${p50.toFixed(1)}%</strong></div>
      <div class="mc-box"><span>P90 Upside</span><strong>${p90.toFixed(1)}%</strong></div>
    `;
    const bins = 22, minV = Math.floor(out[0]), maxV = Math.ceil(out[out.length - 1]);
    const span = Math.max(2, maxV - minV), counts = new Array(bins).fill(0);
    out.forEach((v) => counts[clip(Math.floor(((v - minV) / span) * bins), 0, bins - 1)]++);
    const maxC = Math.max(1, ...counts), W = 490, H = 200, pad = { l: 38, r: 14, t: 18, b: 32 };
    const cw = W - pad.l - pad.r, ch = H - pad.t - pad.b, bw = cw / bins;
    const x = (v) => pad.l + cw * ((v - minV) / span), y = (c) => pad.t + ch * (1 - c / (maxC * 1.15));
    let svg = `<svg viewBox="0 0 ${W} ${H}">`;
    counts.forEach((c, i) => {
      const mid = minV + ((i + 0.5) / bins) * span;
      svg += `<rect x="${pad.l + i * bw + 1}" y="${y(c)}" width="${Math.max(1, bw - 2)}" height="${H - pad.b - y(c)}" rx="2" fill="${mid < p10 ? "#F59E0B" : mid > p90 ? "#059669" : "#0070B8"}" fill-opacity="0.82"/>`;
    });
    [p10, p50, p90].forEach((pv, idx) => {
      svg += `<line x1="${x(pv)}" y1="${pad.t}" x2="${x(pv)}" y2="${H - pad.b}" stroke="#0F1E30" stroke-width="1.5" stroke-dasharray="3 3"/><text x="${x(pv)}" y="${pad.t - 4}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#0F1E30">${["P10", "P50", "P90"][idx]}</text>`;
    });
    for (let i = 0; i <= 4; i++) {
      const tv = minV + (span * i) / 4;
      svg += `<text x="${x(tv)}" y="${H - pad.b + 15}" text-anchor="middle" font-size="10" fill="#64748B">${tv.toFixed(0)}%</text>`;
    }
    svg += `</svg>`;
    $("chart-mc").innerHTML = svg;
  }

  function renderMethodologyLive(res) {
    $("elasticity-live").textContent =
`At active operating point (N = ${fmtInt(res.totalN)}, Avg Net Hrs/Wk = ${res.avgNetHrsWk.toFixed(1)}):

∂G / ∂ā      = +${res.sensA.toFixed(4)}   → +10 pp automation  ≈ +${(res.sensA * 10).toFixed(2)} pp saved (+${((res.sensA * 0.10 * res.totalHours) / HOURS_PER_FTE).toFixed(0)} FTE eq.)
∂G / ∂R̄      = +${res.sensR.toFixed(4)}   → +0.10 reg factor R ≈ +${(res.sensR * 10).toFixed(2)} pp saved (+${((res.sensR * 0.10 * res.totalHours) / HOURS_PER_FTE).toFixed(0)} FTE eq.)
∂G / ∂α_bank = +${res.sensAlpha.toFixed(4)}   → +10 pp adoption    ≈ +${(res.sensAlpha * 10).toFixed(2)} pp saved (+${((res.sensAlpha * 0.10 * res.totalHours) / HOURS_PER_FTE).toFixed(0)} FTE eq.)

Exact micro-sim G       = ${fmtPct(res.gAvg, 2)}  (Efficiency: ${fmtSignedPct(res.pAvg, 2)})
Naive product ā·R̄·ᾱ·adj = ${fmtPct(res.naiveProduct, 2)}
Cross-dept covariance   = ${fmtPP(res.covEffect * 100, 2)}`;
  }

  // ---------------- EXPORTS ----------------
  function downloadBlob(content, filename, mime) {
    const blob = new Blob([content], { type: mime }), url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function exportEmployeesCSV(rows, filename) {
    const hdr = "employee_id,dept_id,dept_name,role_band,prep_tier,fte,annual_hours,weighted_a,weighted_R,adoption_alpha,time_saved_g,efficiency_gain_p,hours_saved_wk,hours_saved_yr\n";
    downloadBlob(hdr + rows.map((e) => `${e.id},${e.deptId},"${e.dept}","${e.band}","${e.prepLabel}",${e.fte.toFixed(2)},${e.hours.toFixed(1)},${e.wA.toFixed(4)},${e.wR.toFixed(4)},${e.alphaI.toFixed(4)},${e.g.toFixed(4)},${e.p.toFixed(4)},${e.savedWk.toFixed(2)},${e.savedH.toFixed(1)}`).join("\n"), filename, "text/csv;charset=utf-8");
  }
  function exportTasksCSV() {
    const hdr = "dept_id,dept_name,task_id,task_name,eu_ai_act_tier,autonomy,a_auto_rate,w_task_share,R_reg_factor,task_time_red_pct,task_eff_gain_pct,total_g_share,hours_saved_yr\n";
    const lines = [];
    DEPTS.forEach((d, dIdx) => {
      const da = lastResults.deptAgg[dIdx];
      state.tasks[dIdx].forEach((t, k) => {
        const tk = da.tasks[k], tr = tk.wH > 0 ? tk.netH / tk.wH : 0;
        const tEff = tr < 0.99 ? tr / (1 - tr) : 0;
        lines.push(`${d.id},"${d.short}",${t.id},"${t.name}",${t.tier},${t.autonomy},${t.a.toFixed(3)},${t.w.toFixed(3)},${t.R.toFixed(3)},${(tr * 100).toFixed(2)},${(tEff * 100).toFixed(2)},${((tk.netH / da.hours) * 100).toFixed(2)},${tk.netH.toFixed(1)}`);
      });
    });
    downloadBlob(hdr + lines.join("\n"), "kfw_ai_task_time_savings.csv", "text/csv;charset=utf-8");
  }
  function exportSummaryJSON() {
    const r = lastResults;
    downloadBlob(JSON.stringify({
      model: "KfW AI Time-Savings & Efficiency Model (a × w × R × α)",
      dataset: DATA.meta,
      parameters: { mode: state.mode, preset: state.preset, deptFilter: state.deptFilter, adoptionRate: state.adoption, autoDeltaPP: state.autoDeltaPP, regDeltaPP: state.regDeltaPP, mixMode: state.mixMode, qaOverhead: state.qaOverhead, realization: state.realization, reskillLift: state.reskillLift },
      summary: { employees: r.totalN, avgR: Number(r.avgR.toFixed(3)), timeSavedPct: Number((r.gAvg * 100).toFixed(2)), efficiencyGainPct: Number((r.pAvg * 100).toFixed(2)), hrsSavedPerEmpWk: Number(r.hrsSavedPerEmpWk.toFixed(2)), totalHoursSavedYr: Math.round(r.netHours), fteEquiv: Number(r.fteEquiv.toFixed(1)) },
      departments: r.deptAgg.map((d) => ({ id: d.id, name: d.name, headcount: d.n, avgR: Number((d.sumR_H / d.hours).toFixed(3)), timeSavedPct: Number(((d.netH / d.hours) * 100).toFixed(2)), hrsSavedPerEmpWk: Number(((d.netH / d.n) / 52).toFixed(2)), fteEquiv: Number((d.netH / HOURS_PER_FTE).toFixed(1)) })),
    }, null, 2), "kfw_ai_time_savings_summary.json", "application/json");
  }

  // ---------------- ORCHESTRATION ----------------
  function updateAll() {
    const res = runSimulation();
    lastResults = res;
    updateControlLabels(res);
    renderKPIs(res);
    if (state.activeTab === "overview") {
      renderWorkedTaskCalculator(res);
      renderWaterfall(res);
      renderInsights(res);
      renderDeptBars(res);
      renderSimpleBars("chart-locations", res.locAgg, "#0070B8");
      renderSimpleBars("chart-bands", res.bandAgg, "#009EE3");
    } else if (state.activeTab === "departments") {
      renderDepartmentMatrix(res);
    } else if (state.activeTab === "sensitivity") {
      renderSensitivityTab(res);
    } else if (state.activeTab === "employees") {
      renderEmployeeExplorer(res);
    } else if (state.activeTab === "evidence") {
      renderEvidenceTab(res);
    } else if (state.activeTab === "methodology") {
      renderMethodologyLive(res);
      runMonteCarlo(res);
    }
  }

  function initControls() {
    const sel = $("dept-filter");
    DEPTS.forEach((d) => { const opt = document.createElement("option"); opt.value = d.id; opt.textContent = `${d.name} (${d.headcount.toLocaleString()})`; sel.appendChild(opt); });
    sel.addEventListener("change", () => { state.deptFilter = sel.value; if (sel.value !== "ALL") state.selectedTaskDept = sel.value; state.empPage = 1; updateAll(); });

    document.querySelectorAll(".ex-pill").forEach((b) => b.addEventListener("click", () => {
      state.calcTask = { dept: b.dataset.dept, k: +b.dataset.k };
      renderWorkedTaskCalculator(lastResults);
    }));

    const taskSel = $("calc-task-select");
    if (taskSel) {
      DEPTS.forEach((d) => {
        const og = document.createElement("optgroup");
        og.label = d.name;
        d.tasks.forEach((t, k) => {
          const opt = document.createElement("option");
          opt.value = `${d.id}:${k}`;
          opt.textContent = `${d.short}: ${t.name} (a=${Math.round(t.a * 100)}%, R=${t.R.toFixed(2)})`;
          og.appendChild(opt);
        });
        taskSel.appendChild(og);
      });
      taskSel.addEventListener("change", () => {
        const [dept, k] = taskSel.value.split(":");
        state.calcTask = { dept, k: +k };
        renderWorkedTaskCalculator(lastResults);
      });
    }
    document.querySelectorAll(".mode-btn").forEach((b) => b.addEventListener("click", () => { state.mode = b.dataset.mode; updateAll(); }));
    document.querySelectorAll(".preset-btn").forEach((b) => b.addEventListener("click", () => {
      const p = PRESETS[b.dataset.preset]; if (!p) return;
      state.preset = b.dataset.preset; state.adoption = p.adoption; state.autoDeltaPP = p.autoDeltaPP;
      state.regDeltaPP = p.regDeltaPP; state.qaOverhead = p.qaOverhead; state.realization = p.realization;
      state.reskillLift = p.reskillLift ?? 0; state.mixMode = "baseline"; state.tasks = cloneBaseTasks();
      renderedTaskDept = null;
      updateAll();
    }));

    $("btn-reset").addEventListener("click", () => {
      state.mode = "pure"; state.preset = "base"; state.deptFilter = "ALL"; $("dept-filter").value = "ALL";
      state.adoption = 0.45; state.regDeltaPP = 0; state.autoDeltaPP = 0; state.mixMode = "baseline";
      state.qaOverhead = 0.14; state.realization = 0.85; state.reskillLift = 0; state.tasks = cloneBaseTasks();
      renderedTaskDept = null;
      state.calcTask = { dept: "HR", k: 0 }; state.empPage = 1; updateAll();
    });
    $("btn-reset-tasks").addEventListener("click", () => { state.tasks = cloneBaseTasks(); renderedTaskDept = null; updateAll(); });

    $("sl-auto").addEventListener("input", (e) => { state.autoDeltaPP = +e.target.value; state.preset = "custom"; updateAll(); });
    $("sl-reg").addEventListener("input", (e) => { state.regDeltaPP = +e.target.value; state.preset = "custom"; updateAll(); });
    $("sl-adoption").addEventListener("input", (e) => { state.adoption = +e.target.value / 100; state.preset = "custom"; updateAll(); });
    $("sl-mix").addEventListener("change", (e) => { state.mixMode = e.target.value; state.preset = "custom"; updateAll(); });
    $("sl-qa").addEventListener("input", (e) => { state.qaOverhead = +e.target.value / 100; updateAll(); });
    $("sl-real").addEventListener("input", (e) => { state.realization = +e.target.value / 100; updateAll(); });
    $("sl-reskill").addEventListener("input", (e) => { state.reskillLift = +e.target.value / 100; updateAll(); });
    $("sl-smax").addEventListener("input", (e) => { state.scMax = +e.target.value / 100; renderSCurve(); });
    $("sl-st0").addEventListener("input", (e) => { state.scT0 = +e.target.value; renderSCurve(); });
    $("sl-sk").addEventListener("input", (e) => { state.scK = +e.target.value; renderSCurve(); });

    document.querySelectorAll(".tab-btn").forEach((btn) => btn.addEventListener("click", () => {
      state.activeTab = btn.dataset.tab;
      document.querySelectorAll(".tab-btn").forEach((b) => { b.classList.toggle("active", b === btn); b.setAttribute("aria-selected", String(b === btn)); });
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${state.activeTab}`));
      updateAll();
    }));

    $("emp-search").addEventListener("input", (e) => { state.empSearch = e.target.value; state.empPage = 1; renderEmployeeTable(lastResults); });
    $("emp-sort").addEventListener("change", (e) => { state.empSort = e.target.value; state.empPage = 1; renderEmployeeTable(lastResults); });
    $("page-prev").addEventListener("click", () => { state.empPage -= 1; renderEmployeeTable(lastResults); });
    $("page-next").addEventListener("click", () => { state.empPage += 1; renderEmployeeTable(lastResults); });

    $("btn-export-quick").addEventListener("click", () => exportEmployeesCSV(lastResults.empRecords, "kfw_ai_time_savings_9000.csv"));
    $("btn-exp-all-emp").addEventListener("click", () => exportEmployeesCSV(lastResults.empRecords, "kfw_ai_time_savings_9000.csv"));
    $("btn-export-filtered").addEventListener("click", () => exportEmployeesCSV(getFilteredSortedEmployees(lastResults), "kfw_ai_time_savings_filtered.csv"));
    $("btn-exp-tasks").addEventListener("click", exportTasksCSV);
    $("btn-exp-json").addEventListener("click", exportSummaryJSON);
    $("btn-run-mc").addEventListener("click", () => runMonteCarlo(lastResults));

    bindScatterHover();
    window.addEventListener("resize", () => { if (state.activeTab === "employees" && lastResults) renderScatterCanvas(lastResults); });
  }

  initControls();
  updateAll();
})();
