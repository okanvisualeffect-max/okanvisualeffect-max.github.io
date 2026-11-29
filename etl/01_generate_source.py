"""01 — Génère les "systèmes sources" (couche BRONZE) : ERP, CRM, PIM.

Simule le comportement de ~7 000 clients sur 34 mois (janv. 2024 → oct. 2026) :
saisonnalité (soldes, Black Friday), churn par segment, croissance du digital,
déménagements de clients (→ SCD2), retours, retards de livraison…

Puis INJECTE volontairement des anomalies réalistes (doublons, dates au mauvais
format, casse incohérente, produits orphelins, régions manquantes…) que la couche
silver devra détecter et corriger.
"""
import numpy as np
import pandas as pd
from common import *

rng = np.random.default_rng(SEED)
N_M = len(MONTHS)

# ─────────────────────────────── PIM : produits ───────────────────────────────
prod_rows = []
for cat, items in CATALOG.items():
    for name, brand, price, ratio in items:
        prod_rows.append(dict(category=cat, product_name=name, brand=brand, list_price=price, cost_ratio=ratio))
products = pd.DataFrame(prod_rows)
products.insert(0, "product_ref", [f"SKU-{i:03d}" for i in range(1, len(products) + 1)])
products["unit_cost"] = (products.list_price * products.cost_ratio).round(2)

# ─────────────────────────────── CRM : clients ────────────────────────────────
SEG_P = [0.28, 0.57, 0.15]
SEG_RATE = {"Fidèle": 0.26, "Occasionnel": 0.06, "B2B": 0.30}        # commandes / mois / client actif
SEG_CHURN = {"Fidèle": 0.012, "Occasionnel": 0.040, "B2B": 0.015}   # hazard mensuel
SEG_ALIVE0 = {"Fidèle": 0.80, "Occasionnel": 0.45, "B2B": 0.75}     # actifs au 01/01/2024 (base historique)

cust = []
n_base = 2600
for i in range(n_base):
    acq = pd.Timestamp("2021-01-01") + pd.Timedelta(days=int(rng.integers(0, 1095)))
    cust.append((acq, -1))
for mi, per in enumerate(MONTHS):
    n = int(round(160 * 1.015 ** mi))
    max_day = 25 if mi == N_M - 1 else per.days_in_month
    for _ in range(n):
        cust.append((per.to_timestamp() + pd.Timedelta(days=int(rng.integers(0, max_day))), mi))
customers = pd.DataFrame(cust, columns=["acquisition_date", "acq_m"])
customers.insert(0, "customer_id", [f"C{i:05d}" for i in range(1, len(customers) + 1)])
customers["segment"] = rng.choice(SEGMENTS, size=len(customers), p=SEG_P)
w = np.array([REGIONS[r][0] for r in REGION_NAMES]); w = w / w.sum()
customers["region0"] = rng.choice(REGION_NAMES, size=len(customers), p=w)

# historique d'adresses (SCD2 en source) : ~4 % de déménageurs
addr = []
def pick_city(region):
    city, dep = REGIONS[region][1][int(rng.integers(0, len(REGIONS[region][1])))]
    pc = "20000" if dep.startswith("2") else f"{dep}{int(rng.integers(0, 999)):03d}"
    return city, pc
for r in customers.itertuples():
    city, pc = pick_city(r.region0)
    addr.append((r.customer_id, city, pc, r.region0, r.acquisition_date.normalize()))
    if rng.random() < 0.04:
        lo = max(r.acquisition_date + pd.Timedelta(days=60), pd.Timestamp("2024-03-01"))
        if lo < AS_OF - pd.Timedelta(days=30):
            mv = lo + pd.Timedelta(days=int(rng.integers(0, (AS_OF - pd.Timedelta(days=30) - lo).days)))
            new_reg = r.region0 if rng.random() < 0.4 else rng.choice([x for x in REGION_NAMES if x != r.region0])
            c2, p2 = pick_city(new_reg)
            addr.append((r.customer_id, c2, p2, new_reg, mv.normalize()))
addr = pd.DataFrame(addr, columns=["customer_id", "city", "postal_code", "region", "valid_from"]).sort_values(["customer_id", "valid_from"])

# ─────────────────────── Simulation des commandes (ERP) ───────────────────────
month_no = np.array([p.month for p in MONTHS])
SEASON = {1: 1.05, 2: .92, 3: .90, 4: .90, 5: .95, 6: 1.00, 7: .98, 8: .78, 9: 1.00, 10: 1.05, 11: 1.30, 12: 1.45}
season = np.array([SEASON[m] for m in month_no])

