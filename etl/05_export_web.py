"""05 — Couche de service : agrégats JSON consommés par le rapport interactif du site.

Équivalent d'un « modèle sémantique » exposé au front : des cubes agrégés compacts
(mois × région × catégorie × canal × segment) qui permettent le filtrage croisé côté navigateur.
Toutes les valeurs proviennent de la couche GOLD.
"""
import json
import numpy as np
import pandas as pd
from common import *

G = lambda n, **k: pd.read_csv(GOLD / f"{n}.csv", **k)
fs, fo = G("fact_sales"), G("fact_order_fulfillment")
dc, dp, dg, dch = G("dim_customer", parse_dates=["acquisition_date"]), G("dim_product"), G("dim_geography"), G("dim_channel")

REG = REGION_NAMES + ["Inconnue"]
SEG = SEGMENTS + ["Inconnu"]
ym = lambda k: (k // 10000 - 2024) * 12 + (k // 100 % 100 - 1)

seg_by_key = dict(zip(dc.customer_key, dc.segment)); cid_by_key = dict(zip(dc.customer_key, dc.customer_id))
reg_by_geo = dict(zip(dg.geography_key, dg.region)); cat_by_prod = dict(zip(dp.product_key, dp.category))

x = fs.copy()
x["m"] = x.date_key.map(ym)
x["r"] = x.geography_key.map(reg_by_geo).map(REG.index)
x["c"] = x.product_key.map(cat_by_prod).map(CATEGORIES.index)
x["ch"] = x.channel_key.map(dict(zip(dch.channel_key, dch.channel_name))).map(CHANNELS.index)
x["s"] = x.customer_key.map(seg_by_key).map(SEG.index)
x["y"] = x.m // 12

# niveau commande (1 commande = 1 canal, 1 région, 1 segment, 1 catégorie)
o = x.groupby("order_id").agg(m=("m", "first"), r=("r", "first"), c=("c", "first"), ch=("ch", "first"), s=("s", "first")).reset_index()
o = o.merge(fo[["order_id", "is_late"]], on="order_id")
o["ord"] = 1; o["shp"] = (o.ch != CHANNELS.index("Magasin")).astype(int); o["lat"] = o.is_late
keys = ["m", "r", "c", "ch", "s"]
ao = o.groupby(keys)[["ord", "shp", "lat"]].sum()
al = x.groupby(keys).agg(rev=("net_revenue", "sum"), cost=("cost_amount", "sum"), qty=("quantity", "sum"),
                         ret=("returned_revenue", "sum"), disc=("discount_amount", "sum"))
agg = al.join(ao, how="left").fillna(0).reset_index()
cols = keys + ["rev", "cost", "qty", "ord", "ret", "shp", "lat", "disc"]
rows = agg[cols].round(0).astype(int).values.tolist()
assert abs(agg.rev.sum() - fs.net_revenue.sum()) < 1, "agrégat ≠ gold"
assert int(agg.ord.sum()) == fo.order_id.nunique()

# produits
pk = ["product_key", "y", "r", "ch", "s"]
ap = x.groupby(pk).agg(rev=("net_revenue", "sum"), cost=("cost_amount", "sum"), qty=("quantity", "sum")).reset_index()
ap["product_key"] = ap.product_key - 1
prows = ap.round(0).astype(int).values.tolist()
p = dp[dp.product_key > 0].sort_values("product_key")

# ───────────── clients : RFM + cohortes + séries mensuelles (hors inconnus) ─────
xs = x[x.customer_key > 0].copy()
xs["customer_id"] = xs.customer_key.map(cid_by_key)
xs["odate"] = pd.to_datetime(xs.date_key.astype(str), format="%Y%m%d")
cust = xs.groupby("customer_id").agg(last=("odate", "max"), first=("odate", "min"), freq=("order_id", "nunique"), mon=("net_revenue", "sum"))
cust["rec"] = (AS_OF - cust["last"]).dt.days
R = np.select([cust.rec <= 30, cust.rec <= 90, cust.rec <= 180, cust.rec <= 365], [5, 4, 3, 2], 1)
F = np.select([cust.freq == 1, cust.freq == 2, cust.freq <= 4, cust.freq <= 7], [1, 2, 3, 4], 5)
M = pd.qcut(cust.mon.rank(method="first"), 5, labels=False) + 1
cust["R"], cust["F"], cust["M"] = R, F, M.values
def seg(r):
    if r.R >= 4 and r.F >= 4: return "Champions"
    if r.R >= 3 and r.F >= 3: return "Loyaux"
    if r.R >= 4 and r.F <= 2: return "Prometteurs"
    if r.R <= 2 and r.F >= 3: return "À risque"
    if r.R <= 2: return "Endormis"
    return "À potentiel"
cust["rfm"] = cust.apply(seg, axis=1)
RFM_DEF = {"Champions": "R ≥ 4 et F ≥ 4 · achètent souvent et récemment", "Loyaux": "R ≥ 3 et F ≥ 3 · base régulière",
           "Prometteurs": "R ≥ 4 et F ≤ 2 · récents, peu d'achats", "À potentiel": "R = 3 · à activer",
           "À risque": "R ≤ 2 et F ≥ 3 · bons clients qui s'éloignent", "Endormis": "R ≤ 2 et F ≤ 2 · inactifs"}
rfm = []
for name in RFM_DEF:
    g = cust[cust.rfm == name]
    rfm.append(dict(segment=name, definition=RFM_DEF[name], customers=int(len(g)), revenue=round(float(g.mon.sum())),
                    avg_recency=round(float(g.rec.mean()), 0) if len(g) else 0, avg_frequency=round(float(g.freq.mean()), 2) if len(g) else 0,
                    avg_monetary=round(float(g.mon.mean()), 0) if len(g) else 0))

# cohortes : nouveaux clients (acquis depuis 2024-01), rétention mensuelle M0..M11
newc = dc[(dc.cohort != "Historique") & (dc.cohort != "N/A") & (dc.is_current == 1)][["customer_id", "cohort"]]
act = xs[["customer_id", "odate"]].assign(mo=xs.odate.dt.to_period("M")).drop_duplicates(["customer_id", "mo"])
act = act.merge(newc, on="customer_id")
act["k"] = (act.mo - pd.PeriodIndex(act.cohort, freq="M")).map(lambda d: d.n)
sizes = newc.groupby("cohort").size()
cohort_labels = [str(pp) for pp in MONTHS]
cohorts = []
for cl in cohort_labels:
    n = int(sizes.get(cl, 0)); row = []
    for k in range(12):
        if pd.Period(cl, "M") + k > MONTHS[-1]: row.append(None)
        else: row.append(round(act[(act.cohort == cl) & (act.k == k)].customer_id.nunique() / n, 4) if n else None)
    cohorts.append(dict(cohort=cl, size=n, retention=row))

active = act.groupby("mo").size()  # (nouveaux uniquement) — remplacé ci-dessous par tous les clients
act_all = xs.assign(mo=xs.odate.dt.to_period("M")).groupby("mo").customer_id.nunique()
new_m = sizes.reindex(cohort_labels).fillna(0).astype(int).tolist()
customers_kpi = dict(
    total_customers_with_orders=int(len(cust)), repeat_rate=round(float((cust.freq >= 2).mean()), 4),
    avg_revenue_per_customer=round(float(cust.mon.mean()), 0), avg_orders_per_customer=round(float(cust.freq.mean()), 2),
    active_by_month=[int(act_all.get(pp, 0)) for pp in MONTHS], new_by_month=new_m)

meta = dict(
    months=[str(pp) for pp in MONTHS], regions=REG, categories=CATEGORIES, channels=CHANNELS, segments=SEG, years=[2024, 2025, 2026],
    as_of=str(AS_OF.date()),
    products=[dict(name=r.product_name, brand=r.brand, category=CATEGORIES.index(r.category), price=float(r.list_price)) for r in p.itertuples()],
    tile_grid={"Île-de-France": [2, 1], "Hauts-de-France": [2, 0], "Normandie": [1, 1], "Grand Est": [3, 1], "Bretagne": [0, 2],
               "Pays de la Loire": [1, 2], "Centre-Val de Loire": [2, 2], "Bourgogne-Franche-Comté": [3, 2], "Nouvelle-Aquitaine": [1, 3],
               "Auvergne-Rhône-Alpes": [2, 3], "Occitanie": [1, 4], "Provence-Alpes-Côte d'Azur": [2, 4], "Corse": [3, 4]},
    columns=dict(sales=cols, products=pk + ["rev", "cost", "qty"]))
json.dump(dict(meta=meta, sales=rows), open(WEB / "agg_sales.json", "w"), ensure_ascii=False, separators=(",", ":"))
json.dump(dict(rows=prows), open(WEB / "agg_products.json", "w"), separators=(",", ":"))
json.dump(dict(rfm=rfm, cohorts=cohorts, kpi=customers_kpi), open(WEB / "agg_customers.json", "w"), ensure_ascii=False, separators=(",", ":"))

# ───────────────────────────── traçabilité du pipeline ────────────────────────
sl = json.load(open(WORK / "silver_log.json")); gl = json.load(open(WORK / "gold_log.json")); dq = json.load(open(WEB / "dq_report.json"))
json.dump(dict(as_of=str(AS_OF.date()), layers=sl["layers"], gold_rows=gl["rows"], rules=sl["rules"],
               durations=dict(silver_s=sl["duration_s"], gold_s=gl["duration_s"], dq_s=dq["duration_s"]),
               dq=dict(total=dq["total"], passed=dq["passed"], warnings=dq["warnings"], failed=dq["failed"])),
          open(WEB / "pipeline_run.json", "w"), ensure_ascii=False, indent=1)

import os
for f in ("agg_sales", "agg_products", "agg_customers"):
    print(f"  {f}.json  {os.path.getsize(WEB / (f + '.json')) / 1024:.0f} Ko")
print(f"  {len(rows):,} cellules ventes · {len(prows):,} cellules produits · RFM: " + ", ".join(f"{r['segment']}={r['customers']}" for r in rfm))
