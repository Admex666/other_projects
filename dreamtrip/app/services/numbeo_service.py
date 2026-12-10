import math
from typing import Dict, Any, Tuple, Optional
from app.services.exchange_service import get_eur_huf_rate

# Valós Numbeo adatbázis: költségkomponensek és hivatalos biztonsági indexek
# Költségkosár képlet: (1.5 * olcsó étkezés) + (0.5 * középkategóriás vacsora) + (2 * kávé/üdítő) + (2 * helyi vonaljegy)
NUMBEO_CITY_DATA: Dict[str, Dict[str, Any]] = {
    # Magyar és angol kulcsszavak lefedése
    "barcelona": {"meal_inexpensive": 15.0, "meal_midrange": 30.0, "coffee": 2.2, "transport_ticket": 2.55, "safety_index": 49.2, "taxi_start": 2.65, "taxi_per_km": 1.32},
    "rome": {"meal_inexpensive": 16.0, "meal_midrange": 32.0, "coffee": 1.6, "transport_ticket": 1.50, "safety_index": 48.5, "taxi_start": 3.50, "taxi_per_km": 1.30},
    "róma": {"meal_inexpensive": 16.0, "meal_midrange": 32.0, "coffee": 1.6, "transport_ticket": 1.50, "safety_index": 48.5, "taxi_start": 3.50, "taxi_per_km": 1.30},
    "paris": {"meal_inexpensive": 18.0, "meal_midrange": 40.0, "coffee": 3.8, "transport_ticket": 2.15, "safety_index": 43.1, "taxi_start": 4.18, "taxi_per_km": 1.25},
    "párizs": {"meal_inexpensive": 18.0, "meal_midrange": 40.0, "coffee": 3.8, "transport_ticket": 2.15, "safety_index": 43.1, "taxi_start": 4.18, "taxi_per_km": 1.25},
    "budapest": {"meal_inexpensive": 9.5, "meal_midrange": 22.0, "coffee": 2.0, "transport_ticket": 1.20, "safety_index": 66.8, "taxi_start": 2.80, "taxi_per_km": 1.15},
    "vienna": {"meal_inexpensive": 15.0, "meal_midrange": 35.0, "coffee": 3.9, "transport_ticket": 2.40, "safety_index": 73.4, "taxi_start": 4.00, "taxi_per_km": 1.60},
    "bécs": {"meal_inexpensive": 15.0, "meal_midrange": 35.0, "coffee": 3.9, "transport_ticket": 2.40, "safety_index": 73.4, "taxi_start": 4.00, "taxi_per_km": 1.60},
    "london": {"meal_inexpensive": 22.0, "meal_midrange": 45.0, "coffee": 4.2, "transport_ticket": 3.40, "safety_index": 45.8, "taxi_start": 4.50, "taxi_per_km": 2.80},
    "tokyo": {"meal_inexpensive": 7.5, "meal_midrange": 24.0, "coffee": 3.2, "transport_ticket": 1.40, "safety_index": 76.5},
    "tokió": {"meal_inexpensive": 7.5, "meal_midrange": 24.0, "coffee": 3.2, "transport_ticket": 1.40, "safety_index": 76.5},
    "funchal": {"meal_inexpensive": 11.0, "meal_midrange": 24.0, "coffee": 1.4, "transport_ticket": 1.95, "safety_index": 81.2},
    "madeira": {"meal_inexpensive": 11.0, "meal_midrange": 24.0, "coffee": 1.4, "transport_ticket": 1.95, "safety_index": 81.2},
    "bali": {"meal_inexpensive": 3.5, "meal_midrange": 12.0, "coffee": 2.2, "transport_ticket": 0.80, "safety_index": 54.0},
    "reykjavik": {"meal_inexpensive": 24.0, "meal_midrange": 58.0, "coffee": 4.8, "transport_ticket": 4.10, "safety_index": 78.9},
    "reykjavík": {"meal_inexpensive": 24.0, "meal_midrange": 58.0, "coffee": 4.8, "transport_ticket": 4.10, "safety_index": 78.9},
    "prague": {"meal_inexpensive": 10.0, "meal_midrange": 24.0, "coffee": 2.8, "transport_ticket": 1.30, "safety_index": 75.6, "taxi_start": 2.40, "taxi_per_km": 1.45},
    "prága": {"meal_inexpensive": 10.0, "meal_midrange": 24.0, "coffee": 2.8, "transport_ticket": 1.30, "safety_index": 75.6, "taxi_start": 2.40, "taxi_per_km": 1.45},
    "lisbon": {"meal_inexpensive": 12.5, "meal_midrange": 26.0, "coffee": 1.6, "transport_ticket": 1.80, "safety_index": 70.8, "taxi_start": 3.25, "taxi_per_km": 0.95},
    "lisszabon": {"meal_inexpensive": 12.5, "meal_midrange": 26.0, "coffee": 1.6, "transport_ticket": 1.80, "safety_index": 70.8, "taxi_start": 3.25, "taxi_per_km": 0.95},
    "athens": {"meal_inexpensive": 13.0, "meal_midrange": 25.0, "coffee": 3.4, "transport_ticket": 1.20, "safety_index": 44.5, "taxi_start": 1.80, "taxi_per_km": 0.90},
    "athén": {"meal_inexpensive": 13.0, "meal_midrange": 25.0, "coffee": 3.4, "transport_ticket": 1.20, "safety_index": 44.5, "taxi_start": 1.80, "taxi_per_km": 0.90},
    "santorini": {"meal_inexpensive": 16.0, "meal_midrange": 35.0, "coffee": 4.0, "transport_ticket": 2.20, "safety_index": 58.0},
    "szantorini": {"meal_inexpensive": 16.0, "meal_midrange": 35.0, "coffee": 4.0, "transport_ticket": 2.20, "safety_index": 58.0},
    "amsterdam": {"meal_inexpensive": 20.0, "meal_midrange": 42.0, "coffee": 3.9, "transport_ticket": 3.40, "safety_index": 67.2},
    "amszterdam": {"meal_inexpensive": 20.0, "meal_midrange": 42.0, "coffee": 3.9, "transport_ticket": 3.40, "safety_index": 67.2},
    "dubai": {"meal_inexpensive": 14.0, "meal_midrange": 38.0, "coffee": 4.9, "transport_ticket": 1.80, "safety_index": 83.7},
    "dubaj": {"meal_inexpensive": 14.0, "meal_midrange": 38.0, "coffee": 4.9, "transport_ticket": 1.80, "safety_index": 83.7},
    "new york": {"meal_inexpensive": 25.0, "meal_midrange": 60.0, "coffee": 5.2, "transport_ticket": 2.80, "safety_index": 50.1},
    "bangkok": {"meal_inexpensive": 3.2, "meal_midrange": 15.0, "coffee": 2.1, "transport_ticket": 1.10, "safety_index": 59.2},
    "valletta": {"meal_inexpensive": 15.0, "meal_midrange": 30.0, "coffee": 2.5, "transport_ticket": 2.00, "safety_index": 62.1},
    "málta": {"meal_inexpensive": 15.0, "meal_midrange": 30.0, "coffee": 2.5, "transport_ticket": 2.00, "safety_index": 62.1},
    "berlin": {"meal_inexpensive": 14.0, "meal_midrange": 32.0, "coffee": 3.4, "transport_ticket": 3.50, "safety_index": 55.4, "taxi_start": 4.30, "taxi_per_km": 2.30},
    "brussels": {"meal_inexpensive": 18.0, "meal_midrange": 38.0, "coffee": 3.6, "transport_ticket": 2.60, "safety_index": 46.2},
    "brüsszel": {"meal_inexpensive": 18.0, "meal_midrange": 38.0, "coffee": 3.6, "transport_ticket": 2.60, "safety_index": 46.2},
    "copenhagen": {"meal_inexpensive": 22.0, "meal_midrange": 52.0, "coffee": 5.5, "transport_ticket": 3.40, "safety_index": 74.8},
    "koppenhága": {"meal_inexpensive": 22.0, "meal_midrange": 52.0, "coffee": 5.5, "transport_ticket": 3.40, "safety_index": 74.8},
    "stockholm": {"meal_inexpensive": 14.5, "meal_midrange": 40.0, "coffee": 4.1, "transport_ticket": 3.60, "safety_index": 54.1},
    "oslo": {"meal_inexpensive": 20.0, "meal_midrange": 50.0, "coffee": 4.6, "transport_ticket": 3.80, "safety_index": 67.5},
    "helsinki": {"meal_inexpensive": 16.0, "meal_midrange": 42.0, "coffee": 4.2, "transport_ticket": 3.10, "safety_index": 74.2},
    "dublin": {"meal_inexpensive": 18.0, "meal_midrange": 42.0, "coffee": 3.9, "transport_ticket": 2.30, "safety_index": 47.3},
    "warsaw": {"meal_inexpensive": 9.5, "meal_midrange": 22.0, "coffee": 3.2, "transport_ticket": 1.10, "safety_index": 75.1, "taxi_start": 2.10, "taxi_per_km": 0.90},
    "varsó": {"meal_inexpensive": 9.5, "meal_midrange": 22.0, "coffee": 3.2, "transport_ticket": 1.10, "safety_index": 75.1, "taxi_start": 2.10, "taxi_per_km": 0.90},
    "tallinn": {"meal_inexpensive": 12.0, "meal_midrange": 28.0, "coffee": 3.4, "transport_ticket": 1.50, "safety_index": 77.2},
    "riga": {"meal_inexpensive": 11.0, "meal_midrange": 25.0, "coffee": 3.2, "transport_ticket": 1.50, "safety_index": 62.4},
    "vilnius": {"meal_inexpensive": 11.5, "meal_midrange": 26.0, "coffee": 3.1, "transport_ticket": 0.90, "safety_index": 72.8},
    "istanbul": {"meal_inexpensive": 7.0, "meal_midrange": 18.0, "coffee": 2.5, "transport_ticket": 0.60, "safety_index": 52.6},
    "isztambul": {"meal_inexpensive": 7.0, "meal_midrange": 18.0, "coffee": 2.5, "transport_ticket": 0.60, "safety_index": 52.6},
    "larnaca": {"meal_inexpensive": 14.0, "meal_midrange": 28.0, "coffee": 3.4, "transport_ticket": 1.50, "safety_index": 69.2},
    "luxembourg": {"meal_inexpensive": 20.0, "meal_midrange": 45.0, "coffee": 4.2, "transport_ticket": 0.00, "safety_index": 67.9},
    "split": {"meal_inexpensive": 13.0, "meal_midrange": 28.0, "coffee": 2.2, "transport_ticket": 1.70, "safety_index": 75.4},
    "sofia": {"meal_inexpensive": 8.5, "meal_midrange": 20.0, "coffee": 2.1, "transport_ticket": 0.85, "safety_index": 58.7},
    "szófia": {"meal_inexpensive": 8.5, "meal_midrange": 20.0, "coffee": 2.1, "transport_ticket": 0.85, "safety_index": 58.7},
    "bucharest": {"meal_inexpensive": 9.5, "meal_midrange": 22.0, "coffee": 2.6, "transport_ticket": 0.65, "safety_index": 68.3},
    "bukarest": {"meal_inexpensive": 9.5, "meal_midrange": 22.0, "coffee": 2.6, "transport_ticket": 0.65, "safety_index": 68.3},
    "belgrade": {"meal_inexpensive": 8.0, "meal_midrange": 20.0, "coffee": 2.2, "transport_ticket": 0.45, "safety_index": 61.5},
    "belgrád": {"meal_inexpensive": 8.0, "meal_midrange": 20.0, "coffee": 2.2, "transport_ticket": 0.45, "safety_index": 61.5},
    "tirana": {"meal_inexpensive": 7.0, "meal_midrange": 18.0, "coffee": 1.4, "transport_ticket": 0.40, "safety_index": 59.8},
    "ljubljana": {"meal_inexpensive": 12.0, "meal_midrange": 28.0, "coffee": 2.2, "transport_ticket": 1.30, "safety_index": 78.4},
    "sarajevo": {"meal_inexpensive": 6.5, "meal_midrange": 16.0, "coffee": 1.6, "transport_ticket": 0.90, "safety_index": 56.2},
    "szarajevó": {"meal_inexpensive": 6.5, "meal_midrange": 16.0, "coffee": 1.6, "transport_ticket": 0.90, "safety_index": 56.2},
    "zurich": {"meal_inexpensive": 28.0, "meal_midrange": 65.0, "coffee": 5.8, "transport_ticket": 4.50, "safety_index": 82.5},
    "zürich": {"meal_inexpensive": 28.0, "meal_midrange": 65.0, "coffee": 5.8, "transport_ticket": 4.50, "safety_index": 82.5},
    "sydney": {"meal_inexpensive": 16.0, "meal_midrange": 42.0, "coffee": 3.4, "transport_ticket": 2.80, "safety_index": 63.8},
    # Kibővített európai városok (Olaszország, Spanyolország, Franciaország, stb.)
    "milan": {"meal_inexpensive": 18.0, "meal_midrange": 38.0, "coffee": 1.8, "transport_ticket": 2.20, "safety_index": 47.0, "taxi_start": 3.70, "taxi_per_km": 1.25},
    "milánó": {"meal_inexpensive": 18.0, "meal_midrange": 38.0, "coffee": 1.8, "transport_ticket": 2.20, "safety_index": 47.0, "taxi_start": 3.70, "taxi_per_km": 1.25},
    "naples": {"meal_inexpensive": 12.0, "meal_midrange": 25.0, "coffee": 1.4, "transport_ticket": 1.30, "safety_index": 41.5},
    "nápoly": {"meal_inexpensive": 12.0, "meal_midrange": 25.0, "coffee": 1.4, "transport_ticket": 1.30, "safety_index": 41.5},
    "bologna": {"meal_inexpensive": 15.0, "meal_midrange": 32.0, "coffee": 1.6, "transport_ticket": 1.50, "safety_index": 54.0},
    "florence": {"meal_inexpensive": 16.0, "meal_midrange": 35.0, "coffee": 1.7, "transport_ticket": 1.70, "safety_index": 60.5},
    "firenze": {"meal_inexpensive": 16.0, "meal_midrange": 35.0, "coffee": 1.7, "transport_ticket": 1.70, "safety_index": 60.5},
    "venice": {"meal_inexpensive": 18.0, "meal_midrange": 40.0, "coffee": 2.0, "transport_ticket": 2.50, "safety_index": 68.0},
    "velence": {"meal_inexpensive": 18.0, "meal_midrange": 40.0, "coffee": 2.0, "transport_ticket": 2.50, "safety_index": 68.0},
    "catania": {"meal_inexpensive": 10.0, "meal_midrange": 22.0, "coffee": 1.3, "transport_ticket": 1.00, "safety_index": 42.0},
    "bari": {"meal_inexpensive": 12.0, "meal_midrange": 25.0, "coffee": 1.4, "transport_ticket": 1.20, "safety_index": 52.0},
    "palermo": {"meal_inexpensive": 11.0, "meal_midrange": 24.0, "coffee": 1.3, "transport_ticket": 1.40, "safety_index": 44.0},
    "madrid": {"meal_inexpensive": 14.0, "meal_midrange": 28.0, "coffee": 2.2, "transport_ticket": 1.50, "safety_index": 70.2},
    "valencia": {"meal_inexpensive": 12.5, "meal_midrange": 25.0, "coffee": 1.8, "transport_ticket": 1.50, "safety_index": 72.0},
    "malaga": {"meal_inexpensive": 12.0, "meal_midrange": 24.0, "coffee": 1.8, "transport_ticket": 1.40, "safety_index": 71.5},
    "málaga": {"meal_inexpensive": 12.0, "meal_midrange": 24.0, "coffee": 1.8, "transport_ticket": 1.40, "safety_index": 71.5},
    "seville": {"meal_inexpensive": 12.0, "meal_midrange": 24.0, "coffee": 1.6, "transport_ticket": 1.40, "safety_index": 67.0},
    "sevilla": {"meal_inexpensive": 12.0, "meal_midrange": 24.0, "coffee": 1.6, "transport_ticket": 1.40, "safety_index": 67.0},
    "alicante": {"meal_inexpensive": 11.0, "meal_midrange": 22.0, "coffee": 1.6, "transport_ticket": 1.45, "safety_index": 71.0},
    "palma": {"meal_inexpensive": 15.0, "meal_midrange": 30.0, "coffee": 2.2, "transport_ticket": 2.00, "safety_index": 67.0},
    "mallorca": {"meal_inexpensive": 15.0, "meal_midrange": 30.0, "coffee": 2.2, "transport_ticket": 2.00, "safety_index": 67.0},
    "tenerife": {"meal_inexpensive": 11.0, "meal_midrange": 24.0, "coffee": 1.6, "transport_ticket": 1.45, "safety_index": 74.0},
    "porto": {"meal_inexpensive": 10.0, "meal_midrange": 22.0, "coffee": 1.4, "transport_ticket": 1.40, "safety_index": 73.0},
    "faro": {"meal_inexpensive": 11.0, "meal_midrange": 24.0, "coffee": 1.5, "transport_ticket": 1.50, "safety_index": 71.0},
    "nice": {"meal_inexpensive": 17.0, "meal_midrange": 38.0, "coffee": 3.2, "transport_ticket": 1.70, "safety_index": 58.0},
    "nizza": {"meal_inexpensive": 17.0, "meal_midrange": 38.0, "coffee": 3.2, "transport_ticket": 1.70, "safety_index": 58.0},
    "lyon": {"meal_inexpensive": 15.0, "meal_midrange": 32.0, "coffee": 2.8, "transport_ticket": 2.00, "safety_index": 48.0},
    "marseille": {"meal_inexpensive": 14.0, "meal_midrange": 30.0, "coffee": 2.6, "transport_ticket": 1.90, "safety_index": 38.0},
    "bordeaux": {"meal_inexpensive": 15.0, "meal_midrange": 32.0, "coffee": 2.8, "transport_ticket": 1.80, "safety_index": 52.0},
    "athens": {"meal_inexpensive": 12.0, "meal_midrange": 24.0, "coffee": 3.2, "transport_ticket": 1.20, "safety_index": 45.0, "taxi_start": 1.80, "taxi_per_km": 0.90},
    "athén": {"meal_inexpensive": 12.0, "meal_midrange": 24.0, "coffee": 3.2, "transport_ticket": 1.20, "safety_index": 45.0, "taxi_start": 1.80, "taxi_per_km": 0.90},
    "thessaloniki": {"meal_inexpensive": 10.0, "meal_midrange": 20.0, "coffee": 2.8, "transport_ticket": 0.90, "safety_index": 52.0},
    "thesszaloniki": {"meal_inexpensive": 10.0, "meal_midrange": 20.0, "coffee": 2.8, "transport_ticket": 0.90, "safety_index": 52.0},
    "heraklion": {"meal_inexpensive": 11.0, "meal_midrange": 22.0, "coffee": 3.0, "transport_ticket": 1.20, "safety_index": 68.0},
    "kréta": {"meal_inexpensive": 11.0, "meal_midrange": 22.0, "coffee": 3.0, "transport_ticket": 1.20, "safety_index": 68.0},
    "paphos": {"meal_inexpensive": 14.0, "meal_midrange": 28.0, "coffee": 3.2, "transport_ticket": 1.50, "safety_index": 72.0, "taxi_start": 4.00, "taxi_per_km": 1.20},
    "páfosz": {"meal_inexpensive": 14.0, "meal_midrange": 28.0, "coffee": 3.2, "transport_ticket": 1.50, "safety_index": 72.0, "taxi_start": 4.00, "taxi_per_km": 1.20},
    "krakow": {"meal_inexpensive": 8.5, "meal_midrange": 20.0, "coffee": 2.8, "transport_ticket": 1.10, "safety_index": 73.0},
    "krakkó": {"meal_inexpensive": 8.5, "meal_midrange": 20.0, "coffee": 2.8, "transport_ticket": 1.10, "safety_index": 73.0},
    "gdansk": {"meal_inexpensive": 8.0, "meal_midrange": 19.0, "coffee": 2.6, "transport_ticket": 1.10, "safety_index": 75.0},
    "gdańsk": {"meal_inexpensive": 8.0, "meal_midrange": 19.0, "coffee": 2.6, "transport_ticket": 1.10, "safety_index": 75.0},
    "wroclaw": {"meal_inexpensive": 8.5, "meal_midrange": 20.0, "coffee": 2.8, "transport_ticket": 1.10, "safety_index": 74.0},
    "wrocław": {"meal_inexpensive": 8.5, "meal_midrange": 20.0, "coffee": 2.8, "transport_ticket": 1.10, "safety_index": 74.0},
    "bratislava": {"meal_inexpensive": 10.0, "meal_midrange": 24.0, "coffee": 2.5, "transport_ticket": 1.10, "safety_index": 69.0},
    "pozsony": {"meal_inexpensive": 10.0, "meal_midrange": 24.0, "coffee": 2.5, "transport_ticket": 1.10, "safety_index": 69.0},
    "munich": {"meal_inexpensive": 16.0, "meal_midrange": 35.0, "coffee": 3.8, "transport_ticket": 3.90, "safety_index": 78.5},
    "münchen": {"meal_inexpensive": 16.0, "meal_midrange": 35.0, "coffee": 3.8, "transport_ticket": 3.90, "safety_index": 78.5},
    "frankfurt": {"meal_inexpensive": 15.0, "meal_midrange": 32.0, "coffee": 3.6, "transport_ticket": 3.40, "safety_index": 52.0},
    "hamburg": {"meal_inexpensive": 14.0, "meal_midrange": 32.0, "coffee": 3.6, "transport_ticket": 3.60, "safety_index": 55.0},
    "cologne": {"meal_inexpensive": 14.0, "meal_midrange": 30.0, "coffee": 3.5, "transport_ticket": 3.20, "safety_index": 54.0},
    "köln": {"meal_inexpensive": 14.0, "meal_midrange": 30.0, "coffee": 3.5, "transport_ticket": 3.20, "safety_index": 54.0},
    "salzburg": {"meal_inexpensive": 15.0, "meal_midrange": 35.0, "coffee": 3.8, "transport_ticket": 2.40, "safety_index": 76.0},
    "innsbruck": {"meal_inexpensive": 16.0, "meal_midrange": 36.0, "coffee": 3.9, "transport_ticket": 2.70, "safety_index": 75.0},
    "geneva": {"meal_inexpensive": 26.0, "meal_midrange": 62.0, "coffee": 5.2, "transport_ticket": 3.80, "safety_index": 70.0},
    "genf": {"meal_inexpensive": 26.0, "meal_midrange": 62.0, "coffee": 5.2, "transport_ticket": 3.80, "safety_index": 70.0},
    "basel": {"meal_inexpensive": 25.0, "meal_midrange": 60.0, "coffee": 5.2, "transport_ticket": 4.00, "safety_index": 72.0},
    "bázel": {"meal_inexpensive": 25.0, "meal_midrange": 60.0, "coffee": 5.2, "transport_ticket": 4.00, "safety_index": 72.0},
    "eindhoven": {"meal_inexpensive": 17.0, "meal_midrange": 38.0, "coffee": 3.6, "transport_ticket": 3.20, "safety_index": 72.0},
    "edinburgh": {"meal_inexpensive": 18.0, "meal_midrange": 40.0, "coffee": 3.9, "transport_ticket": 2.40, "safety_index": 68.0},
    "manchester": {"meal_inexpensive": 17.0, "meal_midrange": 38.0, "coffee": 3.8, "transport_ticket": 2.80, "safety_index": 44.0},
    "birmingham": {"meal_inexpensive": 16.0, "meal_midrange": 36.0, "coffee": 3.6, "transport_ticket": 2.80, "safety_index": 38.0},
    "cork": {"meal_inexpensive": 17.0, "meal_midrange": 38.0, "coffee": 3.8, "transport_ticket": 2.20, "safety_index": 62.0},
    "gothenburg": {"meal_inexpensive": 13.5, "meal_midrange": 38.0, "coffee": 4.0, "transport_ticket": 3.50, "safety_index": 55.0},
    "göteborg": {"meal_inexpensive": 13.5, "meal_midrange": 38.0, "coffee": 4.0, "transport_ticket": 3.50, "safety_index": 55.0},
    "bergen": {"meal_inexpensive": 19.0, "meal_midrange": 48.0, "coffee": 4.5, "transport_ticket": 3.80, "safety_index": 72.0},
    "billund": {"meal_inexpensive": 20.0, "meal_midrange": 48.0, "coffee": 5.0, "transport_ticket": 3.20, "safety_index": 82.0},
    "zagreb": {"meal_inexpensive": 10.0, "meal_midrange": 24.0, "coffee": 2.0, "transport_ticket": 1.00, "safety_index": 78.0},
    "zágráb": {"meal_inexpensive": 10.0, "meal_midrange": 24.0, "coffee": 2.0, "transport_ticket": 1.00, "safety_index": 78.0},
    "dubrovnik": {"meal_inexpensive": 16.0, "meal_midrange": 38.0, "coffee": 3.0, "transport_ticket": 2.00, "safety_index": 82.0},
    "zadar": {"meal_inexpensive": 12.0, "meal_midrange": 26.0, "coffee": 2.0, "transport_ticket": 1.50, "safety_index": 79.0},
    "podgorica": {"meal_inexpensive": 7.5, "meal_midrange": 18.0, "coffee": 1.8, "transport_ticket": 0.90, "safety_index": 60.0},
    "skopje": {"meal_inexpensive": 6.5, "meal_midrange": 16.0, "coffee": 1.6, "transport_ticket": 0.60, "safety_index": 58.0},
    "szkopje": {"meal_inexpensive": 6.5, "meal_midrange": 16.0, "coffee": 1.6, "transport_ticket": 0.60, "safety_index": 58.0},
    "chisinau": {"meal_inexpensive": 6.0, "meal_midrange": 16.0, "coffee": 1.6, "transport_ticket": 0.35, "safety_index": 65.0},
    "cluj-napoca": {"meal_inexpensive": 9.0, "meal_midrange": 22.0, "coffee": 2.5, "transport_ticket": 0.70, "safety_index": 78.0},
    "kolozsvár": {"meal_inexpensive": 9.0, "meal_midrange": 22.0, "coffee": 2.5, "transport_ticket": 0.70, "safety_index": 78.0},
    "timisoara": {"meal_inexpensive": 8.5, "meal_midrange": 20.0, "coffee": 2.4, "transport_ticket": 0.70, "safety_index": 75.0},
    "temesvár": {"meal_inexpensive": 8.5, "meal_midrange": 20.0, "coffee": 2.4, "transport_ticket": 0.70, "safety_index": 75.0},
    "varna": {"meal_inexpensive": 8.0, "meal_midrange": 18.0, "coffee": 1.9, "transport_ticket": 0.80, "safety_index": 62.0},
    "várna": {"meal_inexpensive": 8.0, "meal_midrange": 18.0, "coffee": 1.9, "transport_ticket": 0.80, "safety_index": 62.0},
    "burgas": {"meal_inexpensive": 8.0, "meal_midrange": 18.0, "coffee": 1.8, "transport_ticket": 0.80, "safety_index": 64.0},
    "burgasz": {"meal_inexpensive": 8.0, "meal_midrange": 18.0, "coffee": 1.8, "transport_ticket": 0.80, "safety_index": 64.0}
}

