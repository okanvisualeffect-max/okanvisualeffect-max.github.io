# Portfolio data — CV & projet Retail Analytics 360

Site statique (HTML / CSS / JS, aucune dépendance à installer) qui contient :

| Page | Contenu |
|---|---|
| `index.html` | CV orienté data (imprimable en PDF : Ctrl/Cmd + P) |
| `projet-powerbi.html` | Rapport Power BI de démonstration (5 pages, filtres croisés, RLS simulée, prévision) + modèle, DAX, Power Query, sécurité, dataset |
| `data-warehouse.html` | Architecture médaillon, schéma en étoile interactif, simulateur SCD 1/2/3, pipeline, 39 tests de qualité, code |

Toutes les données sont **synthétiques** (enseigne fictive « Maison Orlen »).

## Structure

```
etl/        pipeline Python (pandas) : génération → bronze → silver → gold → tests → export web
sql/        DDL gold, chargement SCD2, 8 requêtes analytiques (testées sur SQLite)
powerbi/    measures.dax, queries.pq (Power Query M), MODEL.md
data/       sorties du pipeline : CSV du modèle en étoile (data/csv) + JSON lus par le site
assets/     CSS, JS (mini-bibliothèque de graphiques SVG sans dépendance)
```

## Relancer le pipeline

```bash
pip install pandas numpy
python etl/run_pipeline.py        # ~40 s, régénère data/
python etl/test_sql.py            # valide le SQL
python etl/build_snippets.py      # re-synchronise le code affiché sur le site
python -m http.server 8000        # puis http://localhost:8000
```

## À personnaliser avant publication

Les éléments à remplacer sont surlignés en jaune sur le site (classe `.ph`) :
`grep -n 'class="[^"]*ph' *.html`. Ajustez aussi honnêtement les niveaux de compétences et la liste d'outils.

## Publier sur GitHub Pages

1. Pousser ce dossier sur la branche `main` d'un dépôt (ex. `okanvisualeffect-max.github.io` pour une URL racine).
2. Settings → Pages → Source : **GitHub Actions** (le workflow `.github/workflows/pages.yml` déploie le site).
3. Le site est en ligne à `https://okanvisualeffect-max.github.io/` (ou `/<nom-du-dépôt>/`).

## Construire le vrai .pbix

Le rapport du site est une réplique web. Pour avoir le fichier Power BI Desktop réel : importer les CSV de `data/csv`, créer les relations décrites dans `powerbi/MODEL.md`, coller les mesures de `powerbi/measures.dax` et les requêtes de `powerbi/queries.pq`.
