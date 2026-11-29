"""Constantes et utilitaires partagés par le pipeline ETL (projet démo "Maison Orion").

Toutes les données sont SYNTHÉTIQUES : générées par `01_generate_source.py`
avec une graine fixe (reproductible).
"""
from pathlib import Path
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT / "_work"            # couches bronze / silver (non versionnées)
BRONZE = WORK / "bronze"
SILVER = WORK / "silver"
GOLD = ROOT / "data" / "csv"     # couche gold : tables du modèle en étoile (téléchargeables)
WEB = ROOT / "data"              # agrégats JSON consommés par le site

for p in (BRONZE, SILVER, GOLD, WEB):
    p.mkdir(parents=True, exist_ok=True)

SEED = 42
START = pd.Timestamp("2024-01-01")
AS_OF = pd.Timestamp("2026-10-31")          # date de fraîcheur du jeu de données
MONTHS = pd.period_range("2024-01", "2026-10", freq="M")

# région -> (poids population, [(ville, code département)])
REGIONS = {
    "Île-de-France": (0.19, [("Paris", "75"), ("Versailles", "78"), ("Créteil", "94")]),
    "Auvergne-Rhône-Alpes": (0.12, [("Lyon", "69"), ("Grenoble", "38"), ("Clermont-Ferrand", "63")]),
    "Nouvelle-Aquitaine": (0.09, [("Bordeaux", "33"), ("Limoges", "87"), ("Poitiers", "86")]),
    "Occitanie": (0.09, [("Toulouse", "31"), ("Montpellier", "34"), ("Perpignan", "66")]),
    "Hauts-de-France": (0.09, [("Lille", "59"), ("Amiens", "80"), ("Dunkerque", "59")]),
    "Grand Est": (0.085, [("Strasbourg", "67"), ("Metz", "57"), ("Reims", "51")]),
    "Provence-Alpes-Côte d'Azur": (0.08, [("Marseille", "13"), ("Nice", "06"), ("Toulon", "83")]),
    "Pays de la Loire": (0.06, [("Nantes", "44"), ("Angers", "49"), ("Le Mans", "72")]),
    "Normandie": (0.05, [("Rouen", "76"), ("Caen", "14"), ("Le Havre", "76")]),
    "Bretagne": (0.05, [("Rennes", "35"), ("Brest", "29"), ("Vannes", "56")]),
    "Bourgogne-Franche-Comté": (0.04, [("Dijon", "21"), ("Besançon", "25"), ("Belfort", "90")]),
    "Centre-Val de Loire": (0.04, [("Tours", "37"), ("Orléans", "45"), ("Bourges", "18")]),
    "Corse": (0.005, [("Ajaccio", "2A"), ("Bastia", "2B")]),
}
REGION_NAMES = list(REGIONS)

# département -> région (utilisé par la règle silver "région manquante")
DEPT_TO_REGION = {}
for reg, (_, cities) in REGIONS.items():
    for _, dep in cities:
        DEPT_TO_REGION[dep] = reg

CATEGORIES = ["Électronique", "Maison & Déco", "Mode", "Sport & Outdoor", "Beauté & Santé", "Jeux & Loisirs"]
CHANNELS = ["Web", "Magasin", "Marketplace"]
SEGMENTS = ["Fidèle", "Occasionnel", "B2B"]

# catégorie -> [(produit, marque, prix catalogue, ratio coût)]
CATALOG = {
    "Électronique": [("Casque sans fil", "Nordik", 129, .74), ("Enceinte Bluetooth", "Nordik", 89, .76),
                     ("Montre connectée", "Altis", 199, .73), ("Tablette 10 pouces", "Altis", 329, .79),
                     ("Écran 27 pouces", "Vexa", 249, .78), ("Clavier mécanique", "Vexa", 119, .72),
                     ("Souris ergonomique", "Vexa", 59, .70), ("Webcam HD", "Nordik", 69, .71),
                     ("Batterie externe", "Orion", 39, .66), ("Aspirateur robot", "Orion", 299, .77)],
    "Maison & Déco": [("Lampe design", "Lumea", 79, .52), ("Canapé 3 places", "Lumea", 899, .60),
                      ("Plaid en laine", "Kora", 59, .50), ("Set de vaisselle", "Kora", 69, .54),
                      ("Miroir rond", "Lumea", 89, .53), ("Tapis berbère", "Kora", 199, .58),
                      ("Cadre photo", "Orion", 25, .48), ("Bougie parfumée", "Kora", 19, .45),
                      ("Étagère murale", "Orion", 49, .55), ("Coussin en lin", "Kora", 29, .47)],
    "Mode": [("Veste en cuir", "Maren", 249, .44), ("Jean slim", "Maren", 79, .40),
             ("Sneakers urbaines", "Maren", 109, .46), ("Robe d'été", "Salto", 89, .38),
             ("Pull en laine", "Salto", 99, .42), ("Sac cabas", "Salto", 119, .41),
             ("Écharpe", "Salto", 39, .36), ("Manteau long", "Maren", 229, .45),
             ("Chemise en lin", "Salto", 69, .39), ("Ceinture en cuir", "Maren", 49, .37)],
    "Sport & Outdoor": [("Tente 2 places", "Altis", 189, .60), ("Sac à dos 40L", "Altis", 99, .57),
                        ("Chaussures de trail", "Vexa", 129, .58), ("Vélo d'appartement", "Vexa", 449, .64),
                        ("Tapis de yoga", "Kora", 35, .52), ("Haltères 2x10kg", "Orion", 59, .56),
                        ("Gourde isotherme", "Orion", 29, .50), ("Veste imperméable", "Altis", 139, .59),
                        ("Montre GPS", "Altis", 229, .66), ("Corde à sauter", "Orion", 15, .45)],
    "Beauté & Santé": [("Sérum visage", "Lumea", 45, .32), ("Crème hydratante", "Lumea", 32, .31),
                       ("Parfum 50 ml", "Maren", 79, .35), ("Palette maquillage", "Maren", 55, .34),
                       ("Brosse à dents électrique", "Nordik", 69, .40), ("Huile capillaire", "Kora", 28, .30),
                       ("Gel douche bio", "Kora", 9, .33), ("Masque à l'argile", "Lumea", 18, .29),
                       ("Coffret soin", "Maren", 64, .36), ("Sèche-cheveux pro", "Nordik", 119, .44)],
    "Jeux & Loisirs": [("Jeu de société stratégie", "Salto", 39, .62), ("Puzzle 1000 pièces", "Salto", 22, .58),
                       ("Console portable", "Vexa", 299, .76), ("Jeu vidéo collector", "Vexa", 79, .70),
                       ("Set de construction 1200 pcs", "Orion", 89, .64), ("Drone loisir", "Vexa", 149, .72),
                       ("Livre illustré", "Salto", 24, .55), ("Kit créatif", "Kora", 34, .57),
                       ("Jeu de cartes", "Salto", 12, .50), ("Trottinette électrique", "Altis", 399, .74)],
}


def money(x):
    return pd.Series(x).round(2).values
