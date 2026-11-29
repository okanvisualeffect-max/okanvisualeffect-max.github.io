/* Page projet : onglets, modèle, DAX / M issus des fichiers du dépôt, dataset. */
(function () {
  const { loadJSON, fmt, codeBlock } = OR, { h } = Viz;
  document.getElementById("yr").textContent = new Date().getFullYear();

  /* ── Onglets (hash = #modele, #dax, #pq, #securite, #dataset) ─────────── */
  const tabs = [...document.querySelectorAll(".tab")];
  function show(id, push) {
    if (!document.getElementById("tab-" + id)) id = "rapport";
    tabs.forEach((t) => t.setAttribute("aria-selected", t.dataset.tab === id));
    document.querySelectorAll(".tabpanel").forEach((p) => (p.hidden = p.id !== "tab-" + id));
    if (push) history.replaceState(null, "", id === "rapport" ? location.pathname : "#" + id);
    window.dispatchEvent(new Event("resize"));
  }
  tabs.forEach((t) => t.addEventListener("click", () => show(t.dataset.tab, true)));
  window.addEventListener("hashchange", () => show(location.hash.slice(1)));
  document.getElementById("tryRls").addEventListener("click", () => { show("rapport", true); const r = document.getElementById("fRole"); r.value = "reg:3"; r.dispatchEvent(new Event("change")); r.scrollIntoView({ behavior: "smooth", block: "center" }); });

  /* ── Sections DAX / M à partir des fichiers sources ───────────────────── */
  function sections(src, lang, mount) {
    const parts = src.split(/^\/\/ ## /m); const intro = parts.shift();
    parts.forEach((p) => {
      const nl = p.indexOf("\n"), title = p.slice(0, nl).trim(), body = p.slice(nl + 1).trim();
      const wrap = h("div", { class: "dax-item" }, [h("h4", { text: title })]);
      wrap.append(codeBlock(title, body, lang)); mount.append(wrap);
    });
  }
  sections(SNIPPETS.dax, "dax", document.getElementById("daxList"));
  sections(SNIPPETS.pq, "m", document.getElementById("pqList"));

  /* ── Modèle ───────────────────────────────────────────────────────────── */
  loadJSON("data/data_dictionary.json").then((dict) => {
    Schema.render(document.getElementById("modelSchema"), document.getElementById("modelPanel"), dict);
    const rels = [
      ["dim_date[date_key]", "fact_sales[date_key]", "1 → ∗", "Active", "Date de commande"], ["dim_date[date_key]", "fact_sales[ship_date_key]", "1 → ∗", "Inactive", "USERELATIONSHIP — rôle « expédition »"],
      ["dim_date[date_key]", "fact_sales[delivered_date_key]", "1 → ∗", "Inactive", "USERELATIONSHIP — rôle « livraison »"], ["dim_customer[customer_key]", "fact_sales[customer_key]", "1 → ∗", "Active", "Clé de la version SCD2 valide à la commande"],
      ["dim_product[product_key]", "fact_sales[product_key]", "1 → ∗", "Active", ""], ["dim_geography[geography_key]", "fact_sales[geography_key]", "1 → ∗", "Active", "Ville de livraison à la date de commande"],
      ["dim_channel[channel_key]", "fact_sales[channel_key]", "1 → ∗", "Active", ""], ["Dimensions conformes", "fact_order_fulfillment[…]", "1 → ∗", "Active", "Même dimensions, snapshot cumulatif des commandes"],
    ];
    const tb = document.getElementById("relBody");
    rels.forEach((r) => tb.append(h("tr", {}, r.map((c, i) => h("td", { text: c, style: "text-align:left" + (i === 3 && c === "Inactive" ? ";color:var(--ink-3)" : "") })))));
    const dec = [["Étoile pure", "Pas de flocon : la hiérarchie géographique est aplatie dans dim_geography. Moins de jointures, DAX plus simple."], ["Aucun filtre bidirectionnel", "Le comptage de clients actifs passe par CALCULATE(…, fact_sales) : pas d'ambiguïté ni de fuite RLS."], ["SCD2 côté entrepôt", "La clé de la version est résolue au chargement : Power BI garde une simple relation 1 → ∗ et l'analyse point-in-time est exacte."], ["Membre « inconnu » (−1)", "Chaque dimension a une ligne −1 : un fait orphelin n'est jamais perdu dans les totaux."], ["Mesures explicites", "Colonnes numériques en « ne pas résumer », mesures dans une table dédiée, dossiers d'affichage par thème."], ["Rôles multiples de dates", "Une seule dimension date, trois relations (commande active, expédition et livraison inactives)."]];
    const d = document.getElementById("decisions");
    dec.forEach(([t, p], i) => d.append(h("div", { class: "card principle" }, [h("h4", {}, [h("span", { class: "n", text: i + 1 }), t]), h("p", { text: p })])));

    /* ── Dataset ───────────────────────────────────────────────────────── */
    const dl = document.getElementById("dlBody");
    dict.forEach((t) => { const a = h("a", { href: "data/csv/" + t.name + ".csv", download: t.name + ".csv", class: "btn sm", text: "⤓ CSV" }); dl.append(h("tr", {}, [h("td", {}, [h("code", { text: t.name })]), h("td", { text: t.kind === "fact" ? "Fait" : "Dimension" }), h("td", { text: fmt.num(t.rows) }), h("td", {}, [a])])); });
  });
  document.getElementById("runCmd").append(codeBlock("terminal", "pip install pandas numpy\npython etl/run_pipeline.py     # ~40 s : génère bronze → silver → gold, tests, agrégats\npython etl/test_sql.py         # valide DDL, SCD2 et 8 requêtes sur SQLite\npython etl/build_snippets.py   # met à jour le code affiché sur le site", "py"));
  document.getElementById("tree").append(codeBlock("arborescence", `├── index.html · projet-powerbi.html · data-warehouse.html   site statique
├── assets/                        CSS, JS (bibliothèque de graphiques SVG sur mesure)
├── data/
│   ├── csv/                       couche GOLD : 5 dimensions + 2 faits (à charger dans Power BI)
│   ├── agg_*.json                 cubes agrégés du rapport web
│   ├── dq_report.json             39 tests de qualité (résultats réels)
│   └── data_dictionary.json       dictionnaire de données
├── etl/                           pipeline Python : 01 génération → 05 export, tests SQL
├── sql/                           DDL gold, chargement SCD2, requêtes analytiques
└── powerbi/                       measures.dax · queries.pq · MODEL.md`, "py"));
})();
