-- ============================================================================
--  01 · DDL de la couche GOLD — modèle dimensionnel (étoile) « Maison Orion »
--  SQL ANSI (testé sous SQLite ; PostgreSQL / SQL Server / Snowflake : adapter les types)
--  Conventions : snake_case · préfixes dim_ / fact_ · *_key = clé de substitution
--                *_id = clé naturelle · -1 = membre « inconnu »
-- ============================================================================

-- ─── Dimensions ─────────────────────────────────────────────────────────────
CREATE TABLE dim_date (
    date_key         INTEGER      PRIMARY KEY,          -- AAAAMMJJ (clé intelligente)
    date             DATE         NOT NULL UNIQUE,
    year             SMALLINT     NOT NULL,
    quarter          SMALLINT     NOT NULL,
    month_no         SMALLINT     NOT NULL,
    month_name       VARCHAR(12)  NOT NULL,
    year_month       CHAR(7)      NOT NULL,             -- tri chronologique
    iso_week         SMALLINT     NOT NULL,
    day_name         VARCHAR(10)  NOT NULL,
    is_weekend       SMALLINT     NOT NULL,
    is_holiday_fr    SMALLINT     NOT NULL,
    is_sales_period  SMALLINT     NOT NULL,
    is_black_friday  SMALLINT     NOT NULL
);

CREATE TABLE dim_channel (
    channel_key       INTEGER     PRIMARY KEY,
    channel_name      VARCHAR(20) NOT NULL UNIQUE,
    is_digital        SMALLINT    NOT NULL,
    fulfillment_mode  VARCHAR(20) NOT NULL
);

CREATE TABLE dim_product (
    product_key   INTEGER       PRIMARY KEY,
    product_id    VARCHAR(10)   NOT NULL,                -- SKU (clé naturelle)
    product_name  VARCHAR(80)   NOT NULL,
    brand         VARCHAR(40)   NOT NULL,
    category      VARCHAR(40)   NOT NULL,
    price_band    VARCHAR(20)   NOT NULL,
    list_price    DECIMAL(10,2) NOT NULL,
    std_cost      DECIMAL(10,2) NOT NULL
);

CREATE TABLE dim_geography (
    geography_key    INTEGER      PRIMARY KEY,
    city             VARCHAR(60)  NOT NULL,
    department_code  VARCHAR(3)   NOT NULL,
    region           VARCHAR(40)  NOT NULL,
    country          VARCHAR(20)  NOT NULL
);

-- SCD type 2 : une ligne par VERSION de client
CREATE TABLE dim_customer (
    customer_key      INTEGER     PRIMARY KEY,           -- clé de substitution de la version
    customer_id       VARCHAR(10) NOT NULL,              -- clé naturelle CRM
    segment           VARCHAR(20) NOT NULL,
    acquisition_date  DATE,
    cohort            VARCHAR(10) NOT NULL,
    email_hash        CHAR(24)    NOT NULL,              -- RGPD : e-mail pseudonymisé
    city              VARCHAR(60) NOT NULL,
    region            VARCHAR(40) NOT NULL,
    valid_from        DATE        NOT NULL,
    valid_to          DATE        NOT NULL,              -- 9999-12-31 = version courante
    is_current        SMALLINT    NOT NULL,
    version_no        SMALLINT    NOT NULL,
    UNIQUE (customer_id, version_no)
);
CREATE INDEX ix_dim_customer_nk ON dim_customer (customer_id, valid_from);

-- ─── Faits ──────────────────────────────────────────────────────────────────
-- Grain : 1 ligne de commande. Mesures additives.
CREATE TABLE fact_sales (
    sales_key           BIGINT       PRIMARY KEY,
    order_id            VARCHAR(12)  NOT NULL,           -- dimension dégénérée
    line_no             SMALLINT     NOT NULL,
    date_key            INTEGER      NOT NULL REFERENCES dim_date (date_key),
    ship_date_key       INTEGER      NOT NULL REFERENCES dim_date (date_key),       -- role-playing
    delivered_date_key  INTEGER      NOT NULL REFERENCES dim_date (date_key),       -- role-playing
    customer_key        INTEGER      NOT NULL REFERENCES dim_customer (customer_key),
    product_key         INTEGER      NOT NULL REFERENCES dim_product (product_key),
    geography_key       INTEGER      NOT NULL REFERENCES dim_geography (geography_key),
    channel_key         INTEGER      NOT NULL REFERENCES dim_channel (channel_key),
    quantity            INTEGER      NOT NULL,
    gross_amount        DECIMAL(12,2) NOT NULL,
    discount_amount     DECIMAL(12,2) NOT NULL,
    net_revenue         DECIMAL(12,2) NOT NULL,
    cost_amount         DECIMAL(12,2) NOT NULL,
    gross_margin        DECIMAL(12,2) NOT NULL,
    is_returned         SMALLINT     NOT NULL,
    returned_revenue    DECIMAL(12,2) NOT NULL,
    UNIQUE (order_id, line_no)
);
CREATE INDEX ix_fact_sales_date     ON fact_sales (date_key);
CREATE INDEX ix_fact_sales_customer ON fact_sales (customer_key);
CREATE INDEX ix_fact_sales_product  ON fact_sales (product_key);

-- Snapshot cumulatif : 1 ligne par commande, mise à jour à chaque jalon.
CREATE TABLE fact_order_fulfillment (
    order_id            VARCHAR(12)   PRIMARY KEY,
    order_date_key      INTEGER       NOT NULL REFERENCES dim_date (date_key),
    ship_date_key       INTEGER       NOT NULL REFERENCES dim_date (date_key),
    delivered_date_key  INTEGER       NOT NULL REFERENCES dim_date (date_key),
    customer_key        INTEGER       NOT NULL REFERENCES dim_customer (customer_key),
    channel_key         INTEGER       NOT NULL REFERENCES dim_channel (channel_key),
    geography_key       INTEGER       NOT NULL REFERENCES dim_geography (geography_key),
    line_count          SMALLINT      NOT NULL,
    order_net_revenue   DECIMAL(12,2) NOT NULL,
    promised_days       SMALLINT      NOT NULL,
    lead_days           SMALLINT      NOT NULL,
    is_late             SMALLINT      NOT NULL
);
