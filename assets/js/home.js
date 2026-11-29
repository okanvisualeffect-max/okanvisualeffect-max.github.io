/* Page d'accueil : carte « live » alimentée par les vraies données, radar de compétences. */
(function () {
  const { loadJSON, fmt } = OR;
  document.getElementById("yr").textContent = new Date().getFullYear();

  /* ── Radar ────────────────────────────────────────────────────────────── */
  const axes = [["BI & dataviz", 3], ["Modélisation DWH", 3], ["SQL", 4], ["Python / ELT", 2.5], ["Développement & algo", 3.5], ["Qualité & statistiques", 3]];
  Viz.mount(document.getElementById("radar"), (box, W, T) => {
    const S = Math.min(W, 420), cx = W / 2, cy = S / 2 + 6, R = Math.max(70, Math.min(W / 2 - 110, 125)), n = axes.length, svg = Viz.svg;
    const pt = (i, v) => { const a = -Math.PI / 2 + (i / n) * Math.PI * 2; return [cx + Math.cos(a) * R * (v / 5), cy + Math.sin(a) * R * (v / 5)]; };
    const s = svg("svg", { width: W, height: S + 12, class: "radar", role: "img", "aria-label": "Radar : " + axes.map((a) => a[0] + " " + a[1] + "/5").join(", ") });
    for (let r = 1; r <= 5; r++) s.append(svg("polygon", { points: axes.map((_, i) => pt(i, r).join(",")).join(" "), fill: "none", stroke: T.grid }));
    axes.forEach((a, i) => { const [x, y] = pt(i, 5), [lx, ly] = pt(i, 5.95); s.append(svg("line", { x1: cx, y1: cy, x2: x, y2: y, stroke: T.grid }), svg("text", { x: lx, y: ly + 4, "text-anchor": Math.abs(lx - cx) < 8 ? "middle" : lx > cx ? "start" : "end" }, a[0])); });
    s.append(svg("polygon", { points: axes.map((a, i) => pt(i, a[1]).join(",")).join(" "), fill: T.s[0], "fill-opacity": 0.16, stroke: T.s[0], "stroke-width": 2, "stroke-linejoin": "round" }));
    axes.forEach((a, i) => { const [x, y] = pt(i, a[1]); const c = svg("circle", { cx: x, cy: y, r: 4, fill: T.s[0], stroke: T.surface, "stroke-width": 2, tabindex: 0 }); c.addEventListener("pointermove", (e) => Viz.Tip.show(e.clientX, e.clientY, { title: a[0], rows: [{ name: "Niveau", value: a[1] + " / 5" }] })); c.addEventListener("pointerleave", Viz.Tip.hide); s.append(c); });
    box.append(s);
  });

  /* ── Carte live (données du projet) ───────────────────────────────────── */
  loadJSON("data/agg_sales.json").then(({ meta, sales }) => {
    const C = meta.columns.sales, im = C.indexOf("m"), ir = C.indexOf("rev");
    const monthly = new Array(meta.months.length).fill(0);
    sales.forEach((r) => (monthly[r[im]] += r[ir]));
    const sum = (a, b) => monthly.slice(a, b).reduce((x, y) => x + y, 0);
    const cur = sum(22, 34), prev = sum(10, 22);
    document.getElementById("heroFig").textContent = fmt.eurK(cur);
    const d = cur / prev - 1, el = document.getElementById("heroDelta"); el.textContent = (d >= 0 ? "▲ " : "▼ ") + fmt.signedPct(d);
    const mo = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
    const lab = (i) => mo[+meta.months[i].slice(5) - 1] + " " + meta.months[i].slice(2, 4);
    Viz.cols(document.getElementById("heroChart"), { values: monthly, x: meta.months, xTick: (i) => (meta.months[i].endsWith("-01") ? meta.months[i].slice(0, 4) : ""), xFull: lab, fmt: fmt.eurK, measure: "CA net", height: 130, highlight: (i) => i >= 22, aria: "CA net mensuel" });
  }).catch(() => { document.getElementById("heroFig").textContent = "—"; });
})();
