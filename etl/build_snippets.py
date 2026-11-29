"""Embarque le code source (SQL, DAX, M, Python) dans assets/js/snippets.js.

Le site affiche ainsi exactement les fichiers du dépôt (une seule source de vérité) et fonctionne aussi en ouvrant
index.html directement (pas de fetch). À relancer après toute modification des fichiers sources.
"""
import json
from common import ROOT

R = lambda p: (ROOT / p).read_text(encoding="utf-8")
data = {
    "sql_ddl": R("sql/01_ddl_gold.sql"), "sql_scd2": R("sql/02_scd2_load.sql"), "sql_analytics": R("sql/03_analytics.sql"),
    "dax": R("powerbi/measures.dax"), "pq": R("powerbi/queries.pq"),
    "py_silver": R("etl/02_bronze_to_silver.py"), "py_gold": R("etl/03_silver_to_gold.py"), "py_dq": R("etl/04_data_quality.py"),
}
(ROOT / "assets/js/snippets.js").write_text("window.SNIPPETS = " + json.dumps(data, ensure_ascii=False) + ";\n", encoding="utf-8")
print("snippets.js :", {k: len(v) for k, v in data.items()})
