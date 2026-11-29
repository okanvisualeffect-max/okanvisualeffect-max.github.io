/* Mini-bibliothèque de graphiques SVG (sans dépendance).
   Respecte les spécifications de marques : barres ≤ 24 px à extrémité arrondie 4 px, lignes 2 px,
   marqueurs r ≥ 4 avec anneau de surface, grille en filet plein, infobulle + réticule, légende dès 2 séries,
   couleurs lues dans les variables CSS (thèmes clair / sombre), jamais de double axe. */
(function () {
  const NS = "http://www.w3.org/2000/svg";
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const theme = () => ({
    surface: css("--surface"), ink: css("--ink"), ink2: css("--ink-2"), ink3: css("--ink-3"), grid: css("--grid"), axis: css("--axis"),
    s: Array.from({ length: 8 }, (_, i) => css("--s" + (i + 1))), muted: css("--muted-mark"), pos: css("--pos"), neg: css("--neg"),
    dark: document.documentElement.dataset.theme !== "light",
  });
  const F = () => OR.fmt;

  function svg(tag, attrs = {}, kids = []) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    (Array.isArray(kids) ? kids : [kids]).forEach((c) => { if (c != null) e.append(c.nodeType ? c : document.createTextNode(c)); });
    return e;
  }
  function h(tag, attrs = {}, kids = []) {
    const e = document.createElement(tag);
    for (const k in attrs) if (attrs[k] != null) k === "text" ? (e.textContent = attrs[k]) : e.setAttribute(k, attrs[k]);
    (Array.isArray(kids) ? kids : [kids]).forEach((c) => { if (c != null) e.append(c.nodeType ? c : document.createTextNode(c)); });
    return e;
  }

  /* ── Montage réactif (redessine au resize et au changement de thème) ──── */
  const mounts = new Set();
  function mount(el, draw) {
    const m = { el, w: 0 };
    m.run = () => {
      if (!el.isConnected) { mounts.delete(m); return; }
      const w = Math.floor(el.clientWidth); if (!w) return;
      m.w = w; el.replaceChildren(); draw(el, w, theme());
    };
    new ResizeObserver(() => { if (Math.abs(el.clientWidth - m.w) > 1) m.run(); }).observe(el);
    mounts.add(m); m.run(); return m;
  }
  window.addEventListener("themechange", () => mounts.forEach((m) => m.run()));

  /* ── Infobulle (valeur en avant, libellé secondaire ; textContent uniquement) ─ */
  const Tip = (() => {
    let el;
    const ensure = () => el || (el = document.body.appendChild(h("div", { class: "tip", role: "tooltip" })));
    return {
      show(x, y, { title, rows = [], foot }) {
        const t = ensure(); t.replaceChildren();
        if (title) t.append(h("div", { class: "t-h", text: title }));
        rows.forEach((r) => t.append(h("div", { class: "t-r" }, [
          h("span", {}, [r.key ? h("i", { class: "key", style: `background:${r.key}` }) : null, r.name]), h("b", { text: r.value })])));
        if (foot) t.append(h("div", { class: "t-h", style: "margin:6px 0 0", text: foot }));
        t.classList.add("on");
        const w = t.offsetWidth, hh = t.offsetHeight;
        let px = x + 14, py = y + 14; if (px + w > innerWidth - 8) px = x - w - 14; if (py + hh > innerHeight - 8) py = y - hh - 14;
        t.style.left = Math.max(8, px) + "px"; t.style.top = Math.max(8, py) + "px";
      },
      hide() { el && el.classList.remove("on"); },
      at(node, content) { const r = node.getBoundingClientRect(); this.show(r.left + r.width / 2, r.top, content); },
    };
  })();

  /* ── Échelles / ticks ──────────────────────────────────────────────────── */
  function niceTicks(max, n = 4) {
    if (!(max > 0)) return [0, 1];
    const raw = max / n, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
    const out = []; for (let v = 0; v <= max + step * 0.999; v += step) { out.push(+v.toFixed(10)); if (out.length > 12) break; }
    return out;
  }
  const lerp = (a, b, t) => a + (b - a) * t;
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const mix = (c1, c2, t) => { const a = hex(c1), b = hex(c2); return "#" + a.map((v, i) => Math.round(lerp(v, b[i], t)).toString(16).padStart(2, "0")).join(""); };
  const lum = (c) => { const [r, g, b] = hex(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const onFill = (c) => (lum(c) > 0.38 ? "#0b0b0b" : "#ffffff");
  // rampe séquentielle bleue (une seule teinte) : clair → foncé en thème clair, inversée en thème sombre
  const STEPS = ["#cce3fd", "#b6d5f8", "#9dc8f7", "#84b9f3", "#6aabf1", "#519ced", "#338ced", "#257de0", "#2370cd", "#1b64be", "#1757ac", "#0f4a96", "#0e3d7e"];
  function ramp(t, T) {
    t = Math.max(0, Math.min(1, t));
    const seq = T.dark ? STEPS.slice(3).reverse() : STEPS;       // sombre : faible = foncé (se fond dans la surface)
    const p = t * (seq.length - 1), i = Math.min(seq.length - 2, Math.floor(p));
    return mix(seq[i], seq[i + 1], p - i);
  }
  const barPath = (x, y, w, hgt, r, dir) => {          // extrémité arrondie côté "données" uniquement
    r = Math.max(0, Math.min(r, Math.abs(w) / 2, hgt / 2));
    if (dir === "right") return `M${x},${y}H${x + w - r}a${r},${r} 0 0 1 ${r},${r}V${y + hgt - r}a${r},${r} 0 0 1 ${-r},${r}H${x}Z`;
    return `M${x},${y + hgt}V${y + r}a${r},${r} 0 0 1 ${r},${-r}H${x + w - r}a${r},${r} 0 0 1 ${r},${r}V${y + hgt}Z`;       // up
  };
  const textW = (s, px = 12) => s.length * px * 0.56;

  /* ── Barres horizontales classées (valeur en bout de barre) ────────────── */
  function barH(el, items, o = {}) {
    mount(el, (box, W, T) => {
      const rowH = o.rowH || 30, bar = Math.min(o.bar || 16, 24), n = items.length;
      const lw = Math.min(o.labelW || 150, Math.max(80, Math.max(...items.map((d) => textW(d.label, 12.5))) + 8)), maxCh = Math.floor(lw / 6.9);
      const vw = o.valueW || 72, left = lw + 8, right = vw, iw = Math.max(40, W - left - right);
      const max = o.max || Math.max(...items.map((d) => d.value), 1e-9);
      const s = svg("svg", { width: W, height: n * rowH + 2, role: "img", "aria-label": o.aria || "Barres classées" });
      const sel = o.selected;
      items.forEach((d, i) => {
        const y = i * rowH, w = Math.max(2, (Math.max(d.value, 0) / max) * iw), dim = sel != null && sel !== d.id, col = d.color || o.color || T.s[0];
        const g = svg("g", { opacity: dim ? 0.35 : 1, tabindex: 0, role: "button", "aria-label": `${d.label} : ${o.fmt(d.value)}`, style: "cursor:" + (o.onClick ? "pointer" : "default") });
        g.append(svg("rect", { x: 0, y, width: W, height: rowH, fill: "transparent" }),
          svg("text", { x: lw, y: y + rowH / 2 + 4, "text-anchor": "end", "font-size": 12.5, fill: T.ink2 }, d.label.length > maxCh ? d.label.slice(0, maxCh - 1) + "…" : d.label),
          svg("path", { d: barPath(left, y + (rowH - bar) / 2, w, bar, 4, "right"), fill: col }),
          svg("text", { x: left + w + 8, y: y + rowH / 2 + 4, "font-size": 12.5, fill: T.ink, "font-weight": 600 }, o.fmt(d.value)));
        if (o.sub) g.append(svg("text", { x: W, y: y + rowH / 2 + 4, "text-anchor": "end", "font-size": 11, fill: T.ink3 }, o.sub(d)));
        const tip = () => ({ title: d.label, rows: [{ key: col, name: o.measure || "Valeur", value: o.fmt(d.value) }, ...(o.extra ? o.extra(d) : [])] });
        g.addEventListener("pointermove", (e) => Tip.show(e.clientX, e.clientY, tip())); g.addEventListener("pointerleave", Tip.hide);
        g.addEventListener("focus", () => Tip.at(g, tip())); g.addEventListener("blur", Tip.hide);
        if (o.onClick) { g.addEventListener("click", () => o.onClick(d)); g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); o.onClick(d); } }); }
        s.append(g);
      });
      s.append(svg("line", { x1: left, x2: left, y1: 0, y2: n * rowH, stroke: T.axis }));
      box.append(s);
    });
  }


  /* ── Barres divergentes (écart à zéro) : bleu = hausse, rouge = baisse ─── */
  function barDiv(el, items, o = {}) {
    mount(el, (box, W, T) => {
      const rowH = 30, bar = 16, lw = Math.min(172, Math.max(80, Math.max(...items.map((d) => textW(d.label, 12.5))) + 8)), left = lw + 8, padV = 76;
      const mn = Math.min(0, ...items.map((d) => d.value)), mx = Math.max(0, ...items.map((d) => d.value)), iw = Math.max(40, W - left - padV * 2), span = mx - mn || 1;
      const zero = left + padV + ((0 - mn) / span) * iw, n = items.length;
      const s = svg("svg", { width: W, height: n * rowH + 2, role: "img", "aria-label": o.aria || "Écarts" });
      items.forEach((d, i) => {
        const y = i * rowH, w = (Math.abs(d.value) / span) * iw, pos = d.value >= 0, col = pos ? T.pos : T.neg, x = pos ? zero : zero - w;
        const g = svg("g", { tabindex: 0, role: "button", "aria-label": `${d.label} : ${o.fmt(d.value)}`, style: "cursor:" + (o.onClick ? "pointer" : "default"), opacity: o.selected != null && o.selected !== d.id ? 0.35 : 1 });
        const bw = Math.max(2, w);
        g.append(svg("rect", { x: 0, y, width: W, height: rowH, fill: "transparent" }),
          svg("text", { x: lw, y: y + rowH / 2 + 4, "text-anchor": "end", "font-size": 12.5, fill: T.ink2 }, d.label.length > Math.floor(lw / 6.9) ? d.label.slice(0, Math.floor(lw / 6.9) - 1) + "…" : d.label),
          svg("path", { d: barPath(pos ? zero : zero - bw, y + (rowH - bar) / 2, bw, bar, 4, pos ? "right" : "left"), fill: col }),
          svg("text", { x: pos ? zero + w + 8 : zero - w - 8, y: y + rowH / 2 + 4, "text-anchor": pos ? "start" : "end", "font-size": 12.5, "font-weight": 600, fill: T.ink }, (pos ? "▲ " : "▼ ") + o.fmt(d.value)));
        const tip = () => ({ title: d.label, rows: [{ key: col, name: o.measure || "Écart", value: o.fmt(d.value) }, ...(o.extra ? o.extra(d) : [])] });
        g.addEventListener("pointermove", (e) => Tip.show(e.clientX, e.clientY, tip())); g.addEventListener("pointerleave", Tip.hide);
        g.addEventListener("focus", () => Tip.at(g, tip())); g.addEventListener("blur", Tip.hide);
        if (o.onClick) { g.addEventListener("click", () => o.onClick(d)); g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); o.onClick(d); } }); }
        s.append(g);
      });
      s.append(svg("line", { x1: zero, x2: zero, y1: 0, y2: n * rowH, stroke: T.axis }));
      box.append(s);
    });
  }

  /* ── Courbes multi-séries (réticule, infobulle unique, étiquettes de fin) ─ */
  function line(el, o) {
    mount(el, (box, W, T) => {
      const H = o.height || 230, pad = { l: 44, r: o.endLabels === false ? 14 : 66, t: 10, b: 26 };
      const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b, n = o.x.length;
      const all = o.series.flatMap((s) => s.values.concat(s.band ? s.band[1] : [])).filter((v) => v != null);
      const ticks = niceTicks(Math.max(...all, 1e-9), 4), ymax = ticks[ticks.length - 1];
      const X = (i) => pad.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw), Y = (v) => pad.t + ih - (v / ymax) * ih;
      const s = svg("svg", { width: W, height: H, role: "img", "aria-label": o.aria || "Courbes" });
      ticks.forEach((v) => { s.append(svg("line", { x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v), stroke: v === 0 ? T.axis : T.grid }), svg("text", { x: pad.l - 8, y: Y(v) + 4, "text-anchor": "end", "font-size": 11, fill: T.ink2 }, (o.fmtAxis || F().axis)(v))); });
      const every = Math.max(1, Math.ceil(52 / (iw / Math.max(1, n - 1))));
      for (let i = 0; i < n; i += every) { const lab = o.xTick ? o.xTick(i) : o.x[i]; if (lab) s.append(svg("text", { x: X(i), y: H - 7, "text-anchor": "middle", "font-size": 11, fill: T.ink2 }, lab)); }
      const colorOf = (sr, k) => sr.color || T.s[k] || T.s[0];
      o.series.forEach((sr, k) => {
        const c = colorOf(sr, k);
        if (sr.band) { const pts = sr.band[0].map((v, i) => (v != null ? [X(i), Y(v)] : null)).filter(Boolean), pts2 = sr.band[1].map((v, i) => (v != null ? [X(i), Y(v)] : null)).filter(Boolean).reverse(); s.append(svg("polygon", { points: pts.concat(pts2).map((p) => p.join(",")).join(" "), fill: c, opacity: 0.14 })); }
        let d = "", pen = false, areaD = "";
        sr.values.forEach((v, i) => { if (v == null) { pen = false; return; } d += (pen ? "L" : "M") + X(i).toFixed(1) + "," + Y(v).toFixed(1); pen = true; });
        if (sr.area && !sr.dashed) { const idx = sr.values.map((v, i) => (v != null ? i : -1)).filter((i) => i >= 0); if (idx.length) s.append(svg("path", { d: d + `L${X(idx[idx.length - 1])},${Y(0)}L${X(idx[0])},${Y(0)}Z`, fill: c, opacity: 0.1 })); }
        s.append(svg("path", { d, fill: "none", stroke: c, "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "stroke-dasharray": sr.dashed ? "5 4" : null }));
      });
      // étiquettes de fin (≤ 4 séries et sans collision) + marqueur de fin
      const ends = o.series.map((sr, k) => { let i = sr.values.length - 1; while (i >= 0 && sr.values[i] == null) i--; return { sr, k, i, y: i >= 0 ? Y(sr.values[i]) : null }; }).filter((e) => e.i >= 0 && !e.sr.noEnd);
      const okLabels = o.endLabels !== false && o.series.length <= 4 && ends.every((a, ia) => ends.every((b, ib) => ia === ib || Math.abs(a.y - b.y) > 15));
      ends.forEach((e) => {
        const c = colorOf(e.sr, e.k);
        s.append(svg("circle", { cx: X(e.i), cy: e.y, r: 4, fill: c, stroke: T.surface, "stroke-width": 2 }));
        if (okLabels) s.append(svg("text", { x: X(e.i) + 9, y: e.y + 4, "font-size": 11.5, fill: T.ink2 }, e.sr.short || e.sr.name));
      });
      // réticule
      const cross = svg("line", { y1: pad.t, y2: pad.t + ih, stroke: T.ink3, "stroke-width": 1, opacity: 0 }), dots = svg("g", {});
      const hit = svg("rect", { x: pad.l, y: pad.t, width: iw, height: ih, fill: "transparent", tabindex: 0, "aria-label": "Valeurs par période (flèches gauche/droite)" });
      const at = (i, cx, cy) => {
        i = Math.max(0, Math.min(n - 1, i)); cross.setAttribute("x1", X(i)); cross.setAttribute("x2", X(i)); cross.setAttribute("opacity", 1); dots.replaceChildren();
        const rows = [];
        o.series.forEach((sr, k) => { const v = sr.values[i]; if (v == null) return; const c = colorOf(sr, k); dots.append(svg("circle", { cx: X(i), cy: Y(v), r: 4, fill: c, stroke: T.surface, "stroke-width": 2 })); rows.push({ key: c, name: sr.name, value: o.fmt(v) }); });
        Tip.show(cx ?? (box.getBoundingClientRect().left + X(i)), cy ?? box.getBoundingClientRect().top + 30, { title: o.xFull ? o.xFull(i) : o.x[i], rows });
        return i;
      };
      let cur = n - 1;
      hit.addEventListener("pointermove", (e) => { const r = hit.getBoundingClientRect(); cur = at(Math.round(((e.clientX - r.left) / r.width) * (n - 1)), e.clientX, e.clientY); });
      hit.addEventListener("pointerleave", () => { cross.setAttribute("opacity", 0); dots.replaceChildren(); Tip.hide(); });
      hit.addEventListener("keydown", (e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); cur = at(cur + (e.key === "ArrowRight" ? 1 : -1)); } });
      hit.addEventListener("blur", () => { cross.setAttribute("opacity", 0); dots.replaceChildren(); Tip.hide(); });
      s.append(cross, dots, hit); box.append(s);
      if (o.series.length >= 2) box.append(legend(o.series.map((sr, k) => ({ name: sr.name, color: colorOf(sr, k), line: true, dashed: sr.dashed }))));
    });
  }

  function legend(items) {
    return h("div", { class: "legend" }, items.map((it) => h("span", {}, [h("i", { class: it.line ? "line" : "", style: `background:${it.color}` + (it.dashed ? ";background:repeating-linear-gradient(90deg," + it.color + " 0 4px,transparent 4px 7px)" : "") }), it.name])));
  }

  /* ── Colonnes (série mensuelle, une teinte, mise en avant d'une période) ── */
  function cols(el, o) {
    mount(el, (box, W, T) => {
      const H = o.height || 170, pad = { l: 40, r: 8, t: 8, b: 24 }, iw = W - pad.l - pad.r, ih = H - pad.t - pad.b, n = o.values.length;
      const ticks = niceTicks(Math.max(...o.values, 1), 3), ymax = ticks[ticks.length - 1], band = iw / n, bw = Math.min(24, Math.max(3, band - 2));
      const Y = (v) => pad.t + ih - (v / ymax) * ih;
      const s = svg("svg", { width: W, height: H, role: "img", "aria-label": o.aria || "Colonnes" });
      ticks.forEach((v) => s.append(svg("line", { x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v), stroke: v === 0 ? T.axis : T.grid }), svg("text", { x: pad.l - 6, y: Y(v) + 4, "text-anchor": "end", "font-size": 11, fill: T.ink2 }, F().axis(v))));
      const every = Math.max(1, Math.ceil(46 / band));
      o.values.forEach((v, i) => {
        const x = pad.l + i * band + (band - bw) / 2, on = o.highlight ? o.highlight(i) : true;
        const g = svg("g", {}, [svg("rect", { x: pad.l + i * band, y: pad.t, width: band, height: ih, fill: "transparent" }),
          svg("path", { d: barPath(x, Y(v), bw, Math.max(1, ih - (Y(v) - pad.t)), Math.min(4, bw / 2), "up"), fill: o.color || T.s[0], opacity: on ? 1 : 0.3 })]);
        const tip = () => ({ title: o.xFull ? o.xFull(i) : o.x[i], rows: [{ key: o.color || T.s[0], name: o.measure, value: o.fmt(v) }] });
        g.addEventListener("pointermove", (e) => Tip.show(e.clientX, e.clientY, tip())); g.addEventListener("pointerleave", Tip.hide);
        s.append(g);
        if (i % every === 0) s.append(svg("text", { x: x + bw / 2, y: H - 7, "text-anchor": "middle", "font-size": 11, fill: T.ink2 }, o.xTick ? o.xTick(i) : o.x[i]));
      });
      box.append(s);
    });
  }

  /* ── Carte de chaleur (séquentielle, une teinte) ───────────────────────── */
  function heat(el, o) {   // o: rows[], cols[], values[][] (null = vide), fmt, cellH, label(v)
    mount(el, (box, W, T) => {
      const lw = o.labelW || 70, top = 22, cH = o.cellH || 22, iw = W - lw, cW = iw / o.cols.length, nR = o.rows.length;
      const flat = o.values.flat().filter((v) => v != null), mn = o.min ?? Math.min(...flat), mx = o.max ?? Math.max(...flat);
      const s = svg("svg", { width: W, height: top + nR * cH, role: "img", "aria-label": o.aria || "Carte de chaleur" });
      o.cols.forEach((c, j) => s.append(svg("text", { x: lw + j * cW + cW / 2, y: 14, "text-anchor": "middle", "font-size": 11, fill: T.ink2 }, c)));
      o.rows.forEach((r, i) => {
        s.append(svg("text", { x: lw - 8, y: top + i * cH + cH / 2 + 4, "text-anchor": "end", "font-size": o.rowFont || 11.5, fill: T.ink2 }, r));
        o.values[i].forEach((v, j) => {
          if (v == null) return;
          const fill = ramp((v - mn) / (mx - mn || 1), T), x = lw + j * cW, y = top + i * cH;
          const g = svg("g", { tabindex: -1 }, [svg("rect", { x: x + 1, y: y + 1, width: Math.max(1, cW - 2), height: cH - 2, rx: 3, fill })]);
          if (cH >= 16 && cW >= 34) g.append(svg("text", { x: x + cW / 2, y: y + cH / 2 + 3.5, "text-anchor": "middle", "font-size": 10, "font-weight": 500, fill: onFill(fill) }, o.label ? o.label(v) : o.fmt(v)));
          const tip = () => ({ title: `${r} · ${o.cols[j]}`, rows: [{ key: fill, name: o.measure || "Valeur", value: o.fmt(v) }].concat(o.extra ? o.extra(i, j) : []) });
          g.addEventListener("pointermove", (e) => { g.firstChild.setAttribute("stroke", T.ink); Tip.show(e.clientX, e.clientY, tip()); });
          g.addEventListener("pointerleave", () => { g.firstChild.removeAttribute("stroke"); Tip.hide(); });
          s.append(g);
        });
      });
      box.append(s);
    });
  }

  /* ── Cascade (pont N-1 → N) : bleu = hausse, rouge = baisse, gris = totaux ─ */
  function waterfall(el, o) {  // o.steps [{label,value,total?}]
    mount(el, (box, W, T) => {
      const H = o.height || 250, pad = { l: 44, r: 8, t: 22, b: 44 }, iw = W - pad.l - pad.r, ih = H - pad.t - pad.b, n = o.steps.length;
      let run = 0; const bars = o.steps.map((st) => { if (st.total) { run = st.value; return { ...st, y0: 0, y1: st.value }; } const y0 = run; run += st.value; return { ...st, y0, y1: run }; });
      const mx = Math.max(...bars.map((b) => Math.max(b.y0, b.y1)), 1), ticks = niceTicks(mx, 4), ymax = ticks[ticks.length - 1];
      const Y = (v) => pad.t + ih - (v / ymax) * ih, band = iw / n, bw = Math.min(24, band * 0.6);
      const s = svg("svg", { width: W, height: H, role: "img", "aria-label": o.aria || "Cascade" });
      ticks.forEach((v) => s.append(svg("line", { x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v), stroke: v === 0 ? T.axis : T.grid }), svg("text", { x: pad.l - 6, y: Y(v) + 4, "text-anchor": "end", "font-size": 11, fill: T.ink2 }, F().axis(v))));
      bars.forEach((b, i) => {
        const x = pad.l + i * band + (band - bw) / 2, top = Y(Math.max(b.y0, b.y1)), bot = Y(Math.min(b.y0, b.y1)), col = b.total ? T.muted : b.value >= 0 ? T.pos : T.neg;
        const g = svg("g", { tabindex: 0, "aria-label": `${b.label} ${o.fmt(b.value)}` }, [
          svg("rect", { x: pad.l + i * band, y: pad.t, width: band, height: ih, fill: "transparent" }),
          svg("rect", { x, y: top, width: bw, height: Math.max(2, bot - top), rx: 3, fill: col })]);
        const txt = b.total ? o.fmt(b.value) : (b.value >= 0 ? "▲ +" : "▼ −") + o.fmt(Math.abs(b.value));
        g.append(svg("text", { x: x + bw / 2, y: top - 6, "text-anchor": "middle", "font-size": 11, "font-weight": 600, fill: T.ink }, txt));
        const tip = () => ({ title: b.full || b.label, rows: [{ key: col, name: b.total ? "Total" : "Variation", value: (b.total || b.value < 0 ? "" : "+") + o.fmt(b.value) }] });
        g.addEventListener("pointermove", (e) => Tip.show(e.clientX, e.clientY, tip())); g.addEventListener("pointerleave", Tip.hide); g.addEventListener("focus", () => Tip.at(g, tip())); g.addEventListener("blur", Tip.hide);
        s.append(g);
        if (i < n - 1) s.append(svg("line", { x1: x + bw, x2: x + band, y1: Y(b.y1), y2: Y(b.y1), stroke: T.axis }));
        const lab = b.short || b.label;
        s.append(svg("text", { x: x + bw / 2, y: H - 24, "text-anchor": "middle", "font-size": 11, fill: T.ink2 }, lab));
      });
      box.append(s);
    });
  }

  /* ── Nuage de points (une teinte + emphase, zone de capture au plus proche) ─ */
  function scatter(el, o) {   // o.points [{x,y,label,cat}], o.focus(cat) bool
    mount(el, (box, W, T) => {
      const H = o.height || 270, pad = { l: 48, r: 14, t: 12, b: 38 }, iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
      const tx = niceTicks(Math.max(...o.points.map((p) => p.x), 1e-9), 5), ty = niceTicks(Math.max(...o.points.map((p) => p.y), 1e-9), 4), xm = tx[tx.length - 1], ym = ty[ty.length - 1];
      const X = (v) => pad.l + (v / xm) * iw, Y = (v) => pad.t + ih - (v / ym) * ih;
      const s = svg("svg", { width: W, height: H, role: "img", "aria-label": o.aria || "Nuage de points" });
      ty.forEach((v) => s.append(svg("line", { x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v), stroke: v === 0 ? T.axis : T.grid }), svg("text", { x: pad.l - 6, y: Y(v) + 4, "text-anchor": "end", "font-size": 11, fill: T.ink2 }, o.fmtY(v))));
      tx.forEach((v) => s.append(svg("text", { x: X(v), y: H - 22, "text-anchor": "middle", "font-size": 11, fill: T.ink2 }, o.fmtX(v))));
      s.append(svg("text", { x: pad.l + iw / 2, y: H - 5, "text-anchor": "middle", "font-size": 11.5, fill: T.ink2 }, o.xTitle), svg("text", { x: 12, y: pad.t + ih / 2, "text-anchor": "middle", "font-size": 11.5, fill: T.ink2, transform: `rotate(-90 12 ${pad.t + ih / 2})` }, o.yTitle));
      const dots = o.points.map((p) => { const f = o.focus ? o.focus(p) : true; const c = svg("circle", { cx: X(p.x), cy: Y(p.y), r: f ? 5 : 4, fill: f ? T.s[0] : T.muted, opacity: f ? 0.9 : 0.5, stroke: T.surface, "stroke-width": 2 }); s.append(c); return c; });
      const placed = [];
      [...o.points].sort((a, b) => b.x - a.x).slice(0, 4).forEach((p) => {
        const px = X(p.x), py = Y(p.y), left = px > pad.l + iw * 0.7;
        if (placed.some(([qx, qy]) => Math.abs(qx - px) < 110 && Math.abs(qy - py) < 14)) return; placed.push([px, py]);
        s.append(svg("text", { x: px + (left ? -8 : 8), y: py - 8, "text-anchor": left ? "end" : "start", "font-size": 11, fill: T.ink2 }, p.label));
      });
      const hit = svg("rect", { x: pad.l, y: pad.t, width: iw, height: ih, fill: "transparent" }); let hv = -1;
      hit.addEventListener("pointermove", (e) => {
        const r = hit.getBoundingClientRect(), mx = e.clientX - r.left + pad.l, my = e.clientY - r.top + pad.t; let b = -1, bd = 1e9;
        o.points.forEach((p, i) => { const d = (X(p.x) - mx) ** 2 + (Y(p.y) - my) ** 2; if (d < bd) { bd = d; b = i; } });
        if (bd > 40 * 40) { Tip.hide(); return; }
        const p = o.points[b]; if (hv >= 0) dots[hv].setAttribute("stroke", T.surface); hv = b; dots[b].setAttribute("stroke", T.ink);
        Tip.show(e.clientX, e.clientY, { title: p.label, rows: o.tip(p).map((r) => ({ name: r[0], value: r[1] })) });
      });
      hit.addEventListener("pointerleave", () => { if (hv >= 0) dots[hv].setAttribute("stroke", T.surface); hv = -1; Tip.hide(); });
      s.append(hit); box.append(s);
    });
  }

  /* ── Mini courbe (12 points, contexte en gris, période courante en accent) ─ */
  function spark(el, values, o = {}) {
    mount(el, (box, W, T) => {
      const H = o.height || 34, v = values.filter((x) => x != null); if (v.length < 2) return;
      const mn = Math.min(...v), mx = Math.max(...v), X = (i) => 3 + (i / (v.length - 1)) * (W - 6), Y = (x) => 4 + (1 - (x - mn) / (mx - mn || 1)) * (H - 8);
      const s = svg("svg", { width: W, height: H, "aria-hidden": "true" });
      s.append(svg("path", { d: v.map((x, i) => (i ? "L" : "M") + X(i) + "," + Y(x)).join(""), fill: "none", stroke: T.muted, "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" }));
      const k = Math.max(0, v.length - 3);
      s.append(svg("path", { d: v.slice(k).map((x, i) => (i ? "L" : "M") + X(i + k) + "," + Y(x)).join(""), fill: "none", stroke: T.s[0], "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" }),
        svg("circle", { cx: X(v.length - 1), cy: Y(v[v.length - 1]), r: 4, fill: T.s[0], stroke: T.surface, "stroke-width": 2 }));
      box.append(s);
    });
  }

  window.Viz = { svg, h, mount, Tip, niceTicks, ramp, onFill, barH, barDiv, line, cols, heat, waterfall, scatter, spark, legend, theme, mix };
})();
