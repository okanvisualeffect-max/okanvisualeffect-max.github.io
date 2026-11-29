-- ============================================================================
--  03 · Requêtes analytiques sur le modèle en étoile (fenêtrage, CTE, cohortes)
--  Chaque requête est séparée par une ligne  -- #### nom  (lue par le test automatique)
--  Testées sous SQLite ≥ 3.25 ; syntaxe ANSI portable.
-- ============================================================================

-- #### 1. CA mensuel et croissance A/A (LAG sur 12 mois)
WITH m AS (
    SELECT d.year_month, d.year, d.month_no, SUM(f.net_revenue) AS revenue
      FROM fact_sales f JOIN dim_date d ON d.date_key = f.date_key
     GROUP BY d.year_month, d.year, d.month_no
)
SELECT year_month,
       ROUND(revenue, 0)                                                     AS revenue,
       ROUND(LAG(revenue, 12) OVER (ORDER BY year_month), 0)                 AS revenue_py,
       ROUND(100.0 * (revenue / LAG(revenue, 12) OVER (ORDER BY year_month) - 1), 1) AS yoy_pct
  FROM m
 ORDER BY year_month;

-- #### 2. Cumul annuel (YTD) et moyenne mobile 3 mois
WITH m AS (
    SELECT d.year, d.month_no, d.year_month, SUM(f.net_revenue) AS revenue
      FROM fact_sales f JOIN dim_date d ON d.date_key = f.date_key
     GROUP BY d.year, d.month_no, d.year_month
)
SELECT year_month,
       ROUND(revenue, 0) AS revenue,
       ROUND(SUM(revenue) OVER (PARTITION BY year ORDER BY month_no), 0)                          AS revenue_ytd,
       ROUND(AVG(revenue) OVER (ORDER BY year_month ROWS BETWEEN 2 PRECEDING AND CURRENT ROW), 0) AS moving_avg_3m
  FROM m
 ORDER BY year_month;

-- #### 3. Pareto ABC des produits (part cumulée du CA)
WITH p AS (
    SELECT dp.product_name, dp.category, SUM(f.net_revenue) AS revenue
      FROM fact_sales f JOIN dim_product dp ON dp.product_key = f.product_key
     GROUP BY dp.product_name, dp.category
), c AS (
    SELECT *, SUM(revenue) OVER (ORDER BY revenue DESC)  AS cum_revenue,
              SUM(revenue) OVER ()                       AS total_revenue
      FROM p
)
SELECT product_name, category, ROUND(revenue, 0) AS revenue,
       ROUND(100.0 * cum_revenue / total_revenue, 1) AS cum_share_pct,
       CASE WHEN cum_revenue <= 0.80 * total_revenue THEN 'A'
            WHEN cum_revenue <= 0.95 * total_revenue THEN 'B' ELSE 'C' END AS abc_class
  FROM c
 ORDER BY revenue DESC;

-- #### 4. Top 3 produits par catégorie (ROW_NUMBER)
WITH r AS (
    SELECT dp.category, dp.product_name, SUM(f.net_revenue) AS revenue,
           ROW_NUMBER() OVER (PARTITION BY dp.category ORDER BY SUM(f.net_revenue) DESC) AS rn
      FROM fact_sales f JOIN dim_product dp ON dp.product_key = f.product_key
     GROUP BY dp.category, dp.product_name
)
SELECT category, rn AS rank, product_name, ROUND(revenue, 0) AS revenue
  FROM r WHERE rn <= 3 ORDER BY category, rn;

-- #### 5. Rétention par cohorte d'acquisition (M0 → M6)
WITH orders AS (
    SELECT DISTINCT c.customer_id, c.cohort, d.year * 12 + d.month_no AS month_idx
      FROM fact_sales f
      JOIN dim_customer c ON c.customer_key = f.customer_key
      JOIN dim_date d     ON d.date_key     = f.date_key
     WHERE c.cohort NOT IN ('Historique', 'N/A')
), cohort_size AS (
    SELECT cohort, COUNT(DISTINCT customer_id) AS n FROM orders GROUP BY cohort
), act AS (
    SELECT o.cohort,
           o.month_idx - (CAST(SUBSTR(o.cohort, 1, 4) AS INTEGER) * 12 + CAST(SUBSTR(o.cohort, 6, 2) AS INTEGER)) AS k,
           COUNT(DISTINCT o.customer_id) AS active
      FROM orders o GROUP BY o.cohort, k
)
SELECT a.cohort, s.n AS cohort_size,
       ROUND(100.0 * MAX(CASE WHEN k = 0 THEN active END) / s.n, 0) AS m0,
       ROUND(100.0 * MAX(CASE WHEN k = 1 THEN active END) / s.n, 0) AS m1,
       ROUND(100.0 * MAX(CASE WHEN k = 3 THEN active END) / s.n, 0) AS m3,
       ROUND(100.0 * MAX(CASE WHEN k = 6 THEN active END) / s.n, 0) AS m6
  FROM act a JOIN cohort_size s ON s.cohort = a.cohort
 GROUP BY a.cohort, s.n
 ORDER BY a.cohort;

-- #### 6. Scoring RFM par quintiles (NTILE)
WITH cust AS (
    SELECT c.customer_id,
           MAX(f.date_key)           AS last_date,
           COUNT(DISTINCT f.order_id) AS frequency,
           SUM(f.net_revenue)        AS monetary
      FROM fact_sales f JOIN dim_customer c ON c.customer_key = f.customer_key
     WHERE c.customer_key > 0
     GROUP BY c.customer_id
)
SELECT customer_id, last_date, frequency, ROUND(monetary, 0) AS monetary,
       NTILE(5) OVER (ORDER BY last_date)  AS r_score,
       NTILE(5) OVER (ORDER BY frequency)  AS f_score,
       NTILE(5) OVER (ORDER BY monetary)   AS m_score
  FROM cust
 ORDER BY monetary DESC
 LIMIT 20;

-- #### 7. SCD2 « point-in-time » : CA par région du client AU MOMENT de la commande vs région ACTUELLE
SELECT c_then.region AS region_at_order,
       c_now.region  AS region_today,
       COUNT(*)      AS lines,
       ROUND(SUM(f.net_revenue), 0) AS revenue
  FROM fact_sales f
  JOIN dim_customer c_then ON c_then.customer_key = f.customer_key
  JOIN dim_customer c_now  ON c_now.customer_id   = c_then.customer_id AND c_now.is_current = 1
 WHERE c_then.region <> c_now.region
 GROUP BY c_then.region, c_now.region
 ORDER BY revenue DESC
 LIMIT 10;

-- #### 8. Taux de livraison à l'heure par canal et trimestre (snapshot cumulatif)
SELECT d.year, d.quarter, ch.channel_name,
       COUNT(*)                                        AS orders,
       ROUND(100.0 * (1 - AVG(o.is_late)), 1)          AS on_time_pct,
       ROUND(AVG(o.lead_days), 2)                      AS avg_lead_days
  FROM fact_order_fulfillment o
  JOIN dim_date d     ON d.date_key     = o.order_date_key
  JOIN dim_channel ch ON ch.channel_key = o.channel_key
 WHERE ch.channel_name <> 'Magasin'
 GROUP BY d.year, d.quarter, ch.channel_name
 ORDER BY d.year, d.quarter, ch.channel_name;
