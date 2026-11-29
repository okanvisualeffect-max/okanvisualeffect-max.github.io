/* Page Data Warehouse : architecture, schéma, simulateur SCD, DAG, règles, tests, code. */
(function () {
  const { loadJSON, fmt, codeBlock } = OR, { h, svg } = Viz;
  document.getElementById("yr").textContent = new Date().getFullYear();
  const N = (v) => new Intl.NumberFormat("fr-FR").format(v);

  Promise.all([loadJSON("data/pipeline_run.json"), loadJSON("data/dq_report.json"), loadJSON("data/data_dictionary.json")]).then(([PIPE, DQ, DICT]) => {
    /* ── 1. Architecture (médaillon) ──────────────────────────────────── */
    const L = PIPE.layers, G = PIPE.gold_rows;
    const nodes = [
      { cls: "", tag: "Sources", title: "ERP · CRM · PIM", blurb: "Systèmes opérationnels", bullets: ["ERP : lignes de commande (le plus volumineux et le plus bruité).", "CRM : clients, segments et historique d'adresses.", "PIM : référentiel produits.", "Aucune modification des sources : l'entrepôt est en lecture seule sur l'existant."], kv: [["Lignes de commande ERP", N(L.bronze_order_lines)], ["Clients CRM", N(L.silver_customers)], ["Produits PIM", N(L.silver_products)]] },
      { cls: "", tag: "Ingestion", title: "Extraction & chargement", blurb: "ELT batch rejouable", bullets: ["Référentiels en chargement complet, faits en chargement incrémental par date.", "Fichiers déposés tels quels, horodatés : la source de vérité du rejeu.", "Pas de transformation à ce stade : on charge d'abord, on transforme dans l'entrepôt (ELT).", "En production : outil d'orchestration (équivalent Airflow / Data Factory / Fabric pipelines)."], kv: [["Mode", "Batch quotidien"], ["Rejeu", "Idempotent"], ["Date de référence", PIPE.as_of.split("-").reverse().join("/")]] },
      { cls: "layer-bronze", tag: "Couche 1", title: "Bronze — brut", blurb: "Copie fidèle, append-only", bullets: ["Aucune règle métier : on garde le brut pour l'audit et le rejeu.", "Les anomalies sont conservées volontairement (doublons, dates JJ/MM/AAAA, casse, produits orphelins…).", "Tout est en texte : le typage est une décision de la couche suivante.", "Jamais lue par les consommateurs finaux."], kv: [["erp_order_lines", N(L.bronze_order_lines) + " lignes"], ["crm_customers", N(L.silver_customers) + " lignes"], ["crm_address_history", N(L.silver_address_history) + " lignes"], ["pim_products", N(L.silver_products) + " lignes"]] },
      { cls: "layer-silver", tag: "Couche 2", title: "Silver — nettoyé & conforme", blurb: "Typage, règles, quarantaine", bullets: ["Corrections déterministes et documentées (voir tableau des règles ci-dessous).", "Rejets mis en quarantaine avec motif, jamais supprimés en silence.", "Pseudonymisation RGPD : l'e-mail devient un hash salé.", "Clés et grain vérifiés : (order_id, line_no) unique."], kv: [["Lignes valides", N(L.silver_order_lines)], ["En quarantaine", N(L.quarantine)], ["Règles actives", PIPE.rules.length], ["Durée", PIPE.durations.silver_s + " s"]] },
      { cls: "layer-gold", tag: "Couche 3", title: "Gold — modèle en étoile", blurb: "Dimensions + faits, prêts pour la BI", bullets: ["Clés de substitution, membre « inconnu », dimension de dates calendrier français.", "SCD type 2 sur le client ; clé de fait résolue à la date de commande.", "Deux tables de faits (transactionnel + snapshot cumulatif) sur dimensions conformes.", "Contrat de données : 39 tests exécutés à chaque chargement."], kv: Object.entries(G).map(([k, v]) => [k, N(v) + " lignes"]) },
      { cls: "", tag: "Consommation", title: "Sémantique & BI", blurb: "Modèle Power BI, rapports", bullets: ["Modèle sémantique unique : mesures DAX, sécurité RLS, hiérarchies.", "Rapports « minces » connectés au modèle certifié.", "Le rapport de démonstration lit des agrégats exportés depuis le gold.", "Voir la page Rapport Power BI."], kv: [["Mesures DAX", "29"], ["Pages de rapport", "5"], ["Source unique", "gold"]] },
    ];
    const flow = document.getElementById("flow"), det = document.getElementById("flowDetail");
    function showNode(i) {
      flow.querySelectorAll(".node").forEach((b, j) => b.setAttribute("aria-pressed", i === j));
      const n = nodes[i]; det.replaceChildren();
      const left = h("div", {}, [h("h3", { text: n.title, style: "font-size:22px" }), h("p", { class: "muted", style: "margin:4px 0 0", text: n.blurb }), h("ul", {}, n.bullets.map((b) => h("li", { text: b })))]);
      const dl = h("dl", { class: "kv" }); n.kv.forEach(([k, v]) => dl.append(h("dt", { text: k }), h("dd", { text: v })));
      det.append(left, h("div", {}, [h("h4", { text: "Dans ce projet", style: "font-size:14px;margin-bottom:10px;color:var(--ink-2)" }), dl]));
    }
    nodes.forEach((n, i) => { const b = h("button", { type: "button", class: "node " + n.cls, "aria-pressed": "false" }, [h("small", { text: n.tag }), h("b", { text: n.title }), h("span", { text: n.blurb })]); b.addEventListener("click", () => showNode(i)); flow.append(b); });
    showNode(3);

    /* ── 2. Schéma en étoile ───────────────────────────────────────────── */
    Schema.render(document.getElementById("star"), document.getElementById("starPanel"), DICT);

    /* ── 4. Pipeline : DAG, volumes, règles ───────────────────────────── */
    const D = PIPE.durations, W = 900, H = 250;
    const dagNodes = [["erp", "extract_erp", "ERP · commandes", 10, 20, 150], ["crm", "extract_crm", "CRM · clients", 10, 100, 150], ["pim", "extract_pim", "PIM · produits", 10, 180, 150],
      ["bronze", "01 · bronze", "génération / dépôt brut", 215, 100, 160], ["silver", "02 · bronze → silver", D.silver_s + " s · règles + quarantaine", 425, 100, 190], ["gold", "03 · silver → gold", D.gold_s + " s · étoile + SCD2", 660, 100, 190],
      ["dq", "04 · tests qualité", D.dq_s + " s · 39 tests", 660, 190, 190], ["web", "05 · export & refresh", "agrégats · modèle sémantique", 425, 190, 190]];
    const pos = Object.fromEntries(dagNodes.map((n) => [n[0], n]));
    const dagEdges = [["erp", "bronze"], ["crm", "bronze"], ["pim", "bronze"], ["bronze", "silver"], ["silver", "gold"], ["gold", "dq"], ["dq", "web"]];
    const dagBox = document.getElementById("dag"); let runTimers = [];
    Viz.mount(dagBox, (box, w, T) => {
      const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", class: "dag", role: "img", "aria-label": "Graphe d'exécution du pipeline" });
      dagEdges.forEach(([a, b]) => { const A = pos[a], B = pos[b], vertical = Math.abs(A[3] - B[3]) < 5 && A[4] !== B[4];
        const d = vertical ? `M${A[3] + A[5] / 2},${A[4] + 48}V${B[4]}` : A[4] === B[4] ? `M${A[3] + A[5]},${A[4] + 24}H${B[3]}` : `M${A[3] + A[5]},${A[4] + 24}C${A[3] + A[5] + 30},${A[4] + 24} ${B[3] - 30},${B[4] + 24} ${B[3]},${B[4] + 24}`;
        if (a === "gold" && b === "dq") s.append(svg("path", { class: "e", d: `M${A[3] + A[5] / 2},${A[4] + 48}V${B[4]}` })); else if (a === "dq" && b === "web") s.append(svg("path", { class: "e", d: `M${A[3]},${A[4] + 24}H${B[3] + B[5]}` })); else s.append(svg("path", { class: "e", d })); });
      dagNodes.forEach(([id, t, sub, x, y, wd]) => { const g = svg("g", { class: "n", "data-id": id }, [svg("rect", { x, y, width: wd, height: 48, rx: 10 }), svg("text", { x: x + 14, y: y + 21 }, t), svg("text", { class: "s", x: x + 14, y: y + 38 }, sub)]); s.append(g); });
      box.append(s);
    });
    document.getElementById("runDag").addEventListener("click", () => {
      runTimers.forEach(clearTimeout); runTimers = [];
      const g = (id) => dagBox.querySelector(`.n[data-id="${id}"]`); dagBox.querySelectorAll(".n").forEach((n) => n.classList.remove("run", "done"));
      const order = [["erp", "crm", "pim"], ["bronze"], ["silver"], ["gold"], ["dq"], ["web"]];
      order.forEach((stage, i) => { runTimers.push(setTimeout(() => stage.forEach((id) => g(id)?.classList.add("run")), i * 800)); runTimers.push(setTimeout(() => stage.forEach((id) => { const e = g(id); e?.classList.remove("run"); e?.classList.add("done"); }), i * 800 + 700)); });
    });

    const total = L.bronze_order_lines, dedup = PIPE.rules.find((r) => r.rule === "DEDUP_EXACT").rows, quar = L.quarantine;
    document.getElementById("lineage").append(...[["Bronze (ERP)", total, "lignes brutes"], ["− doublons", -dedup, "rejeu de fichier"], ["− quarantaine", -quar, "quantité ≤ 0 · produit orphelin"], ["= Silver", L.silver_order_lines, "lignes valides"], ["= Gold fact_sales", G.fact_sales, "aucune ligne perdue"]].map(([a, n, s]) => h("div", {}, [h("small", { text: a }), h("b", { text: (n < 0 ? "−" : "") + N(Math.abs(n)) }), h("small", { text: s })])));
    const rb = document.getElementById("rules");
    PIPE.rules.forEach((r) => rb.append(h("tr", {}, [h("td", {}, [h("code", { text: r.rule })]), h("td", { text: r.detail, style: "text-align:left" }), h("td", { text: N(r.rows) }), h("td", { text: r.amount != null ? fmt.eur(r.amount) : "—" }), h("td", { text: r.action, style: "text-align:left" })])));

    /* ── 5. Tests de qualité ──────────────────────────────────────────── */
    const sum = document.getElementById("dqSummary"), body = document.getElementById("dqBody");
    let filter = "all";
    const draw = () => { body.replaceChildren(); DQ.tests.filter((t) => filter === "all" || t.status === filter).forEach((t) => body.append(h("tr", {}, [
      h("td", {}, [h("span", { class: "badge " + t.status, text: t.status === "pass" ? "✔ OK" : t.status === "warn" ? "⚠ Alerte" : "✖ Échec" })]), h("td", { text: t.layer }), h("td", {}, [h("code", { text: t.table })]), h("td", {}, [h("code", { text: t.test })]),
      h("td", { text: t.checked_rows != null ? N(t.checked_rows) : "—" }), h("td", { text: N(t.failing_rows), style: t.failing_rows ? "font-weight:600" : "" }), h("td", { text: t.detail })]))); };
    [["all", `${DQ.total} tests`], ["pass", `✔ ${DQ.passed} réussis`], ["warn", `⚠ ${DQ.warnings} alertes`], ["fail", `✖ ${DQ.failed} échec`]].forEach(([k, l]) => { const b = h("button", { type: "button", class: "btn sm", "aria-pressed": String(k === "all"), text: l }); b.addEventListener("click", () => { filter = k; sum.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", "false")); b.setAttribute("aria-pressed", "true"); draw(); }); sum.append(b); });
    draw();

    /* ── 7. Code ──────────────────────────────────────────────────────── */
    const FILES = { sql_ddl: "sql/01_ddl_gold.sql", sql_scd2: "sql/02_scd2_load.sql", sql_analytics: "sql/03_analytics.sql", py_silver: "etl/02_bronze_to_silver.py", py_gold: "etl/03_silver_to_gold.py", py_dq: "etl/04_data_quality.py" };
    const tabs = [...document.querySelectorAll("#codeTabs .tab")], box = document.getElementById("codeBox");
    const showCode = (t) => { tabs.forEach((x) => x.setAttribute("aria-selected", x === t)); box.replaceChildren(codeBlock(FILES[t.dataset.k], SNIPPETS[t.dataset.k], t.dataset.l)); };
    tabs.forEach((t) => t.addEventListener("click", () => showCode(t))); showCode(tabs[0]);
  }).catch((e) => { document.getElementById("flowDetail").textContent = "Erreur de chargement : " + e.message + ". Servez le site via HTTP (GitHub Pages ou python -m http.server)."; });

  /* ── 3. Simulateur SCD ──────────────────────────────────────────────── */
  const ORDERS = [["2024-03-05", 320], ["2025-02-14", 540], ["2025-11-20", 410], ["2026-05-02", 280]];
  const S = { type: 2, applied: false, fresh: false }, OLD = "Occitanie", START = "2024-02-10";
  const el = (id) => document.getElementById(id), fd = (d) => d.split("-").reverse().join("/");
  const dayBefore = (d) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); };
  function scd() {
    const mv = el("scdDate").value, reg = el("scdReg").value, T = S.type, tb = el("scdTable"); tb.replaceChildren();
    const cols = T === 1 ? ["customer_key", "customer_id", "region"] : T === 2 ? ["customer_key", "customer_id", "region", "valid_from", "valid_to", "is_current"] : ["customer_key", "customer_id", "region_current", "region_previous", "changed_on"];
    tb.append(h("thead", {}, [h("tr", {}, cols.map((c) => h("th", { text: c })))]));
    let rows;
    if (!S.applied) rows = [{ cur: true, v: T === 1 ? [101, "C00412", OLD] : T === 2 ? [101, "C00412", OLD, fd(START), "31/12/9999", 1] : [101, "C00412", OLD, "NULL", "NULL"] }];
    else if (T === 1) rows = [{ cur: true, fresh: true, v: [101, "C00412", reg] }];
    else if (T === 2) rows = [{ old: true, v: [101, "C00412", OLD, fd(START), fd(dayBefore(mv)), 0] }, { cur: true, fresh: true, v: [102, "C00412", reg, fd(mv), "31/12/9999", 1] }];
    else rows = [{ cur: true, fresh: true, v: [101, "C00412", reg, OLD, fd(mv)] }];
    const b = h("tbody"); rows.forEach((r) => b.append(h("tr", { class: (r.cur ? "cur " : "") + (r.old ? "old " : "") + (r.fresh ? "fresh" : "") }, r.v.map((c) => h("td", { text: String(c) }))))); tb.append(b);
    el("scdNote").textContent = !S.applied ? "État initial : le client habite en " + OLD + " depuis le " + fd(START) + "." : T === 1 ? "Type 1 : la ligne est écrasée. L'historique est perdu, aucune trace de " + OLD + "." : T === 2 ? "Type 2 : l'ancienne version est fermée (valid_to) et une nouvelle est créée avec une nouvelle clé de substitution (102)." : "Type 3 : une colonne « précédent » conserve un seul niveau d'historique ; un second déménagement effacerait " + OLD + ".";
    const rev = {}; ORDERS.forEach(([d, v]) => { const r = !S.applied ? OLD : T === 2 ? (d < mv ? OLD : reg) : reg; rev[r] = (rev[r] || 0) + v; });
    const items = Object.entries(rev).map(([k, v]) => ({ id: k, label: k, value: v })).sort((a, b) => b.value - a.value);
    el("scdBars").replaceChildren(); Viz.barH(el("scdBars"), items, { fmt: fmt.eur, measure: "CA attribué", aria: "CA attribué par région", valueW: 80 });
    el("scdAttr").textContent = !S.applied ? "Les 4 commandes (1 550 €) sont rattachées à " + OLD + "." : T === 2 ? "Chaque commande garde la région du client le jour de l'achat : " + ORDERS.filter(([d]) => d < mv).length + " commande(s) avant le " + fd(mv) + " restent en " + OLD + ". C'est l'analyse « point-in-time » correcte." : "Toutes les commandes passées sont ré-attribuées à " + reg + " : le CA historique de " + OLD + " est faussé rétroactivement.";
  }
  el("scdType").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { S.type = +b.dataset.t; S.applied = false; el("scdType").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b)); scd(); }));
  el("scdApply").addEventListener("click", () => { S.applied = true; scd(); });
  el("scdReset").addEventListener("click", () => { S.applied = false; scd(); });
  ["scdDate", "scdReg"].forEach((id) => el(id).addEventListener("change", () => { S.applied = false; scd(); }));
  scd();
})();
