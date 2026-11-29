"""04 — Tests de qualité de données (équivalent dbt tests / Great Expectations).

Chaque test renvoie un statut pass / warn / fail et le nombre de lignes en défaut.
Les résultats sont REELS : calculés sur les tables produites par les étapes 01-03.
"""
import json, time
import numpy as np
import pandas as pd
from common import *

t0 = time.time()
G = lambda n, **k: pd.read_csv(GOLD / f"{n}.csv", **k)
fs, fo = G("fact_sales"), G("fact_order_fulfillment")
dd, dc, dp, dg, dch = G("dim_date"), G("dim_customer", parse_dates=["valid_from", "valid_to"]), G("dim_product"), G("dim_geography"), G("dim_channel")
tests = []

def add(layer, table, name, kind, bad, detail, severity="fail", total=None):
    status = "pass" if bad == 0 else severity
    tests.append(dict(layer=layer, table=table, test=name, kind=kind, status=status, failing_rows=int(bad),
                      checked_rows=None if total is None else int(total), detail=detail))

def unique(t, df, col): add("gold", t, f"unique({col})", "unique", df.duplicated(col).sum(), f"{t}.{col} sans doublon", total=len(df))
def not_null(t, df, col): add("gold", t, f"not_null({col})", "not_null", df[col].isna().sum(), f"{t}.{col} toujours renseigné", total=len(df))
def rel(t, df, col, ref, refcol):
    add("gold", t, f"relationships({col} → {ref}.{refcol})", "relationships", (~df[col].isin(ref_df[ref][refcol])).sum(),
        f"Toutes les clés étrangères de {t}.{col} existent dans {ref}", total=len(df))

ref_df = dict(dim_date=dd, dim_customer=dc, dim_product=dp, dim_geography=dg, dim_channel=dch)

# unicité & non-nullité des clés
for t, df, col in [("fact_sales", fs, "sales_key"), ("dim_customer", dc, "customer_key"), ("dim_product", dp, "product_key"),
                   ("dim_geography", dg, "geography_key"), ("dim_channel", dch, "channel_key"), ("dim_date", dd, "date_key"),
                   ("fact_order_fulfillment", fo, "order_id")]:
    unique(t, df, col); not_null(t, df, col)
add("gold", "fact_sales", "unique(order_id, line_no)", "unique", fs.duplicated(["order_id", "line_no"]).sum(), "Grain respecté : 1 ligne par ligne de commande", total=len(fs))

# intégrité référentielle (étoile)
for col, ref, rc in [("date_key", "dim_date", "date_key"), ("ship_date_key", "dim_date", "date_key"), ("delivered_date_key", "dim_date", "date_key"),
                     ("customer_key", "dim_customer", "customer_key"), ("product_key", "dim_product", "product_key"),
                     ("geography_key", "dim_geography", "geography_key"), ("channel_key", "dim_channel", "channel_key")]:
    rel("fact_sales", fs, col, ref, rc)

# valeurs acceptées / plages
add("gold", "dim_channel", "accepted_values(channel_name)", "accepted_values", (~dch.channel_name.isin(CHANNELS)).sum(), "Canaux ∈ {Web, Magasin, Marketplace}", total=len(dch))
add("gold", "dim_customer", "accepted_values(segment)", "accepted_values", (~dc.segment.isin(SEGMENTS + ["Inconnu"])).sum(), "Segments ∈ {Fidèle, Occasionnel, B2B, Inconnu}", total=len(dc))
add("gold", "fact_sales", "range(quantity ≥ 1)", "accepted_range", (fs.quantity < 1).sum(), "Aucune quantité nulle ou négative", total=len(fs))
add("gold", "fact_sales", "range(net_revenue ≥ 0)", "accepted_range", (fs.net_revenue < 0).sum(), "Aucun CA négatif", total=len(fs))
disc = fs.discount_amount / fs.gross_amount
add("gold", "fact_sales", "range(0 ≤ discount ≤ 60 %)", "accepted_range", ((disc < 0) | (disc > .6)).sum(), "Remise cohérente avec la politique commerciale", total=len(fs))
mp = fs.gross_margin / fs.net_revenue
add("gold", "fact_sales", "range(taux de marge ≥ −20 %)", "business_rule", (mp < -.2).sum(), "Pas de vente à perte massive (remise > marge)", severity="warn", total=len(fs))
add("gold", "fact_sales", "expression(net = brut − remise)", "expression", ((fs.gross_amount - fs.discount_amount - fs.net_revenue).abs() > 0.011).sum(), "Cohérence arithmétique des mesures", total=len(fs))
add("gold", "fact_sales", "expression(date_key ≤ ship ≤ delivered)", "expression", ((fs.date_key > fs.ship_date_key) | (fs.ship_date_key > fs.delivered_date_key)).sum(), "Ordre chronologique des jalons", total=len(fs))