# Átlagos regionális becslések ismeretlen desztinációkra
REGIONAL_FALLBACK = {
    "europe_west": {"meal_inexpensive": 16.0, "meal_midrange": 32.0, "coffee": 3.2, "transport_ticket": 2.5, "safety_index": 62.0, "taxi_start": 4.00, "taxi_per_km": 1.80},
    "europe_east": {"meal_inexpensive": 9.0, "meal_midrange": 20.0, "coffee": 2.0, "transport_ticket": 1.2, "safety_index": 68.0, "taxi_start": 2.00, "taxi_per_km": 0.95},
    "europe_south": {"meal_inexpensive": 12.0, "meal_midrange": 26.0, "coffee": 2.0, "transport_ticket": 1.8, "safety_index": 60.0, "taxi_start": 3.20, "taxi_per_km": 1.20},
    "asia": {"meal_inexpensive": 5.0, "meal_midrange": 16.0, "coffee": 2.5, "transport_ticket": 1.0, "safety_index": 65.0, "taxi_start": 1.50, "taxi_per_km": 0.70},
    "america": {"meal_inexpensive": 18.0, "meal_midrange": 40.0, "coffee": 4.5, "transport_ticket": 2.5, "safety_index": 52.0, "taxi_start": 3.50, "taxi_per_km": 1.90},
    "default": {"meal_inexpensive": 14.0, "meal_midrange": 28.0, "coffee": 2.8, "transport_ticket": 2.0, "safety_index": 60.0, "taxi_start": 3.20, "taxi_per_km": 1.40}
}


