"""Orchestrateur : exécute les 5 étapes dans l'ordre (équivalent d'un DAG Airflow / pipeline Fabric).

    python etl/run_pipeline.py

Prérequis : python ≥ 3.10, pandas, numpy.   Durée : ~40 s.
"""
import subprocess, sys, time
from pathlib import Path

STEPS = ["01_generate_source.py", "02_bronze_to_silver.py", "03_silver_to_gold.py", "04_data_quality.py", "05_export_web.py"]
here = Path(__file__).parent
t0 = time.time()
for s in STEPS:
    print(f"▶ {s}")
    r = subprocess.run([sys.executable, str(here / s)], cwd=here)
    if r.returncode:
        sys.exit(f"✖ échec à l'étape {s}")
print(f"✔ pipeline terminé en {time.time() - t0:.0f} s")