n_c = len(customers)
seg_arr = customers.segment.values
rate = np.array([SEG_RATE[s] for s in seg_arr]) * rng.gamma(2.0, 0.5, n_c)     # hétérogénéité client
churn = np.array([SEG_CHURN[s] for s in seg_arr])
start_m = np.where(customers.acq_m.values < 0, 0, customers.acq_m.values)
alive0 = np.array([rng.random() < SEG_ALIVE0[s] for s in seg_arr])
alive0 = np.where(customers.acq_m.values >= 0, True, alive0)
churn_at = start_m + rng.geometric(churn)                                       # mois du churn
lam = rate[:, None] * season[None, :] * (1 + 0.004 * np.arange(N_M))[None, :]
mm = np.arange(N_M)[None, :]
active = (mm >= start_m[:, None]) & (mm < churn_at[:, None]) & alive0[:, None]
cnt = rng.poisson(lam) * active
first = customers.acq_m.values >= 0
for i in np.where(first)[0]:                                                   # 1re commande = mois d'acquisition
    cnt[i, customers.acq_m.values[i]] = max(1, cnt[i, customers.acq_m.values[i]])
    cnt[i, : customers.acq_m.values[i]] = 0

CAT_W = np.array([.20, .18, .22, .12, .16, .12])
CAT_G = np.array([0.0, 0.0, -0.006, 0.012, 0.006, 0.003])
def cat_weights(mi, seg):
    m = month_no[mi]; w = CAT_W * np.exp(CAT_G * mi)
    if m == 11: w = w * [1.8, 1.0, 1.2, 1.0, 1.1, 2.2]
    if m == 12: w = w * [1.3, 1.1, 1.0, 0.9, 1.5, 3.0]
    if m in (1, 6, 7): w = w * [1, 1, 1.4, 1, 1, 1]
    if m in (3, 4, 5, 6): w = w * [1, 1, 1, 1.4, 1, 1]
    if m in (9, 10): w = w * [1, 1.25, 1, 1, 1, 1]
    if seg == "B2B": w = w * [2.0, 1.5, 0.3, 0.8, 0.3, 0.5]
    return w / w.sum()

cat_idx = {c: products.index[products.category == c].values for c in CATEGORIES}
prod_w = {c: (products.list_price.values[cat_idx[c]] ** -0.5) for c in CATEGORIES}
prod_w = {c: v / v.sum() for c, v in prod_w.items()}
RET_P = {"Électronique": .07, "Maison & Déco": .05, "Mode": .16, "Sport & Outdoor": .06, "Beauté & Santé": .03, "Jeux & Loisirs": .04}

addr_by_c = {c: g.sort_values("valid_from")[["valid_from", "region", "city"]].values.tolist() for c, g in addr.groupby("customer_id")}
def addr_at(cid, d):
    cur = None
    for vf, reg, city in addr_by_c[cid]:
        if vf <= d: cur = (reg, city)
    return cur or (addr_by_c[cid][0][1], addr_by_c[cid][0][2])

rows, oid = [], 0
cids = customers.customer_id.values
for ci, mi in zip(*np.where(cnt > 0)):
    per = MONTHS[mi]; seg = seg_arr[ci]
    for _ in range(int(cnt[ci, mi])):
        oid += 1
        m = month_no[mi]
        dmax = 25 if mi == N_M - 1 else per.days_in_month
        dw = np.ones(dmax)
        if m == 11: dw[21:] = 3
        if m == 12: dw[:20] = 1.5
        day = int(rng.choice(np.arange(dmax), p=dw / dw.sum())) + 1
        odate = pd.Timestamp(per.year, per.month, day)
        if odate < customers.acquisition_date.values[ci]: odate = pd.Timestamp(customers.acquisition_date.values[ci]).normalize()
        if mi == customers.acq_m.values[ci]: odate = max(odate, pd.Timestamp(customers.acquisition_date.values[ci]).normalize())
        if odate > pd.Timestamp(per.year, per.month, dmax): odate = pd.Timestamp(per.year, per.month, dmax)
        # canal
        w_web = .38 + .0045 * mi; w_mkp = .12 + .0025 * mi
        pc = np.array([w_web, 1 - w_web - w_mkp, w_mkp]) if seg != "B2B" else np.array([.6, .4, 0.0])
        channel = rng.choice(CHANNELS, p=pc / pc.sum())
        cat = rng.choice(CATEGORIES, p=cat_weights(mi, seg))
        reg, _city = addr_at(cids[ci], odate)
        n_lines = min(5, 1 + rng.poisson(0.6 + (1.0 if seg == "B2B" else 0)))
        # promotions
        if m in (1, 6, 7): p_disc, lo, hi = .55, .15, .40
        elif m == 11: p_disc, lo, hi = .70, .15, .35
        elif m == 12: p_disc, lo, hi = .25, .05, .20
        else: p_disc, lo, hi = .12, .05, .20
        # logistique (niveau commande)
        if channel == "Magasin":
            promised, lead, late = 0, 0, False
        else:
            promised = (3 if channel == "Web" else 4) + (2 if reg == "Corse" else 0)
            p_late = {11: .22, 12: .20, 8: .12}.get(m, .08) + (.12 if reg == "Corse" else 0) + (.06 if channel == "Marketplace" else 0)
            late = rng.random() < p_late
            lead = promised + int(rng.integers(1, 4)) if late else int(rng.integers(1, promised + 1))
        ship_date = odate + pd.Timedelta(days=0 if channel == "Magasin" else 1)
        deliv = odate + pd.Timedelta(days=lead)
        yrs = mi / 12
        used = set()
        for ln in range(1, n_lines + 1):
            p = int(rng.choice(cat_idx[cat], p=prod_w[cat]))
            if p in used and len(used) < len(cat_idx[cat]): continue
            used.add(p)
            pr = products.iloc[p]
            qty = 1 + int(rng.poisson(2.0 if seg == "B2B" and pr.list_price < 100 else 0.35))
            disc = round(float(rng.uniform(lo, hi)) / .05) * .05 if rng.random() < p_disc else 0.0
            unit_price = round(pr.list_price * 1.03 ** yrs, 2)
            unit_cost = round(pr.unit_cost * (1.035 if cat == "Électronique" else 1.02) ** yrs, 2)
            p_ret = RET_P[cat] * (1.0 if channel != "Magasin" else .4)
            rflag = (rng.random() < p_ret) and (deliv + pd.Timedelta(days=15) < AS_OF)
            rows.append((f"CMD-{oid:06d}", len(used), odate, cids[ci], pr.product_ref, min(qty, 12), unit_price, unit_cost,
                         round(disc, 2), channel, ship_date, deliv, promised, "Y" if rflag else "N"))