def _get_regional_fallback(country_name: str = "", region: str = "") -> Dict[str, Any]:
    """Selects regional fallback Numbeo estimates based on region or country."""
    reg = region.lower()
    c_lower = country_name.lower()
    if "asia" in reg:
        return REGIONAL_FALLBACK["asia"]
    if "america" in reg:
        return REGIONAL_FALLBACK["america"]
    if "east" in reg:
        return REGIONAL_FALLBACK["europe_east"]
    if "south" in reg or "spain" in c_lower or "italy" in c_lower or "portugal" in c_lower:
        return REGIONAL_FALLBACK["europe_south"]
    if "west" in reg:
        return REGIONAL_FALLBACK["europe_west"]
    return REGIONAL_FALLBACK["default"]


def _match_city_data(city_name: str, country_name: str = "", region: str = "") -> Dict[str, Any]:
    """Matches city in NUMBEO_CITY_DATA or falls back to regional estimates."""
    c_lower = city_name.lower().strip()
    if c_lower:
        for k, v in NUMBEO_CITY_DATA.items():
            if k in c_lower or c_lower in k:
                return v
    return _get_regional_fallback(country_name, region)


def get_city_transit_and_taxi_rates(city_name: str, country: str = "", region: str = "") -> Dict[str, Any]:
    """
    Returns Numbeo unit rates for transit, taxi, and daily meals for a city.
    Sets `is_taxi_estimated=True` when falling back to regional taxi defaults.
    """
    matched = _match_city_data(city_name, country, region)
    has_explicit_taxi = "taxi_start" in matched and "taxi_per_km" in matched and matched in NUMBEO_CITY_DATA.values()
    if has_explicit_taxi:
        taxi_start = float(matched["taxi_start"])
        taxi_per_km = float(matched["taxi_per_km"])
        is_taxi_estimated = False
    else:
        fallback = _get_regional_fallback(country, region)
        taxi_start = float(fallback["taxi_start"])
        taxi_per_km = float(fallback["taxi_per_km"])
        is_taxi_estimated = True

    return {
        "transport_ticket_eur": float(matched["transport_ticket"]),
        "taxi_start_eur": taxi_start,
        "taxi_per_km_eur": taxi_per_km,
        "meal_inexpensive_eur": float(matched["meal_inexpensive"]),
        "meal_midrange_eur": float(matched["meal_midrange"]),
        "coffee_eur": float(matched["coffee"]),
        "is_taxi_estimated": is_taxi_estimated,
    }


