/* Schéma en étoile interactif : clic sur une table → grain, description, colonnes typées avec rôles. */
(function () {
  const { svg, h } = Viz;
  const POS = {   // [x, y, largeur, hauteur] dans un canevas 900 × 540
    dim_date: [10, 24, 240, 92], dim_product: [10, 208, 240, 92], dim_channel: [10, 392, 240, 92],
    fact_sales: [330, 176, 240, 120], fact_order_fulfillment: [330, 384, 240, 108],
    dim_customer: [650, 24, 240, 92], dim_geography: [650, 208, 240, 92],
  };
  const EDGES = [
    ["dim_date", "fact_sales", "3 rôles"], ["dim_product", "fact_sales"], ["dim_channel", "fact_sales"], ["dim_customer", "fact_sales"], ["dim_geography", "fact_sales"],
    ["dim_date", "fact_order_fulfillment", "", true], ["dim_channel", "fact_order_fulfillment", "", true], ["dim_customer", "fact_order_fulfillment", "", true], ["dim_geography", "fact_order_fulfillment", "", true],
  ];
  const SHORT = { fact_sales: "FAIT · ligne de commande", fact_order_fulfillment: "FAIT · 1 commande", dim_date: "DIM · 1 jour", dim_product: "DIM · 1 produit", dim_channel: "DIM · 1 canal", dim_customer: "DIM · version de client", dim_geography: "DIM · 1 ville" };
  const ctr = (n) => { const [x, y, w, hh] = POS[n]; return [x + w / 2, y + hh / 2]; };
  function clip(n, to) {            // point d'intersection du segment centre→cible avec le bord du rectangle
    const [x, y, w, hh] = POS[n], [cx, cy] = ctr(n), dx = to[0] - cx, dy = to[1] - cy;
    const t = Math.min(dx ? (w / 2) / Math.abs(dx) : 1e9, dy ? (hh / 2) / Math.abs(dy) : 1e9);
    return [cx + dx * t, cy + dy * t];
  }

  function render(box, panel, dict, opts = {}) {
    const byName = Object.fromEntries(dict.map((t) => [t.name, t]));
    let sel = opts.initial || "fact_sales";
    const draw = (_, W, T) => {
      const s = svg("svg", { viewBox: "0 0 900 540", width: "100%", role: "group", "aria-label": "Schéma en étoile : cliquez sur une table" });
      const edgeEls = [];
      EDGES.forEach(([d, f, label, faint]) => {
        const a = clip(d, ctr(f)), b = clip(f, ctr(d));
        const l = svg("path", { d: `M${a[0]},${a[1]}L${b[0]},${b[1]}`, class: "rel", opacity: faint ? 0.45 : 1 });
        l.dataset.a = d; l.dataset.b = f; edgeEls.push(l); s.append(l);
        const near = (p, q, k) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
        const m1 = near(a, b, 0.09), m2 = near(b, a, 0.09);
        s.append(svg("text", { x: m1[0], y: m1[1] - 5, "text-anchor": "middle", "font-size": 12, "font-weight": 600, fill: T.ink2 }, "1"), svg("text", { x: m2[0], y: m2[1] - 5, "text-anchor": "middle", "font-size": 13, "font-weight": 600, fill: T.ink2 }, "∗"));
        if (label) { const mid = near(a, b, 0.5); s.append(svg("rect", { x: mid[0] - 26, y: mid[1] - 9, width: 52, height: 17, rx: 8, fill: T.surface, stroke: T.axis }), svg("text", { x: mid[0], y: mid[1] + 3.5, "text-anchor": "middle", "font-size": 10, fill: T.ink2 }, label)); }
      });
      Object.entries(POS).forEach(([n, [x, y, w, hh]]) => {
        const t = byName[n], isFact = t.kind === "fact", col = n === "dim_customer" ? T.s[6] : isFact ? T.s[0] : T.s[2];
        const g = svg("g", { class: "tbl" + (n === sel ? " sel" : ""), tabindex: 0, role: "button", "aria-label": `Table ${n}` });
        g.append(svg("rect", { class: "box", x, y, width: w, height: hh, rx: 10 }), svg("rect", { x, y, width: 5, height: hh, rx: 2, fill: col }),
          svg("text", { x: x + 18, y: y + 29, "font-size": 17, "font-weight": 600 }, n),
          svg("text", { class: "sub", x: x + 18, y: y + 51 }, SHORT[n]),
          svg("text", { class: "sub", x: x + 18, y: y + 70 }, new Intl.NumberFormat("fr-FR").format(t.rows) + " lignes · " + t.columns.length + " colonnes"));
        if (n === "dim_customer") g.append(svg("rect", { x: x + w - 62, y: y + 10, width: 52, height: 22, rx: 11, fill: T.s[6], opacity: 0.25 }), svg("text", { x: x + w - 36, y: y + 25, "text-anchor": "middle", "font-size": 12.5, "font-weight": 600 }, "SCD 2"));
        if (n === "fact_order_fulfillment") g.append(svg("text", { class: "sub", x: x + 18, y: y + 89 }, "snapshot cumulatif"));
        if (n === "fact_sales") g.append(svg("text", { class: "sub", x: x + 18, y: y + 89 }, "transactionnel"), svg("text", { class: "sub", x: x + 18, y: y + 106 }, "mesures additives"));
        const pick = () => { sel = n; box.querySelectorAll(".tbl").forEach((e) => e.classList.remove("sel")); g.classList.add("sel"); hl(); detail(); };
        g.addEventListener("click", pick); g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
        s.append(g);
      });
      const hl = () => edgeEls.forEach((e) => e.classList.toggle("hl", e.dataset.a === sel || e.dataset.b === sel));
      box.append(s); hl();
    };
    const detail = () => {
      const t = byName[sel]; panel.replaceChildren();
      panel.append(h("h3", { text: t.name, style: "font-size:20px;margin-bottom:4px" }), h("div", { class: "tags", style: "margin:8px 0 12px" }, [
        h("span", { class: "chip brand", text: t.kind === "fact" ? "Table de faits" : "Dimension" }), h("span", { class: "chip", text: "Grain : " + t.grain })]),
        h("p", { class: "muted", style: "font-size:14px", text: t.description }));
      const list = h("div", { style: "max-height:360px;overflow:auto;padding-right:6px" });
      t.columns.forEach((c) => list.append(h("div", { class: "colrow" }, [h("span", { class: "rcol " + c.role, text: c.role }),
        h("div", {}, [h("code", { text: c.name }), h("span", { class: "muted mono", style: "font-size:11px", text: "  " + c.type }), h("span", { class: "d", text: c.desc })])])));
      panel.append(list);
    };
    Viz.mount(box, draw); detail();
  }
  window.Schema = { render };
})();
