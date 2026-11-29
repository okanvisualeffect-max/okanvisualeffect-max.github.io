"""02 — BRONZE → SILVER : nettoyage, typage, conformité, pseudonymisation.

Principe : on ne corrige que ce qui est *déterministe et documenté*.
Tout ce qui ne peut pas l'être part en QUARANTAINE avec un motif de rejet
(jamais de suppression silencieuse) et le montant concerné est mesuré.
"""
import hashlib, json, time
import pandas as pd
from common import *

t0 = time.time()
log = {"rules": [], "layers": {}}

def rule(name, detail, n_rows, amount=None, action="corrigé"):
    log["rules"].append(dict(rule=name, detail=detail, rows=int(n_rows), amount=None if amount is None else round(float(amount), 2), action=action))
    print(f"  [{action:>10}] {name:<34} {n_rows:>6} lignes")

o = pd.read_csv(BRONZE / "erp_order_lines.csv", dtype=str)
log["layers"]["bronze_order_lines"] = len(o)

# 1) Doublons exacts (rejeu de fichier)
n0 = len(o); dup_mask = o.duplicated(keep="first")
dup_amount = (pd.to_numeric(o.loc[dup_mask, "quantity"]) * pd.to_numeric(o.loc[dup_mask, "unit_price"].str.replace(",", "."))).sum()
o = o[~dup_mask].copy()
rule("DEDUP_EXACT", "Lignes strictement identiques (rejeu de fichier)", n0 - len(o), dup_amount, "dédoublonné")

# 2) Dates : ISO ou JJ/MM/AAAA
fr = o.order_date.str.contains("/", na=False)
for c in ("order_date", "ship_date", "delivered_date"):
    iso = pd.to_datetime(o[c].where(~o[c].str.contains("/", na=False)), format="%Y-%m-%d", errors="coerce")
    frd = pd.to_datetime(o[c].where(o[c].str.contains("/", na=False)), format="%d/%m/%Y", errors="coerce")
    o[c] = iso.fillna(frd)
rule("DATE_FORMAT", "Dates au format JJ/MM/AAAA converties en ISO", fr.sum())

# 3) Prix décimal avec virgule
comma = o.unit_price.str.contains(",", na=False)
o["unit_price"] = pd.to_numeric(o.unit_price.str.replace(",", ".", regex=False))
rule("DECIMAL_COMMA", "Prix saisis avec virgule décimale", comma.sum())

# 4) Remise saisie en % au lieu d'une fraction
o["discount_pct"] = pd.to_numeric(o.discount_pct); pct = o.discount_pct > 1
o.loc[pct, "discount_pct"] = o.loc[pct, "discount_pct"] / 100
rule("DISCOUNT_SCALE", "Remise saisie en pourcentage (15 → 0,15)", pct.sum())

# 5) Canal : normalisation de la casse / espaces
before = o.channel.copy()
o["channel"] = o.channel.str.strip().str.capitalize()
rule("CHANNEL_NORMALIZE", "Casse et espaces du canal de vente", (before != o.channel).sum())
assert set(o.channel) <= set(CHANNELS), set(o.channel)

# 6) Types numériques
for c in ("quantity", "unit_cost", "promised_days"):
    o[c] = pd.to_numeric(o[c])

# 7) Client inconnu -> membre "inconnu" (late-arriving dimension), on conserve le CA
unk = o.customer_id.isna()
o.loc[unk, "customer_id"] = "C_UNKNOWN"
rule("UNKNOWN_CUSTOMER", "customer_id NULL → membre 'Inconnu' (-1 en gold)", unk.sum(),
     (o.loc[unk, "quantity"] * o.loc[unk, "unit_price"]).sum(), "rattaché")

# 8) Quarantaine : quantités <= 0 et produits orphelins
p = pd.read_csv(BRONZE / "pim_products.csv")
bad_qty = o.quantity <= 0
bad_prod = ~o.product_ref.isin(p.product_ref)
q = pd.concat([o[bad_qty].assign(reject_reason="QTY_NON_POSITIVE"), o[bad_prod & ~bad_qty].assign(reject_reason="ORPHAN_PRODUCT")])
rule("QTY_NON_POSITIVE", "Quantité ≤ 0 (erreur de saisie, signe)", bad_qty.sum(), (o.loc[bad_qty, "quantity"].abs() * o.loc[bad_qty, "unit_price"]).sum(), "quarantaine")
rule("ORPHAN_PRODUCT", "product_ref absent du référentiel PIM", (bad_prod & ~bad_qty).sum(),
     (o.loc[bad_prod & ~bad_qty, "quantity"] * o.loc[bad_prod & ~bad_qty, "unit_price"]).sum(), "quarantaine")
o = o[~(bad_qty | bad_prod)].copy()

o["is_returned"] = (o.return_flag == "Y").astype(int)
o = o.drop(columns=["return_flag"])
assert not o.duplicated(["order_id", "line_no"]).any(), "clé (order_id, line_no) non unique en silver"
log["layers"]["silver_order_lines"] = len(o)
o.to_csv(SILVER / "order_lines.csv", index=False)
q.to_csv(SILVER / "quarantine_order_lines.csv", index=False)

# ───────────── CRM : segment, RGPD (pseudonymisation), région manquante ────────
c = pd.read_csv(BRONZE / "crm_customers.csv", dtype=str)
seg_map = {s.lower(): s for s in SEGMENTS}
fixed = c.segment.str.lower().map(seg_map)
rule("SEGMENT_NORMALIZE", "Libellés de segment (casse)", (fixed != c.segment).sum())
c["segment"] = fixed
c["email_hash"] = c.email.map(lambda e: hashlib.sha256(("orion-salt|" + e).encode()).hexdigest()[:24])
c["email_domain"] = c.email.str.split("@").str[1]
rule("RGPD_PSEUDONYMIZE", "E-mail remplacé par un hash salé (donnée directement identifiante retirée)", len(c), None, "pseudonymisé")
c = c.drop(columns=["email"])
c.to_csv(SILVER / "customers.csv", index=False)
log["layers"]["silver_customers"] = len(c)

a = pd.read_csv(BRONZE / "crm_address_history.csv", dtype=str)
miss = a.region.isna()
dept = a.postal_code.str[:2].where(~a.postal_code.str.startswith("20"), "20")
a_map = dict(DEPT_TO_REGION); a_map["20"] = "Corse"
a.loc[miss, "region"] = dept[miss].map(a_map)
assert a.region.notna().all()
rule("REGION_FROM_POSTCODE", "Région manquante déduite du code postal", miss.sum())
a.to_csv(SILVER / "address_history.csv", index=False)
p.to_csv(SILVER / "products.csv", index=False)
log["layers"].update(silver_address_history=len(a), silver_products=len(p), quarantine=len(q))
log["duration_s"] = round(time.time() - t0, 2)
json.dump(log, open(WORK / "silver_log.json", "w"), ensure_ascii=False, indent=1)
print(f"  silver écrit : {len(o):,} lignes valides · {len(q)} en quarantaine")