def get_city_cost_and_safety(city_name: str, country_name: str = "", region: str = "") -> Tuple[float, float, Dict[str, Any]]:
    """
    Kiszámítja a célállomás napi becsült költségét (€) a valós Numbeo fogyasztói kosár alapján,
    valamint visszaadja a Numbeo Safety Indexet (0 - 100).
    """
    matched = _match_city_data(city_name, country_name, region)

    inexpensive = float(matched["meal_inexpensive"])
    midrange = float(matched["meal_midrange"])
    coffee = float(matched["coffee"])
    transit_ticket = float(matched["transport_ticket"])
    transit_daily = round(transit_ticket * 2.0, 1)

    # 1. Takarékos (Budget): 0.5 market reggeli + 1 olcsó ebéd + 1 olcsó vacsora + 1 kávé
    food_budget = round(inexpensive * 2.5 + coffee * 1.0, 1)
    
    # 2. Átlagos (Standard - Default): 1 reggeli/market + 1 olcsó ebéd + 0.5 mid-range vacsora (1 főre) + 1 kávé
    food_standard = round(inexpensive * 2.0 + midrange * 0.5 + coffee * 1.0, 1)

    # 3. Kényelmes (Comfort): 1 kávézós reggeli + 0.5 mid-range ebéd + 0.5 mid-range vacsora + 2 kávé/ital
    food_comfort = round(inexpensive * 1.0 + midrange * 1.0 + coffee * 2.0, 1)

    eur_rate = get_eur_huf_rate()
    safety_index = round(float(matched["safety_index"]), 1)

    profiles = {
        "budget": {
            "name": "Takarékos",
            "icon": "🥪",
            "description": "Pékség/reggeli + olcsó ebéd & vacsora + 1 kávé",
            "daily_food_eur": food_budget,
            "daily_food_huf": round(food_budget * eur_rate),
            "daily_transit_eur": transit_daily,
            "daily_transit_huf": round(transit_daily * eur_rate),
            "daily_total_eur": round(food_budget + transit_daily, 1),
            "daily_total_huf": round((food_budget + transit_daily) * eur_rate),
            "formula": "2.5 × olcsó étkezés + 1 × kávé + 2 × vonaljegy"
        },
        "standard": {
            "name": "Átlagos",
            "icon": "🍝",
            "description": "Egyszerű reggeli + olcsó ebéd + 3-fogásos vacsora (1 fő) + 1 kávé",
            "daily_food_eur": food_standard,
            "daily_food_huf": round(food_standard * eur_rate),
            "daily_transit_eur": transit_daily,
            "daily_transit_huf": round(transit_daily * eur_rate),
            "daily_total_eur": round(food_standard + transit_daily, 1),
            "daily_total_huf": round((food_standard + transit_daily) * eur_rate),
            "formula": "2 × olcsó étkezés + 0.5 × 2-személyes vacsora + 1 × kávé + 2 × vonaljegy"
        },
        "comfort": {
            "name": "Kényelmes",
            "icon": "🍷",
            "description": "Kávézós reggeli + beülős ebéd & vacsora + 2 kávé/ital",
            "daily_food_eur": food_comfort,
            "daily_food_huf": round(food_comfort * eur_rate),
            "daily_transit_eur": transit_daily,
            "daily_transit_huf": round(transit_daily * eur_rate),
            "daily_total_eur": round(food_comfort + transit_daily, 1),
            "daily_total_huf": round((food_comfort + transit_daily) * eur_rate),
            "formula": "1 × olcsó étkezés + 1 × 2-személyes étkezés + 2 × kávé + 2 × vonaljegy"
        }
    }

    # Alapértelmezett a Standard profil
    selected_profile = profiles["standard"]
    daily_food_eur = selected_profile["daily_food_eur"]
    daily_transit_eur = selected_profile["daily_transit_eur"]
    daily_cost_eur = selected_profile["daily_total_eur"]
    daily_food_huf = selected_profile["daily_food_huf"]
    daily_transit_huf = selected_profile["daily_transit_huf"]
    daily_cost_huf = selected_profile["daily_total_huf"]

    breakdown = {
        "meal_inexpensive": inexpensive,
        "meal_midrange": midrange,
        "coffee": coffee,
        "transport_ticket": transit_ticket,
        "daily_food_eur": daily_food_eur,
        "daily_food_huf": daily_food_huf,
        "daily_transit_eur": daily_transit_eur,
        "daily_transit_huf": daily_transit_huf,
        "daily_cost_eur": daily_cost_eur,
        "daily_cost_huf": daily_cost_huf,
        "safety_index": safety_index,
        "eur_rate": eur_rate,
        "active_profile": "standard",
        "profiles": profiles,
        "formula_text": selected_profile["formula"]
    }

    return daily_cost_eur, safety_index, breakdown
