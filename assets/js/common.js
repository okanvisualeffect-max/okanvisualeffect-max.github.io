/* Utilitaires communs : thème, navigation, révélations, compteurs, coloration syntaxique, fetch JSON. */
(function () {
  const root = document.documentElement;

  /* ── Thème (clair par défaut) ────────────────────────────────────────── */
  function applyTheme(t) { root.dataset.theme = t; window.dispatchEvent(new Event("themechange")); }
  function initTheme() {
    let t = "light";
    try { t = localStorage.getItem("theme-v2") || "light"; } catch (e) {}
    root.dataset.theme = t;
    document.querySelectorAll("[data-theme-toggle]").forEach((b) =>
      b.addEventListener("click", () => {
        const n = root.dataset.theme === "light" ? "dark" : "light";
        try { localStorage.setItem("theme-v2", n); } catch (e) {}
        applyTheme(n);
      }));
  }
  // appliqué le plus tôt possible (évite le flash)
  try { const s = localStorage.getItem("theme-v2"); if (s) root.dataset.theme = s; } catch (e) {}

  /* ── Navigation mobile, apparition au scroll ──────────────────────────── */
  function initNav() {
    const b = document.querySelector(".nav-burger"), l = document.querySelector(".nav-links");
    if (b && l) b.addEventListener("click", () => { l.classList.toggle("open"); b.setAttribute("aria-expanded", l.classList.contains("open")); });
    l && l.addEventListener("click", (e) => { if (e.target.tagName === "A") l.classList.remove("open"); });
    const links = [...document.querySelectorAll('.nav-links a[href^="#"]')];
    if (links.length && "IntersectionObserver" in window) {
      const map = new Map(links.map((a) => [a.getAttribute("href").slice(1), a]));
      const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { links.forEach((a) => a.classList.remove("active")); map.get(e.target.id)?.classList.add("active"); } }), { rootMargin: "-45% 0px -50% 0px" });
      map.forEach((_, id) => { const s = document.getElementById(id); s && io.observe(s); });
    }
  }
  function initReveal() {
    const els = document.querySelectorAll(".reveal");
    if (!("IntersectionObserver" in window)) return els.forEach((e) => e.classList.add("in"));
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { threshold: 0.12 });
    els.forEach((e) => { const sibs = [...e.parentElement.children].filter((c) => c.classList.contains("reveal")); e.style.setProperty("--d", Math.min(sibs.indexOf(e), 5)); io.observe(e); });
  }

  /* ── Mouvements : capsule de navigation, estompage du hero, inclinaison ── */
  function initMotion() {
    const nav = document.querySelector(".nav"), hero = document.querySelector(".hero .container");
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let tick = false;
    const onScroll = () => {
      const y = window.scrollY; nav && nav.classList.toggle("scrolled", y > 24);
      if (hero && !calm) { const p = Math.min(1, y / (hero.offsetHeight * 0.9)); hero.style.opacity = String(1 - p * 0.85); hero.style.transform = `translate3d(0, ${p * 36}px, 0) scale(${1 - p * 0.04})`; }
      tick = false;
    };
    addEventListener("scroll", () => { if (!tick) { tick = true; requestAnimationFrame(onScroll); } }, { passive: true }); onScroll();
    if (calm || !matchMedia("(hover: hover)").matches) return;
    document.querySelectorAll("[data-tilt]").forEach((el) => {
      el.addEventListener("pointermove", (e) => { const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5; el.style.transform = `perspective(1100px) rotateX(${-y * 5}deg) rotateY(${x * 6}deg) translate3d(0, -4px, 0)`; });
      el.addEventListener("pointerleave", () => { el.style.transform = ""; });
    });
  }

  /* ── Compteurs animés ─────────────────────────────────────────────────── */
  function countUp(el) {
    const to = parseFloat(el.dataset.to), dec = +(el.dataset.dec || 0), suffix = el.dataset.suffix || "";
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fmt = (v) => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(v) + suffix;
    if (reduce) return (el.textContent = fmt(to));
    const t0 = performance.now(), D = 1100;
    (function tick(t) { const p = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - p, 3); el.textContent = fmt(to * e); if (p < 1) requestAnimationFrame(tick); })(t0);
  }
  function initCounters() {
    const els = document.querySelectorAll("[data-to]");
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { countUp(e.target); io.unobserve(e.target); } }), { threshold: 0.6 });
    els.forEach((e) => { const sibs = [...e.parentElement.children].filter((c) => c.classList.contains("reveal")); e.style.setProperty("--d", Math.min(sibs.indexOf(e), 5)); io.observe(e); });
  }

  /* ── Mouvements : capsule de navigation, estompage du hero, inclinaison ── */
  function initMotion() {
    const nav = document.querySelector(".nav"), hero = document.querySelector(".hero .container");
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let tick = false;
    const onScroll = () => {
      const y = window.scrollY; nav && nav.classList.toggle("scrolled", y > 24);
      if (hero && !calm) { const p = Math.min(1, y / (hero.offsetHeight * 0.9)); hero.style.opacity = String(1 - p * 0.85); hero.style.transform = `translate3d(0, ${p * 36}px, 0) scale(${1 - p * 0.04})`; }
      tick = false;
    };
    addEventListener("scroll", () => { if (!tick) { tick = true; requestAnimationFrame(onScroll); } }, { passive: true }); onScroll();
    if (calm || !matchMedia("(hover: hover)").matches) return;
    document.querySelectorAll("[data-tilt]").forEach((el) => {
      el.addEventListener("pointermove", (e) => { const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5; el.style.transform = `perspective(1100px) rotateX(${-y * 5}deg) rotateY(${x * 6}deg) translate3d(0, -4px, 0)`; });
      el.addEventListener("pointerleave", () => { el.style.transform = ""; });
    });
  }

  /* ── Coloration syntaxique minimale (SQL / DAX / M / Python) ──────────── */
  const KW = {
    sql: "SELECT FROM WHERE GROUP BY ORDER HAVING JOIN LEFT RIGHT INNER OUTER ON AS WITH UNION ALL DISTINCT CASE WHEN THEN ELSE END AND OR NOT IN IS NULL LIKE BETWEEN EXISTS OVER PARTITION ROWS PRECEDING CURRENT ROW UNBOUNDED LIMIT DESC ASC INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE INDEX PRIMARY KEY REFERENCES UNIQUE DEFAULT INTEGER BIGINT SMALLINT VARCHAR CHAR DECIMAL DATE TEXT CAST MERGE USING MATCHED",
    dax: "VAR RETURN IF SWITCH TRUE FALSE BLANK DEFINE EVALUATE MEASURE ORDER BY DESC ASC NOT IN AND OR",
    m: "let in each if then else and or not true false null type as try otherwise",
    py: "def return import from as if elif else for in while with class lambda not and or is None True False try except raise assert yield pass break continue print",
  };
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  function highlight(code, lang) {
    const kw = new Set((KW[lang] || "").split(" ").map((k) => (lang === "sql" ? k : k.toLowerCase())));
    const caseKw = lang === "sql" || lang === "dax";
    const com = lang === "py" ? "#.*" : lang === "sql" ? "--.*" : "\\/\\/.*|--.*";
    const re = new RegExp(`(${com}|\\/\\*[\\s\\S]*?\\*\\/)|("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*')|(\\b\\d+(?:\\.\\d+)?\\b)|(\\[[^\\]\\n]+\\])|([A-Za-zÀ-ÿ_][\\wÀ-ÿ.]*)(?=\\s*\\()|([A-Za-z_][\\w]*)`, "g");
    let out = "", last = 0, m;
    while ((m = re.exec(code))) {
      out += esc(code.slice(last, m.index)); last = re.lastIndex;
      if (m[1]) out += `<span class="com">${esc(m[1])}</span>`;
      else if (m[2]) out += `<span class="str">${esc(m[2])}</span>`;
      else if (m[3]) out += `<span class="num">${m[3]}</span>`;
      else if (m[4]) out += lang === "dax" ? `<span class="id">${esc(m[4])}</span>` : esc(m[4]);
      else if (m[5]) out += kw.has(caseKw ? m[5].toUpperCase() : m[5].toLowerCase()) ? `<span class="kw">${esc(m[5])}</span>` : `<span class="fn">${esc(m[5])}</span>`;
      else if (m[6]) out += kw.has(caseKw ? m[6].toUpperCase() : m[6].toLowerCase()) ? `<span class="kw">${esc(m[6])}</span>` : esc(m[6]);
    }
    return out + esc(code.slice(last));
  }
  function codeBlock(title, code, lang) {
    const d = document.createElement("div"); d.className = "code";
    const h = document.createElement("header"); const s = document.createElement("span"); s.textContent = title;
    const b = document.createElement("button"); b.className = "copy"; b.type = "button"; b.textContent = "copier";
    b.addEventListener("click", async () => { try { await navigator.clipboard.writeText(code); b.textContent = "copié"; } catch (e) { b.textContent = "échec"; } setTimeout(() => (b.textContent = "copier"), 1500); });
    h.append(s, b);
    const pre = document.createElement("pre"); const c = document.createElement("code"); c.innerHTML = highlight(code, lang); pre.append(c);
    d.append(h, pre); return d;
  }

  /* ── Données / formats ────────────────────────────────────────────────── */
  const cache = {};
  const loadJSON = (u) => (cache[u] ||= fetch(u).then((r) => { if (!r.ok) throw new Error(u + " → " + r.status); return r.json(); }));
  const nf = (d) => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
  const n0 = nf(0), n1 = nf(1), n2 = nf(2);
  const fmt = {
    num: (v) => n0.format(v), n1: (v) => n1.format(v), n2: (v) => n2.format(v),
    eur: (v) => n0.format(v) + " €",
    eurK: (v) => { const a = Math.abs(v); return a >= 1e6 ? n2.format(v / 1e6) + " M€" : a >= 1e3 ? n0.format(v / 1e3) + " k€" : n0.format(v) + " €"; },
    axis: (v) => { const a = Math.abs(v); return a >= 1e6 ? n1.format(v / 1e6).replace(",0", "") + " M" : a >= 1e3 ? n0.format(v / 1e3) + " k" : n0.format(v); },
    pct: (v) => n1.format(v * 100) + " %", pct0: (v) => n0.format(v * 100) + " %",
    signedPct: (v) => (v >= 0 ? "+" : "−") + n1.format(Math.abs(v) * 100) + " %",
  };

  window.OR = { applyTheme, highlight, codeBlock, loadJSON, fmt, countUp };
  document.addEventListener("DOMContentLoaded", () => { initTheme(); initNav(); initReveal(); initMotion(); initCounters(); document.querySelectorAll("[data-print]").forEach((b) => b.addEventListener("click", () => window.print())); });
})();
