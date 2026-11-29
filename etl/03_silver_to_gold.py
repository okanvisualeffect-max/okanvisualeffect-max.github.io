"""03 — SILVER → GOLD : modèle dimensionnel en étoile (Kimball).

• Clés de substitution + membres « inconnu » (-1)
• dim_customer en SCD type 2 ; la clé de fait est résolue *à la date de commande*
• dim_date en rôles multiples (commande / expédition / livraison)
• Deux types de faits : transactionnel (fact_sales) et snapshot cumulatif (fact_order_fulfillment)
"""
import json, time
from datetime import date, timedelta
import numpy as np
import pandas as pd
from common import *
from dictionary import DICTIONARY

t0 = time.time()
S = lambda n, **k: pd.read_csv(SILVER / f"{n}.csv", **k)

# ───────────────────────────────── dim_date ──────────────────────────────────
def easter(y):                                              # algorithme grégorien (Meeus/Jones/Butcher)
    a, b, c = y % 19, y // 100, y % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25; g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    mo = (h + l - 7 * m + 114) // 31; da = (h + l - 7 * m + 114) % 31 + 1
    return date(y, mo, da)

hol = {}
for y in range(2021, 2028):
    for (m, d), n in {(1, 1): "Jour de l'An", (5, 1): "Fête du Travail", (5, 8): "Victoire 1945", (7, 14): "Fête nationale",
                      (8, 15): "Assomption", (11, 1): "Toussaint", (11, 11): "Armistice", (12, 25): "Noël"}.items():
        hol[date(y, m, d)] = n
    e = easter(y)
    hol[e + timedelta(1)] = "Lundi de Pâques"; hol[e + timedelta(39)] = "Ascension"; hol[e + timedelta(50)] = "Lundi de Pentecôte"

MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]
JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
d = pd.DataFrame({"date": pd.date_range("2021-01-01", "2026-12-31")})
d["date_key"] = d.date.dt.strftime("%Y%m%d").astype(int)
d["year"] = d.date.dt.year; d["quarter"] = d.date.dt.quarter; d["month_no"] = d.date.dt.month
d["month_name"] = d.month_no.map(lambda m: MOIS[m - 1]); d["year_month"] = d.date.dt.strftime("%Y-%m")
d["iso_week"] = d.date.dt.isocalendar().week.astype(int)
d["day_name"] = d.date.dt.dayofweek.map(lambda i: JOURS[i])
d["is_weekend"] = (d.date.dt.dayofweek >= 5).astype(int)
d["is_holiday_fr"] = d.date.dt.date.map(lambda x: int(x in hol))
d["is_sales_period"] = (((d.month_no == 1) & (d.date.dt.day >= 8)) | ((d.month_no == 2) & (d.date.dt.day <= 4)) |
                        ((d.month_no == 6) & (d.date.dt.day >= 25)) | ((d.month_no == 7) & (d.date.dt.day <= 22))).astype(int)
def black_friday(y):
    nov = [date(y, 11, k) for k in range(1, 31) if date(y, 11, k).weekday() == 3]
    return nov[3] + timedelta(1)
bf = {black_friday(y) for y in range(2021, 2028)}
d["is_black_friday"] = d.date.dt.date.map(lambda x: int(x in bf))
dim_date = d[["date_key", "date", "year", "quarter", "month_no", "month_name", "year_month", "iso_week", "day_name",
              "is_weekend", "is_holiday_fr", "is_sales_period", "is_black_friday"]]

# ─────────────────────────────── dim_channel ─────────────────────────────────
dim_channel = pd.DataFrame({"channel_key": [1, 2, 3], "channel_name": CHANNELS, "is_digital": [1, 0, 1],
                            "fulfillment_mode": ["Livraison", "Retrait magasin", "Livraison"]})
ch_key = dict(zip(dim_channel.channel_name, dim_channel.channel_key))

# ─────────────────────────────── dim_product ─────────────────────────────────
p = S("products").sort_values("product_ref").reset_index(drop=True)
p.insert(0, "product_key", range(1, len(p) + 1))
p["price_band"] = pd.cut(p.list_price, [0, 50, 150, 300, 1e9], labels=["< 50 €", "50–150 €", "150–300 €", "> 300 €"]).astype(str)
dim_product = p.rename(columns={"product_ref": "product_id", "unit_cost": "std_cost"})[
    ["product_key", "product_id", "product_name", "brand", "category", "price_band", "list_price", "std_cost"]]
dim_product = pd.concat([pd.DataFrame([dict(product_key=-1, product_id="N/A", product_name="Produit inconnu", brand="N/A",
                                            category="N/A", price_band="N/A", list_price=0, std_cost=0)]), dim_product], ignore_index=True)
prod_key = dict(zip(p.product_ref, p.product_key))

# ────────────────────────────── dim_geography ────────────────────────────────
g = [(c, dep, reg) for reg, (_, cities) in REGIONS.items() for c, dep in cities]
dim_geography = pd.DataFrame(g, columns=["city", "department_code", "region"]).drop_duplicates("city").reset_index(drop=True)
dim_geography.insert(0, "geography_key", range(1, len(dim_geography) + 1)); dim_geography["country"] = "France"
dim_geography = pd.concat([pd.DataFrame([dict(geography_key=-1, city="Inconnue", department_code="N/A", region="Inconnue", country="N/A")]),
                           dim_geography], ignore_index=True)
geo_key = dict(zip(dim_geography.city, dim_geography.geography_key))