# SCD2 : pas de trou, pas de chevauchement, une seule version courante
real = dc[dc.customer_key > 0].sort_values(["customer_id", "valid_from"])
nxt = real.groupby("customer_id").valid_from.shift(-1)
gap = ((nxt - real.valid_to).dt.days != 1) & nxt.notna()
add("gold", "dim_customer", "scd2(continuité des périodes)", "scd2", gap.sum(), "valid_to + 1 jour = valid_from de la version suivante", total=len(real))
cur = real.groupby("customer_id").is_current.sum()
add("gold", "dim_customer", "scd2(1 seule version courante)", "scd2", (cur != 1).sum(), "Exactement une version is_current = 1 par client", total=len(cur))
m = fs.merge(dc[["customer_key", "valid_from", "valid_to"]], on="customer_key")
m = m[m.customer_key > 0]
d_ord = pd.to_datetime(m.date_key.astype(str), format="%Y%m%d")
add("gold", "fact_sales", "scd2(fait ∈ période de la version)", "scd2", ((d_ord < m.valid_from) | (d_ord > m.valid_to)).sum(),
    "Chaque vente pointe la version client valide le jour de la commande (point-in-time correct)", total=len(m))

# réconciliation comptable bronze → silver → gold
raw = pd.read_csv(BRONZE / "erp_order_lines.csv", dtype=str)
gross = lambda df: (pd.to_numeric(df.quantity) * pd.to_numeric(df.unit_price.astype(str).str.replace(",", "."))).sum()
dup = raw[raw.duplicated(keep="first")]
q = pd.read_csv(SILVER / "quarantine_order_lines.csv", dtype=str)
sv = pd.read_csv(SILVER / "order_lines.csv")
diff_silver = gross(raw) - gross(dup) - gross(q) - (sv.quantity * sv.unit_price).sum()
add("silver", "order_lines", "reconciliation(bronze = silver + rejets)", "reconciliation", int(abs(diff_silver) > 1),
    f"Écart de réconciliation brut bronze → silver : {diff_silver:+.2f} €", total=len(raw))
diff_gold = (sv.quantity * sv.unit_price).sum() - fs.gross_amount.sum()
add("gold", "fact_sales", "reconciliation(silver = gold)", "reconciliation", int(abs(diff_gold) > 1),
    f"Écart de réconciliation CA brut silver → gold : {diff_gold:+.2f} €", total=len(fs))
add("gold", "fact_sales", "volume(lignes silver = lignes gold)", "volume", abs(len(sv) - len(fs)), "Aucune ligne perdue en chargement", total=len(sv))

# fraîcheur
last = pd.to_datetime(fs.date_key.max(), format="%Y%m%d")
lag = (AS_OF - last).days
add("gold", "fact_sales", "freshness(≤ 7 jours)", "freshness", int(lag > 7), f"Dernière commande : {last:%d/%m/%Y} · retard de {lag} j vs date de référence", total=None)

# détection d'anomalies (information)
daily = fs.groupby("date_key").net_revenue.sum()
z = (daily - daily.rolling(28, min_periods=14).mean()) / daily.rolling(28, min_periods=14).std()
add("gold", "fact_sales", "anomaly(CA quotidien > 3σ)", "anomaly", int((z.abs() > 3).sum()),
    "Jours dont le CA s'écarte de plus de 3σ de la moyenne mobile 28 j (Black Friday, soldes… à qualifier)", severity="warn", total=len(daily))
orph = set(dc[dc.customer_key > 0].customer_id) - set(pd.read_csv(SILVER / "order_lines.csv", usecols=["customer_id"]).customer_id)
add("gold", "dim_customer", "orphan(clients sans commande)", "orphan", len(orph), "Clients CRM sans aucune commande sur la période (dormants, à suivre en gouvernance)", severity="warn", total=dc.customer_id.nunique())

n_pass = sum(t["status"] == "pass" for t in tests)
rep = dict(generated_at=str(AS_OF.date()), total=len(tests), passed=n_pass, warnings=sum(t["status"] == "warn" for t in tests),
           failed=sum(t["status"] == "fail" for t in tests), tests=tests, duration_s=round(time.time() - t0, 2))
json.dump(rep, open(WEB / "dq_report.json", "w"), ensure_ascii=False, indent=1)
print(f"  {len(tests)} tests · {n_pass} OK · {rep['warnings']} alertes · {rep['failed']} échecs")
for t in tests:
    if t["status"] != "pass": print("   ", t["status"].upper(), t["table"], t["test"], t["failing_rows"], "|", t["detail"])
