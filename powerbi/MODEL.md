# Modèle sémantique — Retail Analytics 360 (Maison Orion)

> Projet de démonstration. Données 100 % synthétiques, générées par `etl/`.

## Tables

| Table | Type | Grain | Lignes |
|---|---|---|---|
| `fact_sales` | Fait transactionnel | 1 ligne de commande | ~49 900 |
| `fact_order_fulfillment` | Fait à snapshot cumulatif | 1 commande | ~29 200 |
| `dim_date` | Dimension (marquée « table de dates ») | 1 jour | 2 191 |
| `dim_customer` | Dimension **SCD type 2** | 1 version de client | ~9 960 |
| `dim_product` | Dimension | 1 produit | 61 |
| `dim_geography` | Dimension (ville → département → région) | 1 ville | 39 |
| `dim_channel` | Dimension | 1 canal | 3 |
| `security_map` | Table de sécurité (RLS dynamique) | 1 utilisateur | — |
| `_Mesures` | Table de mesures | — | — |

## Relations (toutes 1 → *, filtre unidirectionnel)

| De (1) | Vers (*) | État |
|---|---|---|
| `dim_date[date_key]` | `fact_sales[date_key]` | **Active** (date de commande) |
| `dim_date[date_key]` | `fact_sales[ship_date_key]` | Inactive → `USERELATIONSHIP` |
| `dim_date[date_key]` | `fact_sales[delivered_date_key]` | Inactive → `USERELATIONSHIP` |
| `dim_customer[customer_key]` | `fact_sales[customer_key]` | Active |
| `dim_product[product_key]` | `fact_sales[product_key]` | Active |
| `dim_geography[geography_key]` | `fact_sales[geography_key]` | Active |
| `dim_channel[channel_key]` | `fact_sales[channel_key]` | Active |
| mêmes dimensions | `fact_order_fulfillment` | Actives (date = date de commande) |

## Décisions de modélisation

- **Étoile pure**, pas de flocon : la hiérarchie géographique est aplatie dans `dim_geography`.
- **Aucun filtre bidirectionnel** : le comptage « clients ayant acheté » passe par `CALCULATE(..., fact_sales)`.
- **SCD2 côté entrepôt, pas côté Power BI** : la clé de substitution de la version est résolue à l'alimentation
  du fait ; Power BI n'a qu'une simple relation 1 → *. L'analyse « point-in-time » est donc correcte par construction.
- **Membre inconnu `-1`** dans chaque dimension : les faits orphelins ne disparaissent jamais des totaux.
- **Cardinalité** : colonnes inutiles retirées (`email_hash`), clés masquées, types numériques stricts (`Currency`, `Int64`).
- **Mesures explicites uniquement** ; colonnes numériques « Ne pas résumer » ; dossiers d'affichage par thème.
- **Actualisation incrémentielle** sur `fact_sales` : 3 ans d'archive + 1 mois d'actualisation (`RangeStart` / `RangeEnd`).
- **Grain d'agrégation** : table d'agrégats mois × région × catégorie (mode Import) devant le détail (DirectQuery)
  dans le scénario « modèle composite » décrit dans la page projet.

## Sécurité (RLS)

| Rôle | Filtre |
|---|---|
| Direction | aucun |
| Responsable régional | `dim_geography[region] = LOOKUPVALUE(security_map[region], security_map[email], USERPRINCIPALNAME())` |

## Pages du rapport

1. **Vue d'ensemble** — KPI, tendance + prévision, canaux, carte des régions
2. **Performance commerciale** — pont N-1 → N (waterfall), matrice région × catégorie
3. **Produits** — Pareto/ABC, rentabilité vs volume
4. **Clients** — segmentation RFM, rétention par cohorte
5. **Opérations & qualité** — livraison à l'heure, retours, santé du pipeline
