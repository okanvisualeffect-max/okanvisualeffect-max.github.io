-- ============================================================================
--  02 · Chargement incrémental de dim_customer en SCD type 2
--  Paramètres (liés par l'orchestrateur) :
--      :load_date  = date d'effet du changement (ex. '2026-10-15')
--      :day_before = :load_date − 1 jour
--  Pré-requis : stg_customer_address (customer_id, city, region) = dernier état CRM.
--  Deux instructions simples et portables (équivalent d'un MERGE, plus lisible
--  et compatible avec tous les moteurs).
-- ============================================================================

-- 1) FERMER la version courante des clients dont un attribut historisé a changé
UPDATE dim_customer
   SET valid_to   = :day_before,
       is_current = 0
 WHERE is_current = 1
   AND customer_id IN (
        SELECT s.customer_id
          FROM stg_customer_address s
          JOIN dim_customer d
            ON d.customer_id = s.customer_id AND d.is_current = 1
         WHERE s.city <> d.city OR s.region <> d.region        -- attributs de type 2
   );

-- 2) INSÉRER la nouvelle version (nouveaux clients + clients modifiés)
INSERT INTO dim_customer
       (customer_key, customer_id, segment, acquisition_date, cohort, email_hash,
        city, region, valid_from, valid_to, is_current, version_no)
SELECT (SELECT COALESCE(MAX(customer_key), 0) FROM dim_customer)
         + ROW_NUMBER() OVER (ORDER BY s.customer_id),         -- clé de substitution
       s.customer_id,
       COALESCE(prev.segment, 'Occasionnel'),
       prev.acquisition_date,
       COALESCE(prev.cohort, 'Historique'),
       COALESCE(prev.email_hash, 'N/A'),
       s.city, s.region,
       :load_date, '9999-12-31', 1,
       COALESCE(prev.version_no, 0) + 1
  FROM stg_customer_address s
  LEFT JOIN dim_customer prev
         ON prev.customer_id = s.customer_id
        AND prev.valid_to    = :day_before                      -- la version qu'on vient de fermer
 WHERE NOT EXISTS (SELECT 1 FROM dim_customer c
                    WHERE c.customer_id = s.customer_id AND c.is_current = 1);