# ─────────────────────────── dim_customer (SCD type 2) ───────────────────────
c = S("customers"); a = S("address_history", parse_dates=["valid_from"]).sort_values(["customer_id", "valid_from"])
c["acquisition_date"] = pd.to_datetime(c.acquisition_date)
a["next_from"] = a.groupby("customer_id").valid_from.shift(-1)
a["valid_to"] = (a.next_from - pd.Timedelta(days=1)).fillna(pd.Timestamp("9999-12-31"))
a["is_current"] = a.next_from.isna().astype(int)
a["version_no"] = a.groupby("customer_id").cumcount() + 1
dc = a.merge(c, on="customer_id", how="left")
dc["cohort"] = np.where(dc.acquisition_date >= START, dc.acquisition_date.dt.strftime("%Y-%m"), "Historique")
dc = dc.sort_values(["customer_id", "version_no"]).reset_index(drop=True)
dc.insert(0, "customer_key", range(1, len(dc) + 1))
dim_customer = dc[["customer_key", "customer_id", "segment", "acquisition_date", "cohort", "email_hash", "city", "region",
                   "valid_from", "valid_to", "is_current", "version_no"]].copy()
unknown = pd.DataFrame([dict(customer_key=-1, customer_id="C_UNKNOWN", segment="Inconnu", acquisition_date=pd.NaT, cohort="N/A",
                             email_hash="N/A", city="Inconnue", region="Inconnue", valid_from=pd.Timestamp("1900-01-01"),
                             valid_to=pd.Timestamp("9999-12-31"), is_current=1, version_no=1)])
dim_customer = pd.concat([unknown, dim_customer], ignore_index=True)

# ──────────────────────────────── fact_sales ─────────────────────────────────
o = S("order_lines", parse_dates=["order_date", "ship_date", "delivered_date"])
f = o.sort_values("order_date")
f = pd.merge_asof(f, dc[["customer_id", "valid_from", "customer_key", "city"]].sort_values("valid_from"),
                  left_on="order_date", right_on="valid_from", by="customer_id", direction="backward")
f["customer_key"] = f.customer_key.fillna(-1).astype(int)
f["geography_key"] = f.city.map(geo_key).fillna(-1).astype(int)
f["product_key"] = f.product_ref.map(prod_key).astype(int)
f["channel_key"] = f.channel.map(ch_key).astype(int)
f["gross_amount"] = (f.quantity * f.unit_price).round(2)
f["discount_amount"] = (f.gross_amount * f.discount_pct).round(2)
f["net_revenue"] = (f.gross_amount - f.discount_amount).round(2)
f["cost_amount"] = (f.quantity * f.unit_cost).round(2)
f["gross_margin"] = (f.net_revenue - f.cost_amount).round(2)
f["returned_revenue"] = (f.net_revenue * f.is_returned).round(2)
for src, dst in (("order_date", "date_key"), ("ship_date", "ship_date_key"), ("delivered_date", "delivered_date_key")):
    f[dst] = f[src].dt.strftime("%Y%m%d").astype(int)
f = f.sort_values(["order_id", "line_no"]).reset_index(drop=True)
f.insert(0, "sales_key", range(1, len(f) + 1))
fact_sales = f[["sales_key", "order_id", "line_no", "date_key", "ship_date_key", "delivered_date_key", "customer_key", "product_key",
                "geography_key", "channel_key", "quantity", "gross_amount", "discount_amount", "net_revenue", "cost_amount",
                "gross_margin", "is_returned", "returned_revenue"]]

# ─────────────────── fact_order_fulfillment (snapshot cumulatif) ──────────────
f["lead"] = (f.delivered_date - f.order_date).dt.days
fo = f.groupby("order_id").agg(order_date_key=("date_key", "first"), ship_date_key=("ship_date_key", "first"),
                               delivered_date_key=("delivered_date_key", "first"), customer_key=("customer_key", "first"),
                               channel_key=("channel_key", "first"), geography_key=("geography_key", "first"),
                               line_count=("line_no", "count"), order_net_revenue=("net_revenue", "sum"),
                               promised_days=("promised_days", "first"), lead_days=("lead", "first")).reset_index()
fo["is_late"] = ((fo.lead_days > fo.promised_days) & (fo.channel_key != ch_key["Magasin"])).astype(int)
fo["order_net_revenue"] = fo.order_net_revenue.round(2)
fact_order_fulfillment = fo

# ───────────────────────────────── écriture ──────────────────────────────────
def out(df, name):
    df = df.copy()
    for col in df.columns:
        if pd.api.types.is_datetime64_any_dtype(df[col]): df[col] = df[col].dt.strftime("%Y-%m-%d")
    df.to_csv(GOLD / f"{name}.csv", index=False)
    return len(df)

counts = {n: out(df, n) for n, df in dict(dim_date=dim_date, dim_customer=dim_customer, dim_product=dim_product,
                                          dim_geography=dim_geography, dim_channel=dim_channel, fact_sales=fact_sales,
                                          fact_order_fulfillment=fact_order_fulfillment).items()}
for t in DICTIONARY: t["rows"] = counts[t["name"]]
json.dump(DICTIONARY, open(WEB / "data_dictionary.json", "w"), ensure_ascii=False, indent=1)
json.dump(dict(rows=counts, duration_s=round(time.time() - t0, 2)), open(WORK / "gold_log.json", "w"), indent=1)
print("  gold écrit :", " · ".join(f"{k}={v:,}" for k, v in counts.items()))
tot = fact_sales.net_revenue.sum()
print(f"  CA net total {tot/1e6:.2f} M€ · marge {fact_sales.gross_margin.sum()/tot:.1%} · retours {fact_sales.returned_revenue.sum()/tot:.1%}")
by_year = fact_sales.assign(y=fact_sales.date_key // 10000).groupby("y").net_revenue.sum()
print("  CA par année :", {int(k): round(v / 1e6, 2) for k, v in by_year.items()})
