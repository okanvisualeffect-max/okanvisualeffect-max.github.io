// ═══════════════════════════════════════════════════════════════════════════
//  Power Query (M) — chargement du modèle « Retail Analytics 360 »
//  Paramètres : DataPath (texte) · RangeStart / RangeEnd (date/heure, actualisation incrémentielle)
//  NB : non exécuté dans Power BI Desktop depuis cet environnement.
// ═══════════════════════════════════════════════════════════════════════════

// ## fnCsv — fonction générique de lecture (réutilisée par toutes les requêtes)
(fileName as text) as table =>
let
    Source   = Csv.Document (
                   File.Contents ( DataPath & fileName & ".csv" ),
                   [ Delimiter = ",", Encoding = 65001, QuoteStyle = QuoteStyle.Csv ]
               ),
    Promoted = Table.PromoteHeaders ( Source, [ PromoteAllScalars = true ] )
in
    Promoted

// ## fact_sales — faits + actualisation incrémentielle
let
    Source = fnCsv ( "fact_sales" ),
    Typed  = Table.TransformColumnTypes ( Source, {
                 { "sales_key", Int64.Type }, { "order_id", type text }, { "line_no", Int64.Type },
                 { "date_key", Int64.Type }, { "ship_date_key", Int64.Type }, { "delivered_date_key", Int64.Type },
                 { "customer_key", Int64.Type }, { "product_key", Int64.Type },
                 { "geography_key", Int64.Type }, { "channel_key", Int64.Type }, { "quantity", Int64.Type },
                 { "gross_amount", Currency.Type }, { "discount_amount", Currency.Type }, { "net_revenue", Currency.Type },
                 { "cost_amount", Currency.Type }, { "gross_margin", Currency.Type },
                 { "is_returned", Int64.Type }, { "returned_revenue", Currency.Type }
             }, "en-US" ),
    // colonne datetime requise par RangeStart / RangeEnd (le filtre est repoussé à la source — query folding)
    WithDate = Table.AddColumn ( Typed, "order_datetime", each DateTime.From ( Date.FromText ( Text.From ( [date_key] ) ) ), type datetime ),
    Filtered = Table.SelectRows ( WithDate, each [order_datetime] >= RangeStart and [order_datetime] < RangeEnd )
in
    Filtered

// ## dim_customer — SCD2 (dates de validité typées)
let
    Source = fnCsv ( "dim_customer" ),
    Typed  = Table.TransformColumnTypes ( Source, {
                 { "customer_key", Int64.Type }, { "customer_id", type text }, { "segment", type text },
                 { "acquisition_date", type date }, { "cohort", type text }, { "email_hash", type text },
                 { "city", type text }, { "region", type text },
                 { "valid_from", type date }, { "valid_to", type date },
                 { "is_current", Int64.Type }, { "version_no", Int64.Type }
             }, "en-US" ),
    // Bonne pratique : ne pas charger de colonnes inutiles pour l'analyse (cardinalité VertiPaq)
    Slim   = Table.RemoveColumns ( Typed, { "email_hash" } )
in
    Slim

// ## dim_date — calendrier (à marquer comme table de dates)
let
    Source = fnCsv ( "dim_date" ),
    Typed  = Table.TransformColumnTypes ( Source, {
                 { "date_key", Int64.Type }, { "date", type date }, { "year", Int64.Type }, { "quarter", Int64.Type },
                 { "month_no", Int64.Type }, { "month_name", type text }, { "year_month", type text },
                 { "iso_week", Int64.Type }, { "day_name", type text },
                 { "is_weekend", Int64.Type }, { "is_holiday_fr", Int64.Type },
                 { "is_sales_period", Int64.Type }, { "is_black_friday", Int64.Type }
             }, "en-US" )
in
    Typed

// ## dim_product — + colonne de tri
let
    Source = fnCsv ( "dim_product" ),
    Typed  = Table.TransformColumnTypes ( Source, {
                 { "product_key", Int64.Type }, { "product_id", type text }, { "product_name", type text },
                 { "brand", type text }, { "category", type text }, { "price_band", type text },
                 { "list_price", Currency.Type }, { "std_cost", Currency.Type }
             }, "en-US" ),
    BandSort = Table.AddColumn ( Typed, "price_band_sort", each
                   if [price_band] = "< 50 €" then 1 else if [price_band] = "50–150 €" then 2
                   else if [price_band] = "150–300 €" then 3 else if [price_band] = "> 300 €" then 4 else 9, Int64.Type )
in
    BandSort
