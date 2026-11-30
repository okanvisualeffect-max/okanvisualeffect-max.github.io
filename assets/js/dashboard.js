/* Rapport interactif « Retail Analytics 360 » : 5 pages, filtrage croisé, RLS simulée, prévision.
   Toutes les valeurs proviennent des agrégats exportés par le pipeline (data/agg_*.json, couche gold). */
(function () {
  const { loadJSON, fmt } = OR, { h } = Viz;
  const MFR = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  const SHORT = { "Île-de-France": "IdF", "Hauts-de-France": "HdF", Normandie: "Norm.", "Grand Est": "Grand Est", Bretagne: "Bret.", "Pays de la Loire": "PdL", "Centre-Val de Loire": "CVL", "Bourgogne-Franche-Comté": "BFC", "Nouvelle-Aquitaine": "N-Aq.", "Auvergne-Rhône-Alpes": "ARA", Occitanie: "Occ.", "Provence-Alpes-Côte d'Azur": "PACA", Corse: "Corse" };
  const NM = 34, LAST = 33;
  let M, S, P, C, PIPE, DQ;                       // meta, ventes, produits, clients, pipeline, qualité
  const st = { year: 2026, region: null, channel: null, cat: null, seg: null, page: 0, role: "dir" };
  const tableMode = new Set();
  const DIMROW = { region: 1, cat: 2, channel: 3, seg: 4 };
  const RLS_ROLES = [["dir", "Direction : toutes les régions"], ["reg:3", "Responsable régional · Occitanie"], ["reg:9", "Responsable régional · Bretagne"], ["reg:12", "Responsable régional · Corse"]];

  /* ── Moteur d'agrégation (équivalent d'un contexte de filtre DAX) ─────── */
  const acc = () => ({ rev: 0, cost: 0, qty: 0, ord: 0, ret: 0, shp: 0, lat: 0, disc: 0 });
  const rls = () => (st.role === "dir" ? null : +st.role.split(":")[1]);
  const range = (y) => (y === "all" ? [0, LAST] : [(y - 2024) * 12, Math.min((y - 2024) * 12 + 11, LAST)]);
  const pyRange = (y) => (y === "all" || y === 2024 ? null : range(y).map((m) => m - 12));
  function pass(r, ignore) {
    const lock = rls();
    if (lock != null && r[1] !== lock) return false;                                       // RLS : toujours appliquée
    for (const k in DIMROW) { if (k === "region" && lock != null) continue; if (ignore && ignore.includes(k)) continue; if (st[k] != null && r[DIMROW[k]] !== st[k]) return false; }
    return true;
  }
  function scan(mr, ignore, keyFn) {
    const t = acc(), g = new Map();
    for (const r of S) {
      if (r[0] < mr[0] || r[0] > mr[1] || !pass(r, ignore)) continue;
      const a = [["rev", 5], ["cost", 6], ["qty", 7], ["ord", 8], ["ret", 9], ["shp", 10], ["lat", 11], ["disc", 12]];
      let o = null; if (keyFn) { const k = keyFn(r); o = g.get(k); if (!o) g.set(k, (o = acc())); }
      for (const [n, i] of a) { t[n] += r[i]; if (o) o[n] += r[i]; }
    }
    return keyFn ? g : t;
  }
  const margin = (t) => (t.rev ? (t.rev - t.cost) / t.rev : 0), aov = (t) => (t.ord ? t.rev / t.ord : 0), retRate = (t) => (t.rev ? t.ret / t.rev : 0), onTime = (t) => (t.shp ? 1 - t.lat / t.shp : 1);
  const monthly = (ignore) => { const g = scan([0, LAST], ignore, (r) => r[0]); return Array.from({ length: NM }, (_, m) => g.get(m) || acc()); };
  const cur = () => range(st.year), py = () => pyRange(st.year);
  const periodLabel = () => (st.year === "all" ? "janv. 2024 à oct. 2026" : st.year === 2026 ? "janv. à oct. 2026" : "" + st.year);
  const pyLabel = () => (st.year === 2026 ? "vs janv. à oct. 2025" : st.year === 2025 ? "vs 2024" : "");

  /* ── Composants ───────────────────────────────────────────────────────── */
  function vis({ title, sub, cls = "c6", body, table, extra }) {
    const el = h("div", { class: "vis " + cls }), head = h("div", { class: "vis-h" }, [h("div", {}, [h("h4", { text: title }), sub ? h("small", { text: sub }) : null])]);
    const bodyEl = h("div", { class: "vis-body" });
    if (table) {
      const tb = h("button", { type: "button", title: "Afficher / masquer la vue tableau", "aria-label": "Vue tableau", "aria-pressed": tableMode.has(title) }, [Viz.svg("svg", { width: 15, height: 15, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", "stroke-width": 1.5, "aria-hidden": "true" }, [Viz.svg("rect", { x: 2, y: 2.5, width: 12, height: 11, rx: 2.5 }), Viz.svg("path", { d: "M2 6.5h12M2 10h12M6.5 6.5v7" })])]);
      const draw = () => { bodyEl.replaceChildren(); if (tableMode.has(title)) bodyEl.append(tableEl(table())); else body(bodyEl); tb.setAttribute("aria-pressed", tableMode.has(title)); };
      tb.addEventListener("click", () => { tableMode.has(title) ? tableMode.delete(title) : tableMode.add(title); draw(); });
      head.append(h("div", { class: "vis-tools" }, [tb])); el.append(head, bodyEl); draw();
    } else { el.append(head, bodyEl); body(bodyEl); }
    if (extra) el.append(extra);
    return el;
  }
  function tableEl({ cols, rows }) {
    const t = h("table", { class: "dtable" }), tr = h("tr");
    cols.forEach((c) => tr.append(h("th", { text: c }))); t.append(h("thead", {}, [tr]));
    const tb = h("tbody"); rows.forEach((r) => tb.append(h("tr", {}, r.map((c) => h("td", { text: c }))))); t.append(tb);
    return h("div", { style: "max-height:260px;overflow:auto" }, [t]);
  }
  function kpi({ label, value, delta, goodUp = true, deltaTxt, hero, sparkVals, cls = "c3", plain }) {
    if (plain) return h("div", { class: "vis kpi " + cls }, [h("div", { class: "lbl", text: label }), h("div", { class: "val", text: value })]);
    let d = h("span", { class: "delta flat", text: "pas de période de comparaison" });
    if (delta != null && isFinite(delta)) { const good = goodUp ? delta >= 0 : delta <= 0; d = h("span", { class: "delta " + (Math.abs(delta) < 0.0005 ? "flat" : good ? "good" : "bad"), text: (/^[+−-]/.test(deltaTxt(delta)) ? "" : delta >= 0 ? "+" : "−") + deltaTxt(delta) }); }
    const el = h("div", { class: "vis kpi " + cls + (hero ? " hero-kpi" : "") }, [h("div", { class: "lbl", text: label }), h("div", { class: "val", text: value }), h("div", {}, [d, h("span", { class: "muted", style: "font-size:12px", text: pyLabel() ? "  " + pyLabel() : "" })])]);
    if (sparkVals && sparkVals.length > 2) { const sp = h("div", { class: "spark" }); el.append(sp); Viz.spark(sp, sparkVals); }
    return el;
  }
  const toggle = (k, v) => { st[k] = st[k] === v ? null : v; render(); };
  const empty = (el, msg) => el.append(h("p", { class: "muted", style: "padding:24px 4px", text: msg }));
  const regName = (i) => (M.regions[i] === "Inconnue" ? "(Non renseignée)" : M.regions[i]);
  const dpct = (a, b) => (b ? a / b - 1 : null);

  /* ── Prévision saisonnière : N-1 × tendance 6 mois, bande à ±1,28 σ ───── */
  function forecast(m) {
    const ratios = []; for (let i = 22; i <= 33; i++) if (m[i - 12] > 0) ratios.push(m[i] / m[i - 12]);
    if (ratios.length < 8 || m.slice(22).reduce((a, b) => a + b, 0) < 5000) return null;
    const g = ratios.slice(-6).reduce((a, b) => a + b, 0) / 6, last10 = ratios.slice(-10), mu = last10.reduce((a, b) => a + b, 0) / last10.length;
    const sd = Math.sqrt(last10.reduce((a, b) => a + (b - mu) ** 2, 0) / last10.length);
    return [34, 35].map((k) => { const base = m[k - 12]; return { f: base * g, lo: Math.max(0, base * (g - 1.28 * sd)), hi: base * (g + 1.28 * sd) }; });
  }

  /* ═══════════════════════════ PAGES ═══════════════════════════════════ */
  const pages = [
    ["Vue d'ensemble", pageOverview], ["Performance commerciale", pagePerf], ["Produits", pageProducts], ["Clients", pageCustomers], ["Opérations & qualité", pageOps],
  ];

  function pageOverview(cv) {
    const T = scan(cur()), Tp = py() ? scan(py()) : null, mon = monthly();
    const mr = cur(), sp = mon.slice(Math.max(mr[0], mr[1] - 11), mr[1] + 1).map((x) => x.rev);
    cv.append(
      kpi({ label: "Chiffre d'affaires net", value: fmt.eurK(T.rev), delta: Tp && dpct(T.rev, Tp.rev), deltaTxt: fmt.signedPct, hero: true, cls: "c4", sparkVals: sp }),
      vis({ title: "Analyse automatique", sub: "Texte généré à partir des filtres courants (équivalent « smart narrative »)", cls: "c8", body: (el) => narrative(el, T, Tp) }),
      kpi({ label: "Marge brute", value: fmt.pct(margin(T)), delta: Tp && margin(T) - margin(Tp), deltaTxt: (d) => fmt.n1(Math.abs(d) * 100) + " pt" }),
      kpi({ label: "Commandes", value: fmt.num(T.ord), delta: Tp && dpct(T.ord, Tp.ord), deltaTxt: fmt.signedPct }),
      kpi({ label: "Panier moyen", value: fmt.eur(aov(T)), delta: Tp && dpct(aov(T), aov(Tp)), deltaTxt: fmt.signedPct }),
      kpi({ label: "Taux de retour", value: fmt.pct(retRate(T)), delta: Tp && retRate(T) - retRate(Tp), goodUp: false, deltaTxt: (d) => fmt.n1(Math.abs(d) * 100) + " pt" }),
      trendVis(mon),
      channelVis(),
      categoryVis(), regionMapVis(), segmentVis(),
    );
  }

  function narrative(el, T, Tp) {
    if (!T.rev) return empty(el, "Aucune vente pour cette sélection.");
    const top = (g, name) => [...g.entries()].sort((a, b) => b[1].rev - a[1].rev)[0];
    const ch = top(scan(cur(), ["channel"], (r) => r[3])), ca = top(scan(cur(), ["cat"], (r) => r[2])), rg = top(scan(cur(), ["region"], (r) => r[1]));
    const mm = monthly(), mr = cur(); let best = mr[0]; for (let m = mr[0]; m <= mr[1]; m++) if (mm[m].rev > mm[best].rev) best = m;
    const parts = [];
    const add = (...xs) => xs.forEach((x) => parts.push(x));
    add("Sur ", { b: periodLabel() }, ", le chiffre d'affaires net atteint ", { b: fmt.eurK(T.rev) });
    if (Tp) add(", soit ", { b: fmt.signedPct(T.rev / Tp.rev - 1) }, " " + pyLabel().replace("vs", "par rapport à") );
    add(". Le canal ", { b: M.channels[ch[0]] }, " est le premier (", { b: fmt.pct0(ch[1].rev / T.rev) }, "), la catégorie ", { b: M.categories[ca[0]] }, " pèse ", { b: fmt.pct0(ca[1].rev / T.rev) }, " du CA");
    if (rls() == null) add(" et ", { b: regName(rg[0]) }, " reste la première région (", { b: fmt.pct0(rg[1].rev / T.rev) }, ")");
    add(". Le taux de marge s'établit à ", { b: fmt.pct(margin(T)) });
    if (Tp) { const d = (margin(T) - margin(Tp)) * 100; add(" (", { b: (d >= 0 ? "+" : "−") + fmt.n1(Math.abs(d)) + " pt" }, ")"); }
    add(". Meilleur mois : ", { b: MFR[+M.months[best].slice(5) - 1] + " " + M.months[best].slice(0, 4) }, " avec ", { b: fmt.eurK(mm[best].rev) }, ". ", "Le taux de retour est de ", { b: fmt.pct(retRate(T)) }, ".");
    const p = h("p", { class: "narrative" }); parts.forEach((x) => p.append(typeof x === "string" ? document.createTextNode(x) : h("b", { text: x.b })));
    el.append(p, h("p", { class: "note", text: "Filtres actifs : " + activeFilterText() }));
  }
  const activeFilterText = () => { const a = []; if (st.region != null || rls() != null) a.push("région = " + regName(rls() ?? st.region)); if (st.channel != null) a.push("canal = " + M.channels[st.channel]); if (st.cat != null) a.push("catégorie = " + M.categories[st.cat]); if (st.seg != null) a.push("segment = " + M.segments[st.seg]); return a.join(" · ") || "aucun (toutes les données)"; };

  function trendVis(mon) {
    return vis({
      title: "Évolution du chiffre d'affaires", sub: "Mensuel · N-1 en gris · prévision = N-1 × tendance des 6 derniers mois (bande à 80 %)", cls: "c8",
      table: () => ({ cols: ["Mois", "CA net"], rows: mon.map((x, i) => [M.months[i], fmt.eur(x.rev)]) }),
      body: (el) => {
        const fc = forecast(mon.map((x) => x.rev)), y = st.year;
        let x, series, xTick, xFull;
        const lab = (k) => MFR[k % 12] + " " + (2024 + Math.floor(k / 12));
        if (y === "all") {
          const n = fc ? 36 : 34; x = Array.from({ length: n }, (_, k) => lab(k));
          const c0 = Viz.theme().s[0];
          series = [{ name: "Réalisé", short: "Réalisé", color: c0, values: mon.map((m) => m.rev).concat(fc ? [null, null] : []), area: true }];
          if (fc) series.push({ name: "Prévision", short: "Prévision", color: c0, values: [...Array(33).fill(null), mon[33].rev, fc[0].f, fc[1].f], dashed: true, band: [[...Array(33).fill(null), mon[33].rev, fc[0].lo, fc[1].lo], [...Array(33).fill(null), mon[33].rev, fc[0].hi, fc[1].hi]] });
          xTick = (k) => (k % 12 === 0 ? "" + (2024 + k / 12) : ""); xFull = lab;
        } else {
          const [a, b] = range(y), pr = pyRange(y); x = MFR.slice(); xFull = (k) => MFR[k] + " " + y; xTick = (k) => MFR[k];
          const c0 = Viz.theme().s[0];
          series = [{ name: "" + y, short: "" + y, color: c0, values: Array.from({ length: 12 }, (_, k) => (a + k <= b ? mon[a + k].rev : null)), area: true }];
          if (pr) series.unshift({ name: y - 1 + " (N-1)", short: y - 1 + "", color: Viz.theme().muted, values: Array.from({ length: 12 }, (_, k) => mon[pr[0] + k].rev) });
          if (y === 2026 && fc) { const o = mon[33].rev; series.push({ name: "Prévision nov. et déc.", short: "Prévision", color: c0, values: [...Array(9).fill(null), o, fc[0].f, fc[1].f], dashed: true, band: [[...Array(9).fill(null), o, fc[0].lo, fc[1].lo], [...Array(9).fill(null), o, fc[0].hi, fc[1].hi]] }); }
        }
        Viz.line(el, { x, series, fmt: fmt.eurK, xTick, xFull, height: 250, aria: "Évolution mensuelle du CA" });
      },
    });
  }

  function channelVis() {
    return vis({
      title: "Répartition par canal", sub: "Part du CA net · clic pour filtrer", cls: "c4",
      table: () => { const g = scan(cur(), ["channel"], (r) => r[3]); return { cols: ["Canal", "CA net", "Part"], rows: M.channels.map((c, i) => [c, fmt.eur((g.get(i) || acc()).rev), fmt.pct((g.get(i) || acc()).rev / [...g.values()].reduce((a, b) => a + b.rev, 0) || 0)]) }; },
      body: (el) => {
        const g = scan(cur(), ["channel"], (r) => r[3]), tot = [...g.values()].reduce((a, b) => a + b.rev, 0); if (!tot) return empty(el, "Aucune vente.");
        const T = Viz.theme(), bar = h("div", { class: "segbar", role: "group", "aria-label": "Répartition par canal" });
        M.channels.forEach((c, i) => { const v = (g.get(i) || acc()).rev; if (!v) return; const share = v / tot, col = T.s[i];
          const d = h("div", { style: `width:${(share * 100).toFixed(2)}%;background:${col};color:${Viz.onFill(col)};opacity:${st.channel != null && st.channel !== i ? 0.35 : 1};cursor:pointer`, tabindex: 0, role: "button", "aria-label": `${c} ${fmt.pct0(share)}` });
          if (share > 0.12) d.textContent = fmt.pct0(share);
          d.addEventListener("click", () => toggle("channel", i)); d.addEventListener("keydown", (e) => { if (e.key === "Enter") toggle("channel", i); });
          const tip = () => ({ title: c, rows: [{ key: col, name: "CA net", value: fmt.eurK(v) }, { key: col, name: "Part", value: fmt.pct(share) }, { key: col, name: "Marge", value: fmt.pct(margin(g.get(i))) }] });
          d.addEventListener("pointermove", (e) => Viz.Tip.show(e.clientX, e.clientY, tip())); d.addEventListener("pointerleave", Viz.Tip.hide); bar.append(d); });
        el.append(bar, Viz.legend(M.channels.map((c, i) => ({ name: c + " · " + fmt.eurK((g.get(i) || acc()).rev), color: T.s[i] }))));
        const gm = scan([0, LAST], ["channel"], (r) => r[0] * 10 + r[3]), tm = Array.from({ length: NM }, (_, m) => M.channels.reduce((a, _c, i) => a + (gm.get(m * 10 + i) || acc()).rev, 0));
        el.append(h("div", { class: "note", style: "margin:14px 0 2px", text: "Part de chaque canal dans le CA, par mois" }));
        const lc = h("div"); el.append(lc);
        Viz.line(lc, { x: M.months.map((m) => MFR[+m.slice(5) - 1] + " " + m.slice(2, 4)), xTick: (i) => (M.months[i].endsWith("-01") ? M.months[i].slice(0, 4) : ""), height: 170, fmt: fmt.pct, fmtAxis: fmt.pct0,
          series: M.channels.map((c, i) => ({ name: c, short: c === "Marketplace" ? "Mkp" : c, color: T.s[i], values: tm.map((t, m) => (t ? (gm.get(m * 10 + i) || acc()).rev / t : null)) })), aria: "Part de chaque canal par mois" });
      },
    });
  }

  function categoryVis() {
    return vis({
      title: "CA par catégorie", sub: "Clic pour filtrer · marge à droite", cls: "c4",
      table: () => { const g = scan(cur(), ["cat"], (r) => r[2]); return { cols: ["Catégorie", "CA net", "Marge"], rows: M.categories.map((c, i) => [c, fmt.eur((g.get(i) || acc()).rev), fmt.pct(margin(g.get(i) || acc()))]) }; },
      body: (el) => {
        const g = scan(cur(), ["cat"], (r) => r[2]), items = M.categories.map((c, i) => ({ id: i, label: c, value: (g.get(i) || acc()).rev, t: g.get(i) || acc() })).sort((a, b) => b.value - a.value);
        Viz.barH(el, items, { fmt: fmt.eurK, selected: st.cat, onClick: (d) => toggle("cat", d.id), sub: (d) => "marge " + fmt.pct0(margin(d.t)), valueW: 128, measure: "CA net", extra: (d) => [{ name: "Marge brute", value: fmt.pct(margin(d.t)) }, { name: "Quantités", value: fmt.num(d.t.qty) }], aria: "CA par catégorie" });
      },
    });
  }

  function regionMapVis() {
    const g = scan(cur(), ["region"], (r) => r[1]);
    return vis({
      title: "Carte des régions", sub: "Cartogramme en tuiles · intensité = CA net · clic pour filtrer", cls: "c4",
      table: () => ({ cols: ["Région", "CA net"], rows: M.regions.map((r, i) => [regName(i), fmt.eur((g.get(i) || acc()).rev)]) }),
      body: (el) => {
        const T = Viz.theme(), vals = M.regions.slice(0, 13).map((r, i) => (g.get(i) || acc()).rev), mx = Math.max(...vals, 1), grid = h("div", { class: "tiles", style: "grid-template-columns:repeat(4,1fr);grid-template-rows:repeat(5,52px)" });
        M.regions.slice(0, 13).forEach((r, i) => {
          const [gx, gy] = M.tile_grid[r], v = vals[i], bg = v ? Viz.ramp(v / mx, T) : "transparent", fg = v ? Viz.onFill(bg) : "var(--ink-3)";
          const t = h("div", { class: "tile" + (st.region === i ? " sel" : ""), style: `grid-column:${gx + 1};grid-row:${gy + 1};background:${bg};color:${fg};${v ? "" : "border:1px dashed var(--border);cursor:default"}`, tabindex: v ? 0 : -1, role: "button", "aria-label": `${r} ${fmt.eurK(v)}` }, [h("span", {}, [SHORT[r], h("small", { text: v ? fmt.eurK(v) : "🔒" })])]);
          if (v) { t.addEventListener("click", () => rls() == null && toggle("region", i)); t.addEventListener("keydown", (e) => { if (e.key === "Enter" && rls() == null) toggle("region", i); });
            t.addEventListener("pointermove", (e) => Viz.Tip.show(e.clientX, e.clientY, { title: r, rows: [{ key: bg, name: "CA net", value: fmt.eur(v) }, { key: bg, name: "Marge", value: fmt.pct(margin(g.get(i))) }, { key: bg, name: "Commandes", value: fmt.num(g.get(i).ord) }] })); t.addEventListener("pointerleave", Viz.Tip.hide); }
          grid.append(t);
        });
        const lg = h("div", { class: "legend", style: "align-items:center" }, [h("span", { text: "faible" }), h("i", { style: `width:90px;height:8px;border-radius:2px;background:linear-gradient(90deg,${Viz.ramp(0, T)},${Viz.ramp(1, T)})` }), h("span", { text: "élevé" })]);
        el.append(grid, lg);
      },
    });
  }

  function segmentVis() {
    return vis({
      title: "CA par segment client", sub: "Clic pour filtrer", cls: "c4",
      table: () => { const g = scan(cur(), ["seg"], (r) => r[4]); return { cols: ["Segment", "CA net", "Panier moyen"], rows: M.segments.map((s, i) => [s, fmt.eur((g.get(i) || acc()).rev), fmt.eur(aov(g.get(i) || acc()))]) }; },
      body: (el) => {
        const g = scan(cur(), ["seg"], (r) => r[4]), items = M.segments.map((s, i) => ({ id: i, label: s, value: (g.get(i) || acc()).rev, t: g.get(i) || acc() })).filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
        Viz.barH(el, items, { fmt: fmt.eurK, selected: st.seg, onClick: (d) => toggle("seg", d.id), sub: (d) => "panier " + fmt.eur(aov(d.t)), valueW: 130, measure: "CA net", aria: "CA par segment" });
      },
    });
  }

  /* ── Page 2 : performance commerciale ─────────────────────────────────── */
  function pagePerf(cv) {
    const pr = py();
    cv.append(vis({
      title: "Pont de CA : période précédente → période courante", sub: pr ? "Contribution de chaque catégorie à la variation (bleu = hausse, rouge = baisse)" : "", cls: "c7",
      table: () => bridge() ? { cols: ["Étape", "Valeur"], rows: bridge().map((b) => [b.label, fmt.eur(b.value)]) } : { cols: ["Info"], rows: [["Choisir 2025 ou 2026"]] },
      body: (el) => { const b = bridge(); if (!b) return empty(el, "Choisissez 2025 ou 2026 pour comparer à la période précédente."); Viz.waterfall(el, { steps: b, fmt: fmt.eurK, height: 400, aria: "Pont de chiffre d'affaires" }); el.append(h("p", { class: "note", text: "Le filtre catégorie est volontairement ignoré ici pour conserver le pont complet." })); },
    }), vis({
      title: "Croissance par région", sub: pr ? "Variation A/A du CA net · même période" : "", cls: "c5",
      table: () => ({ cols: ["Région", "A/A"], rows: regGrowth().map((d) => [d.label, fmt.signedPct(d.value)]) }),
      body: (el) => { if (!pr) return empty(el, "Choisissez 2025 ou 2026 pour afficher la croissance."); const items = regGrowth(); if (!items.length) return empty(el, "Pas de données."); Viz.barDiv(el, items, { fmt: (v) => fmt.signedPct(v).replace(/^[+−]/, ""), selected: st.region, onClick: (d) => rls() == null && toggle("region", d.id), measure: "Variation A/A", aria: "Croissance par région" }); },
    }), matrixVis());
  }
  function bridge() {
    const pr = py(); if (!pr) return null;
    const a = scan(pr, ["cat"], (r) => r[2]), b = scan(cur(), ["cat"], (r) => r[2]);
    const SHC = {"Électronique":"Électro.","Maison & Déco":"Maison","Mode":"Mode","Sport & Outdoor":"Sport","Beauté & Santé":"Beauté","Jeux & Loisirs":"Jeux"};
    const steps = M.categories.map((c, i) => ({ label: c, short: SHC[c], full: c, value: (b.get(i) || acc()).rev - (a.get(i) || acc()).rev })).sort((x, y) => Math.abs(y.value) - Math.abs(x.value));
    const ta = [...a.values()].reduce((s, x) => s + x.rev, 0), tb = [...b.values()].reduce((s, x) => s + x.rev, 0);
    return [{ label: st.year === 2026 ? "CA N-1 (janv. à oct.)" : "CA " + (st.year - 1), short: "N-1", value: ta, total: true }, ...steps, { label: "CA " + st.year, short: "" + st.year, value: tb, total: true }];
  }
  function regGrowth() {
    const a = scan(py(), ["region"], (r) => r[1]), b = scan(cur(), ["region"], (r) => r[1]), out = [];
    M.regions.forEach((r, i) => { const x = a.get(i), y = b.get(i); if (x && y && x.rev > 500 && M.regions[i] !== "Inconnue") out.push({ id: i, label: regName(i), value: y.rev / x.rev - 1 }); });
    return out.sort((p, q) => q.value - p.value);
  }
  function matrixVis() {
    return vis({
      title: "Matrice région × catégorie", sub: "CA net · intensité = poids · clic sur un en-tête pour filtrer", cls: "c12",
      body: (el) => {
        const g = scan(cur(), ["region", "cat"], (r) => r[1] * 10 + r[2]), T = Viz.theme(), cell = (r, c) => g.get(r * 10 + c) || acc();
        const vals = []; for (let r = 0; r < 13; r++) for (let c = 0; c < 6; c++) vals.push(cell(r, c).rev); const mx = Math.max(...vals, 1);
        const gr = scan(cur(), ["region", "cat"], (r) => r[1]), gc = scan(cur(), ["region", "cat"], (r) => r[2]), gp = py() ? scan(py(), ["region", "cat"], (r) => r[1]) : null;
        const t = h("table", { class: "dtable" }), hr = h("tr", {}, [h("th", { text: "Région" })]);
        M.categories.forEach((c, i) => { const th = h("th", { text: c, style: "cursor:pointer" + (st.cat === i ? ";color:var(--ink);box-shadow:inset 0 -2px var(--s1)" : ""), tabindex: 0 }); th.addEventListener("click", () => toggle("cat", i)); hr.append(th); });
        ["Total", "Marge", "A/A"].forEach((c) => hr.append(h("th", { text: c }))); t.append(h("thead", {}, [hr]));
        const tb = h("tbody");
        for (let r = 0; r < 13; r++) {
          const tot = gr.get(r) || acc(), lock = rls() != null && rls() !== r;
          const th = h("td", { text: regName(r), style: "cursor:pointer;font-weight:" + (st.region === r ? 700 : 500) + (st.region === r ? ";box-shadow:inset 3px 0 var(--s1)" : ""), tabindex: 0 }); th.addEventListener("click", () => rls() == null && toggle("region", r));
          const tr = h("tr", { style: lock ? "opacity:.4" : "" }, [th]);
          for (let c = 0; c < 6; c++) { const v = cell(r, c).rev, bg = v ? Viz.ramp(v / mx, T) : "transparent"; const td = h("td", { class: "cell", text: v ? fmt.eurK(v) : "n/a", style: `background:${bg};color:${v ? Viz.onFill(bg) : "var(--ink-3)"}` }); td.addEventListener("pointermove", (e) => v && Viz.Tip.show(e.clientX, e.clientY, { title: regName(r) + " · " + M.categories[c], rows: [{ key: bg, name: "CA net", value: fmt.eur(v) }, { key: bg, name: "Marge", value: fmt.pct(margin(cell(r, c))) }] })); td.addEventListener("pointerleave", Viz.Tip.hide); tr.append(td); }
          const prev = gp && gp.get(r), gcol = prev && tot.rev ? tot.rev / prev.rev - 1 : null;
          tr.append(h("td", { text: fmt.eurK(tot.rev), style: "font-weight:600" }), h("td", { text: tot.rev ? fmt.pct0(margin(tot)) : "n/a" }), h("td", { text: gcol != null ? fmt.signedPct(gcol) : "n/a" }));
          tb.append(tr);
        }
        const ft = h("tr", { style: "font-weight:600" }, [h("td", { text: "Total" })]); M.categories.forEach((c, i) => ft.append(h("td", { text: fmt.eurK((gc.get(i) || acc()).rev) })));
        const all = [...gr.values()].reduce((s, x) => { for (const k in s) s[k] += x[k]; return s; }, acc()); ft.append(h("td", { text: fmt.eurK(all.rev) }), h("td", { text: fmt.pct0(margin(all)) }), h("td", { text: "" })); tb.append(ft);
        t.append(tb); el.append(h("div", { style: "overflow:auto" }, [t]));
      },
    });
  }

  /* ── Page 3 : produits ───────────────────────────────────────────────── */
  function prodAgg() {
    const [m0, m1] = cur(), y0 = st.year === "all" ? 0 : st.year - 2024, y1 = st.year === "all" ? 2 : y0, g = new Map(), lock = rls();
    for (const r of P) { // [p,y,r,ch,s,rev,cost,qty]
      if (r[1] < y0 || r[1] > y1) continue; if (lock != null && r[2] !== lock) continue; if (lock == null && st.region != null && r[2] !== st.region) continue;
      if (st.channel != null && r[3] !== st.channel) continue; if (st.seg != null && r[4] !== st.seg) continue; if (st.cat != null && M.products[r[0]].category !== st.cat) continue;
      let o = g.get(r[0]); if (!o) g.set(r[0], (o = { p: r[0], rev: 0, cost: 0, qty: 0 })); o.rev += r[5]; o.cost += r[6]; o.qty += r[7];
    }
    const list = [...g.values()].filter((x) => x.rev > 0).sort((a, b) => b.rev - a.rev), tot = list.reduce((s, x) => s + x.rev, 0); let cum = 0;
    list.forEach((x) => { cum += x.rev; x.cum = cum / tot; x.cls = x.cum <= 0.8 ? "A" : x.cum <= 0.95 ? "B" : "C"; x.m = (x.rev - x.cost) / x.rev; x.name = M.products[x.p].name; x.cat = M.products[x.p].category; });
    return { list, tot };
  }
  function pageProducts(cv) {
    const { list, tot } = prodAgg(), nA = list.filter((x) => x.cls === "A").length, top = list[0];
    const mAvg = list.length ? 1 - list.reduce((s, x) => s + x.cost, 0) / tot : 0;
    cv.append(
      kpi({ label: "Produits vendus", value: fmt.num(list.length) + " / " + M.products.length, plain: true, cls: "c3" }),
      kpi({ label: "Produits classe A (80 % du CA)", value: fmt.num(nA), plain: true, cls: "c3" }),
      kpi({ label: "Produit n° 1", value: top ? top.name : "n/a", plain: true, cls: "c3" }),
      kpi({ label: "Taux de marge moyen", value: fmt.pct(mAvg), plain: true, cls: "c3" }),
      vis({ title: "Pareto : top 15 produits", sub: "CA net · part cumulée et classe ABC à droite · période " + periodLabel(), cls: "c7",
        table: () => ({ cols: ["Produit", "Catégorie", "CA net", "Part cumulée", "Classe"], rows: list.map((x) => [x.name, M.categories[x.cat], fmt.eur(x.rev), fmt.pct(x.cum), x.cls]) }),
        body: (el) => { if (!list.length) return empty(el, "Aucune vente."); Viz.barH(el, list.slice(0, 15).map((x) => ({ id: x.p, label: x.name, value: x.rev, x })), { fmt: fmt.eurK, sub: (d) => `Σ ${fmt.pct0(d.x.cum)} · ${d.x.cls}`, valueW: 140, labelW: 170, measure: "CA net", extra: (d) => [{ name: "Catégorie", value: M.categories[d.x.cat] }, { name: "Taux de marge", value: fmt.pct(d.x.m) }, { name: "Quantités", value: fmt.num(d.x.qty) }], aria: "Pareto des produits" }); el.append(h("p", { class: "note", text: "Pas de second axe : la part cumulée est lue en texte à côté de chaque barre." })); } }),
      vis({ title: "Rentabilité vs volume", sub: "Chaque point = un produit · survol pour le détail" + (st.cat != null ? " · catégorie sélectionnée mise en avant" : ""), cls: "c5",
        table: () => ({ cols: ["Produit", "CA net", "Marge"], rows: list.map((x) => [x.name, fmt.eur(x.rev), fmt.pct(x.m)]) }),
        body: (el) => { if (list.length < 2) return empty(el, "Pas assez de produits."); Viz.scatter(el, { points: list.map((x) => ({ x: x.rev, y: x.m, label: x.name, cat: x.cat, q: x.qty })), focus: (p) => st.cat == null || p.cat === st.cat, fmtX: fmt.axis, fmtY: fmt.pct0, xTitle: "CA net (€)", yTitle: "Taux de marge", height: 290, tip: (p) => [["CA net", fmt.eur(p.x)], ["Taux de marge", fmt.pct(p.y)], ["Catégorie", M.categories[p.cat]], ["Quantités", fmt.num(p.q)]], aria: "Rentabilité et volume par produit" }); } }),
      vis({ title: "Top 10 produits", sub: "Détail et classe ABC", cls: "c12", body: (el) => {
        const t = h("table", { class: "dtable" }); t.append(h("thead", {}, [h("tr", {}, ["Produit", "Catégorie", "CA net", "Marge", "Quantités", "Part cumulée", "Classe"].map((c) => h("th", { text: c })))]));
        const tb = h("tbody"); list.slice(0, 10).forEach((x) => tb.append(h("tr", {}, [x.name, M.categories[x.cat], fmt.eur(x.rev), fmt.pct(x.m), fmt.num(x.qty), fmt.pct(x.cum), x.cls].map((c) => h("td", { text: c }))))); t.append(tb); el.append(h("div", { style: "overflow:auto" }, [t])); } }),
    );
  }

  /* ── Page 4 : clients ────────────────────────────────────────────────── */
  function pageCustomers(cv) {
    const k = C.kpi, hl = (i) => st.year === "all" || Math.floor(i / 12) === st.year - 2024;
    cv.append(
      kpi({ label: "Clients ayant acheté", value: fmt.num(k.total_customers_with_orders), plain: true, cls: "c3" }),
      kpi({ label: "Taux de réachat (≥ 2 commandes)", value: fmt.pct(k.repeat_rate), plain: true, cls: "c3" }),
      kpi({ label: "CA moyen par client", value: fmt.eur(k.avg_revenue_per_customer), plain: true, cls: "c3" }),
      kpi({ label: "Commandes par client", value: fmt.n2(k.avg_orders_per_customer), plain: true, cls: "c3" }),
      vis({ title: "Segmentation RFM", sub: "Nombre de clients par segment · part du CA à droite", cls: "c6",
        table: () => ({ cols: ["Segment", "Clients", "CA", "Récence moy. (j)", "Fréquence", "Montant moy."], rows: C.rfm.map((r) => [r.segment, fmt.num(r.customers), fmt.eur(r.revenue), fmt.num(r.avg_recency), fmt.n2(r.avg_frequency), fmt.eur(r.avg_monetary)]) }),
        body: (el) => { const totRev = C.rfm.reduce((s, r) => s + r.revenue, 0); Viz.barH(el, C.rfm.map((r) => ({ id: r.segment, label: r.segment, value: r.customers, r })).sort((a, b) => b.value - a.value), { fmt: fmt.num, sub: (d) => fmt.pct0(d.r.revenue / totRev) + " du CA", valueW: 130, measure: "Clients", extra: (d) => [{ name: "Définition", value: d.r.definition.split("·")[0].trim() }, { name: "Récence moyenne", value: fmt.num(d.r.avg_recency) + " j" }, { name: "Commandes / client", value: fmt.n2(d.r.avg_frequency) }, { name: "Montant moyen", value: fmt.eur(d.r.avg_monetary) }], aria: "Segments RFM" });
          el.append(h("p", { class: "note", text: "R = récence (jours depuis la dernière commande), F = fréquence, M = montant. Calculés à la date de référence du " + M.as_of.split("-").reverse().join("/") + "." })); } }),
      vis({ title: "Nouveaux clients par mois", sub: "Acquisition · période sélectionnée mise en avant", cls: "c6",
        table: () => ({ cols: ["Mois", "Nouveaux clients"], rows: k.new_by_month.map((v, i) => [M.months[i], fmt.num(v)]) }),
        body: (el) => Viz.cols(el, { values: k.new_by_month, x: M.months, xTick: (i) => (M.months[i].endsWith("-01") ? M.months[i].slice(0, 4) : ""), xFull: (i) => MFR[+M.months[i].slice(5) - 1] + " " + M.months[i].slice(0, 4), fmt: fmt.num, measure: "Nouveaux clients", highlight: hl, height: 190 }) }),
      vis({ title: "Clients actifs par mois", sub: "Clients ayant passé au moins une commande dans le mois", cls: "c12",
        table: () => ({ cols: ["Mois", "Clients actifs"], rows: k.active_by_month.map((v, i) => [M.months[i], fmt.num(v)]) }),
        body: (el) => Viz.cols(el, { values: k.active_by_month, x: M.months, xTick: (i) => (M.months[i].endsWith("-01") ? M.months[i].slice(0, 4) : ""), xFull: (i) => MFR[+M.months[i].slice(5) - 1] + " " + M.months[i].slice(0, 4), fmt: fmt.num, measure: "Clients actifs", highlight: hl, height: 170 }) }),
      vis({ title: "Rétention par cohorte d'acquisition", sub: "% de la cohorte ayant recommandé n mois après son acquisition (M0 = 100 %) · lecture en diagonale : les cohortes récentes n'ont pas encore tous leurs mois", cls: "c12",
        table: () => ({ cols: ["Cohorte", "Taille"].concat(Array.from({ length: 12 }, (_, i) => "M" + i)), rows: C.cohorts.map((c) => [c.cohort, fmt.num(c.size)].concat(c.retention.map((v) => (v == null ? "" : fmt.pct0(v))))) }),
        body: (el) => Viz.heat(el, { rows: C.cohorts.map((c) => c.cohort + " (" + c.size + ")"), cols: Array.from({ length: 12 }, (_, i) => "M" + i), values: C.cohorts.map((c) => c.retention), fmt: (v) => fmt.pct(v), label: (v) => Math.round(v * 100) + "", min: 0, max: 1, cellH: 17, labelW: 110, measure: "Rétention", aria: "Rétention par cohorte" }) }),
      h("p", { class: "note c12", text: "Ces visuels portent sur toute la période et ne réagissent pas aux filtres région / canal / catégorie (interactions désactivées, comme avec « Modifier les interactions » dans Power BI) ; le filtre Année met seulement la période en évidence." }),
    );
  }

  /* ── Page 5 : opérations & qualité ───────────────────────────────────── */
  function pageOps(cv) {
    const T = scan(cur()), Tp = py() ? scan(py()) : null, mon = monthly(), ot = onTime(T), R = Viz.theme();
    const sev = ot >= 0.9 ? R.s[5] : ot >= 0.85 ? "var(--warn)" : "var(--critical)";
    const kp = kpi({ label: "Livraisons à l'heure (hors magasin)", value: fmt.pct(ot), delta: Tp && ot - onTime(Tp), deltaTxt: (d) => fmt.n1(Math.abs(d) * 100) + " pt", cls: "c4" });
    kp.append(h("div", { class: "meter", style: "margin-top:10px", role: "meter", "aria-valuenow": Math.round(ot * 100), "aria-valuemin": 0, "aria-valuemax": 100, "aria-label": "Livraison à l'heure" }, [h("div", { style: `width:${ot * 100}%;background:${sev}` })]), h("p", { class: "note", text: "Objectif 90 % · " + (ot >= 0.9 ? "atteint" : ot >= 0.85 ? "vigilance" : "✖ sous le seuil") }));
    cv.append(kp,
      kpi({ label: "Commandes expédiées", value: fmt.num(T.shp), delta: Tp && dpct(T.shp, Tp.shp), deltaTxt: fmt.signedPct, cls: "c4" }),
      kpi({ label: "Taux de retour (CA retourné)", value: fmt.pct(retRate(T)), delta: Tp && retRate(T) - retRate(Tp), goodUp: false, deltaTxt: (d) => fmt.n1(Math.abs(d) * 100) + " pt", cls: "c4" }),
      vis({ title: "Taux de retard de livraison par mois", sub: "Commandes livrées après le délai promis · pics en novembre-décembre", cls: "c8",
        table: () => ({ cols: ["Mois", "Commandes expédiées", "En retard", "Taux"], rows: mon.map((x, i) => [M.months[i], fmt.num(x.shp), fmt.num(x.lat), x.shp ? fmt.pct(x.lat / x.shp) : "n/a"]) }),
        body: (el) => Viz.line(el, { x: M.months.map((m) => MFR[+m.slice(5) - 1] + " " + m.slice(2, 4)), series: [{ name: "Taux de retard", short: "Retard", values: mon.map((x) => (x.shp ? x.lat / x.shp : null)), area: true }], fmt: fmt.pct, fmtAxis: fmt.pct0, xTick: (i) => (M.months[i].endsWith("-01") ? M.months[i].slice(0, 4) : ""), height: 230, aria: "Taux de retard mensuel" }) }),
      vis({ title: "Taux de retour par catégorie", sub: "CA retourné / CA net · clic pour filtrer", cls: "c4",
        table: () => { const g = scan(cur(), ["cat"], (r) => r[2]); return { cols: ["Catégorie", "Taux de retour"], rows: M.categories.map((c, i) => [c, fmt.pct(retRate(g.get(i) || acc()))]) }; },
        body: (el) => { const g = scan(cur(), ["cat"], (r) => r[2]); Viz.barH(el, M.categories.map((c, i) => ({ id: i, label: c, value: retRate(g.get(i) || acc()) })).sort((a, b) => b.value - a.value), { fmt: fmt.pct, selected: st.cat, onClick: (d) => toggle("cat", d.id), measure: "Taux de retour", aria: "Retours par catégorie" }); } }),
      vis({ title: "Régions les moins bien servies", sub: "Taux de livraison à l'heure le plus bas (régions avec ≥ 100 expéditions)", cls: "c6",
        table: () => ({ cols: ["Région", "À l'heure"], rows: worstRegions().map((d) => [d.label, fmt.pct(d.value)]) }),
        body: (el) => { const items = worstRegions(); if (!items.length) return empty(el, "Pas assez de données."); Viz.barH(el, items, { fmt: fmt.pct, max: 1, measure: "Livraisons à l'heure", aria: "Régions les moins bien servies", valueW: 70 }); el.append(h("p", { class: "note", text: "Plus faible taux : " + items[0].label + " (" + fmt.pct(items[0].value) + "). Les expéditions vers la Corse ont un délai promis plus long." })); } }),
      pipelineVis());
  }
  function worstRegions() { const g = scan(cur(), ["region"], (r) => r[1]); return [...g.entries()].filter(([i, t]) => t.shp >= 100 && M.regions[i] !== "Inconnue").map(([i, t]) => ({ id: i, label: regName(i), value: onTime(t) })).sort((a, b) => a.value - b.value).slice(0, 6); }
  function pipelineVis() {
    return vis({ title: "Santé du pipeline de données", sub: "Résultats réels de la dernière exécution (étapes 01 → 05)", cls: "c6", body: (el) => {
      const L = PIPE.layers, d = DQ;
      el.append(h("div", { class: "lineage", style: "margin-bottom:14px" }, [["Bronze", L.bronze_order_lines, "lignes brutes"], ["Silver", L.silver_order_lines, "lignes valides"], ["Gold", PIPE.gold_rows.fact_sales, "lignes de faits"]].map(([a, n, s]) => h("div", {}, [h("small", { text: a }), h("b", { text: fmt.num(n) }), h("small", { text: s })]))));
      el.append(h("div", { style: "display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px" }, [h("span", { class: "badge pass", text: d.passed + " tests réussis" }), h("span", { class: "badge warn", text: d.warnings + " alertes" }), h("span", { class: "badge " + (d.failed ? "fail" : "pass"), text: d.failed + " échec" + (d.failed > 1 ? "s" : "") })]));
      const ul = h("ul", { style: "margin:0;padding-left:18px;color:var(--ink-2);font-size:13px" }); d.tests.filter((t) => t.status !== "pass").forEach((t) => ul.append(h("li", { text: `${t.table} · ${t.test} : ${fmt.num(t.failing_rows)} cas` }))); el.append(ul, h("p", { class: "note" }, [h("a", { href: "data-warehouse.html#qualite", text: "Détail des 39 tests →" })]));
    } });
  }

  /* ═══════════════════════ Rendu & filtres ═════════════════════════════ */
  let canvas, activeEl;
  function render() {
    syncFilters();
    canvas.replaceChildren(); Viz.Tip.hide();
    pages[st.page][1](canvas);
    document.querySelectorAll(".pbi-pages button").forEach((b, i) => b.setAttribute("aria-selected", i === st.page));
    activeEl.replaceChildren();
    [["region", "Région", (v) => regName(v)], ["channel", "Canal", (v) => M.channels[v]], ["cat", "Catégorie", (v) => M.categories[v]], ["seg", "Segment", (v) => M.segments[v]]].forEach(([k, l, f]) => {
      if (st[k] != null && !(k === "region" && rls() != null)) { const b = h("button", { type: "button", "aria-label": "Retirer le filtre " + l, text: "×" }); b.addEventListener("click", () => { st[k] = null; render(); }); activeEl.append(h("span", { class: "fchip" }, [l + " : " + f(st[k]), b])); }
    });
    const lock = document.getElementById("rlsBadge"); lock.hidden = rls() == null; lock.textContent = rls() == null ? "" : "RLS actif : seules les données de « " + M.regions[rls()] + " » sont visibles";
  }
  function syncFilters() {
    document.querySelectorAll("#fYear button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v) === String(st.year)));
    [["fRegion", "region"], ["fChannel", "channel"], ["fCat", "cat"], ["fSeg", "seg"]].forEach(([id, k]) => { const s = document.getElementById(id); s.value = (k === "region" && rls() != null ? rls() : st[k]) ?? ""; });
    document.getElementById("fRegion").disabled = rls() != null; document.getElementById("fRole").value = st.role;
  }
  function buildFilters() {
    const fy = document.getElementById("fYear");
    [[2024, "2024"], [2025, "2025"], [2026, "2026 (YTD)"], ["all", "Tout"]].forEach(([v, l]) => { const b = h("button", { type: "button", "data-v": v, "aria-pressed": "false", text: l }); b.addEventListener("click", () => { st.year = v; render(); }); fy.append(b); });
    const sel = (id, key, opts, allLabel) => { const s = document.getElementById(id); s.append(h("option", { value: "", text: allLabel })); opts.forEach((o, i) => s.append(h("option", { value: i, text: o }))); s.addEventListener("change", () => { st[key] = s.value === "" ? null : +s.value; render(); }); };
    sel("fRegion", "region", M.regions.map((_, i) => regName(i)), "Toutes"); sel("fChannel", "channel", M.channels, "Tous"); sel("fCat", "cat", M.categories, "Toutes"); sel("fSeg", "seg", M.segments, "Tous");
    const fr = document.getElementById("fRole"); RLS_ROLES.forEach(([v, l]) => fr.append(h("option", { value: v, text: l }))); fr.addEventListener("change", () => { st.role = fr.value; if (rls() != null) st.region = null; render(); });
    document.getElementById("fReset").addEventListener("click", () => { Object.assign(st, { year: 2026, region: null, channel: null, cat: null, seg: null, role: "dir" }); render(); });
    const pg = document.getElementById("pbiPages"); pages.forEach(([n], i) => { const b = h("button", { type: "button", role: "tab", text: n, "aria-selected": i === 0 }); b.addEventListener("click", () => { st.page = i; render(); }); pg.append(b); });
  }

  window.addEventListener("themechange", () => canvas && render());
  Promise.all([loadJSON("data/agg_sales.json"), loadJSON("data/agg_products.json"), loadJSON("data/agg_customers.json"), loadJSON("data/pipeline_run.json"), loadJSON("data/dq_report.json")]).then(([s, p, c, pr, dq]) => {
    M = s.meta; S = s.sales; P = p.rows; C = c; PIPE = pr; DQ = dq; canvas = document.getElementById("pbiCanvas"); activeEl = document.getElementById("activeFilters");
    buildFilters(); render(); window.__dash = { st, render };
  }).catch((e) => { document.getElementById("pbiCanvas").textContent = "Erreur de chargement des données : " + e.message + ". Servez le site via un serveur HTTP (GitHub Pages ou `python -m http.server`)."; });
})();
