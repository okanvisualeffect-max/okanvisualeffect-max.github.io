"""Test automatique des scripts SQL : charge la couche gold dans SQLite (contraintes FK actives),
exécute le DDL, le chargement SCD2 et les 8 requêtes analytiques, puis recoupe avec pandas.

    python etl/test_sql.py
"""
import re, sqlite3, sys
import pandas as pd
from common import GOLD, ROOT

SQL = ROOT / "sql"
strip_comments = lambda s: "\n".join(l for l in s.splitlines() if not l.strip().startswith("--"))
con = sqlite3.connect(":memory:"); con.execute("PRAGMA foreign_keys = ON")
con.executescript(strip_comments((SQL / "01_ddl_gold.sql").read_text()))
for t in ["dim_date", "dim_channel", "dim_product", "dim_geography", "dim_customer", "fact_sales", "fact_order_fulfillment"]:
    pd.read_csv(GOLD / f"{t}.csv", keep_default_na=False, na_values=[""]).to_sql(t, con, if_exists="append", index=False)
con.commit()
print("✔ DDL + chargement gold avec contraintes de clés étrangères actives")

# ── requêtes analytiques
text = (SQL / "03_analytics.sql").read_text()
queries = re.split(r"^-- #### ", text, flags=re.M)[1:]
for q in queries:
    title, body = q.split("\n", 1)
    df = pd.read_sql_query(strip_comments(body).strip().rstrip(";"), con)
    assert len(df) > 0, f"requête vide : {title}"
    print(f"✔ {title}  ({len(df)} lignes)")
    if title.startswith("1."):
        py = pd.read_csv(GOLD / "fact_sales.csv").assign(ym=lambda x: x.date_key // 100).groupby("ym").net_revenue.sum().round(0)
        assert abs(df.revenue.sum() - py.sum()) < len(df), "CA mensuel SQL ≠ pandas"
        last = df.dropna().iloc[-1]; print(f"    ↳ {last.year_month}: CA {last.revenue:,.0f} € · A/A {last.yoy_pct:+.1f} %")
    if title.startswith("3."):
        a = df[df.abc_class == "A"]; print(f"    ↳ {len(a)} produits « A » = 80 % du CA")
    if title.startswith("7."):
        print(f"    ↳ ex. {df.iloc[0].region_at_order} → {df.iloc[0].region_today} : {df.iloc[0].revenue:,.0f} € attribués à l'ancienne région")

# ── SCD2 : un client déménage, un nouveau arrive
con.execute("CREATE TABLE stg_customer_address (customer_id TEXT, city TEXT, region TEXT)")
cur = con.execute("SELECT customer_id, city, region FROM dim_customer WHERE is_current = 1 AND customer_key > 0 ORDER BY customer_key LIMIT 3").fetchall()
moved = cur[0][0]
con.executemany("INSERT INTO stg_customer_address VALUES (?,?,?)", [(cur[1][0], cur[1][1], cur[1][2]),      # inchangé
                                                                       (cur[2][0], cur[2][1], cur[2][2]),      # inchangé
                                                                       (moved, "Lyon", "Auvergne-Rhône-Alpes" if cur[0][2] != "Auvergne-Rhône-Alpes" else "Bretagne"),
                                                                       ("C99999", "Lille", "Hauts-de-France")])
n_before = con.execute("SELECT COUNT(*) FROM dim_customer").fetchone()[0]
params = dict(load_date="2026-11-15", day_before="2026-11-14")
for stmt in strip_comments((SQL / "02_scd2_load.sql").read_text()).split(";"):
    if stmt.strip(): con.execute(stmt, params)
n_after = con.execute("SELECT COUNT(*) FROM dim_customer").fetchone()[0]
assert n_after - n_before == 2, (n_before, n_after)
rows = con.execute("SELECT version_no, city, valid_from, valid_to, is_current FROM dim_customer WHERE customer_id=? ORDER BY version_no", (moved,)).fetchall()
assert rows[-2][3] == "2026-11-14" and rows[-2][4] == 0 and rows[-1][3] == "9999-12-31" and rows[-1][4] == 1, rows
assert con.execute("SELECT COUNT(*) FROM dim_customer WHERE customer_id='C99999' AND is_current=1").fetchone()[0] == 1
assert con.execute("SELECT COUNT(*) FROM (SELECT customer_id FROM dim_customer WHERE customer_key>0 GROUP BY customer_id HAVING SUM(is_current)<>1)").fetchone()[0] == 0
print(f"✔ SCD2 : +2 lignes (1 nouvelle version + 1 nouveau client) · versions du client déménagé : {[(r[0], r[1], r[3]) for r in rows]}")
print("Tous les tests SQL passent.")