orders = pd.DataFrame(rows, columns=["order_id", "line_no", "order_date", "customer_id", "product_ref", "quantity", "unit_price",
                                     "unit_cost", "discount_pct", "channel", "ship_date", "delivered_date", "promised_days", "return_flag"])
print(f"  source propre : {len(orders):,} lignes · {orders.order_id.nunique():,} commandes · {n_c:,} clients")

# ───────────────────────── Injection d'anomalies (bronze) ─────────────────────
b = orders.copy()
for c in ("order_date", "ship_date", "delivered_date"):
    b[c] = b[c].dt.strftime("%Y-%m-%d")
b["unit_price"] = b["unit_price"].map(lambda x: f"{x:.2f}")
n = len(b)
def idx(p): return rng.choice(n, size=int(n * p), replace=False)

i_fr = idx(0.006)                                   # dates au format FR
for c in ("order_date", "ship_date", "delivered_date"):
    b.loc[b.index[i_fr], c] = pd.to_datetime(b.loc[b.index[i_fr], c]).dt.strftime("%d/%m/%Y")
i_dec = idx(0.004)                                  # prix avec virgule décimale
b.loc[b.index[i_dec], "unit_price"] = b.loc[b.index[i_dec], "unit_price"].str.replace(".", ",", regex=False)
i_pct = idx(0.003)                                  # remise saisie en % au lieu de fraction
b.loc[b.index[i_pct], "discount_pct"] = (b.loc[b.index[i_pct], "discount_pct"] * 100).round(0)
i_case = idx(0.04)                                  # casse / espaces incohérents
b.loc[b.index[i_case], "channel"] = b.loc[b.index[i_case], "channel"].map(lambda x: rng.choice([x.upper(), x.lower(), f" {x} "]))
i_neg = idx(0.0015); b.loc[b.index[i_neg], "quantity"] *= -1                   # quantités négatives
i_orph = idx(0.0025); b.loc[b.index[i_orph], "product_ref"] = "SKU-999"      # produit orphelin
i_null = idx(0.001); b.loc[b.index[i_null], "customer_id"] = None            # client inconnu
dups = b.sample(frac=0.008, random_state=SEED)                               # doublons exacts (rejeu de fichier)
b = pd.concat([b, dups], ignore_index=True).sample(frac=1, random_state=SEED).reset_index(drop=True)

crm = customers[["customer_id", "segment", "acquisition_date"]].copy()
crm["email"] = [f"client{int(c[1:]):05d}@example.com" for c in crm.customer_id]
crm["segment"] = [rng.choice([s, s.upper(), s.lower()]) if rng.random() < .05 else s for s in crm.segment]
crm["acquisition_date"] = crm.acquisition_date.dt.strftime("%Y-%m-%d")

addr_b = addr.copy(); addr_b["valid_from"] = addr_b.valid_from.dt.strftime("%Y-%m-%d")
miss = rng.choice(len(addr_b), size=int(len(addr_b) * .012), replace=False)
addr_b.loc[addr_b.index[miss], "region"] = None                              # région manquante (→ déduite du CP)

prod_b = products[["product_ref", "product_name", "category", "brand", "list_price", "unit_cost"]]

b.to_csv(BRONZE / "erp_order_lines.csv", index=False)
crm.to_csv(BRONZE / "crm_customers.csv", index=False)
addr_b.to_csv(BRONZE / "crm_address_history.csv", index=False)
prod_b.to_csv(BRONZE / "pim_products.csv", index=False)
print(f"  bronze écrit : erp_order_lines={len(b):,} · crm_customers={len(crm):,} · crm_address_history={len(addr_b):,} · pim_products={len(prod_b)}")
