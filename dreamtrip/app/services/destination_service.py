import os
import json
from typing import List, Dict, Any, Optional

DATA_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "data", "destinations.json")

def load_all_destinations() -> List[Dict[str, Any]]:
    """Betölti a célállomások tiszta listáját a destinations.json fájlból."""
    if not os.path.exists(DATA_PATH):
        return []
    with open(DATA_PATH, "r", encoding="utf-8") as f:
        return json.load(f)

def get_filtered_destinations(exclusions: Optional[List[str]] = None) -> List[Dict[str, Any]]:
    """
    Kiszűri a célállomásokat a kizárt régiók vagy országok alapján.
    Pl. exclusions: ['region_asia', 'region_america']
    """
    all_dests = load_all_destinations()
    if not exclusions:
        return all_dests

    filtered = []
    for d in all_dests:
        region = d.get("region", "").lower()
        # Ellenőrizzük a kizárási kulcsokat
        is_excluded = False
        for exc in exclusions:
            exc_clean = exc.replace("region_", "").lower()
            if exc_clean in region:
                is_excluded = True
                break
        if not is_excluded:
            filtered.append(d)
            
    return filtered

def find_destination_by_city(city_name: str) -> Optional[Dict[str, Any]]:
    """Megkeres egy célállomást a név vagy város vagy id alapján, rugalmas névillesztéssel."""
    dests = load_all_destinations()
    c_lower = city_name.lower().strip()
    for d in dests:
        d_name = d.get("name", "").lower()
        d_city = d.get("city", "").lower()
        d_id = d.get("id", "").lower()
        if c_lower in [d_name, d_city, d_id]:
            return d
        # Részleges egyezés ha legalább 4 karakteres
        if len(c_lower) >= 4 and (c_lower in d_name or c_lower in d_city or d_name in c_lower or d_city in c_lower):
            return d
    return None

def resolve_or_create_destination(city_name: str, airport_code: str = "", country_hint: str = "") -> Dict[str, Any]:
    """
    Rugalmasan feloldja a célállomást: ha már szerepel az adatbázisban, visszaadja azt;
    ha új város a Kiwi élő járathálózatából, a Skypicker Locations API-ból automatikusan
    felépíti a koordinátáit, országát és képét.
    """
    existing = find_destination_by_city(city_name)
    if existing:
        return existing

    import requests
    city_id = city_name.lower().replace(" ", "_").replace("-", "_")
    country = country_hint or "Európa"
    region = "Europe"
    lat = 45.0
    lon = 10.0

    term = airport_code or city_name
    try:
        url = f"https://api.skypicker.com/locations?term={requests.utils.quote(term)}&limit=3"
        resp = requests.get(url, timeout=5)
        if resp.status_code == 200:
            locs = resp.json().get("locations", [])
            if locs:
                loc = locs[0]
                country = loc.get("country", {}).get("name", country)
                loc_coords = loc.get("location", {})
                lat = float(loc_coords.get("lat", lat))
                lon = float(loc_coords.get("lon", lon))
    except Exception:
        pass

    return {
        "id": city_id,
        "name": city_name,
        "city": city_name,
        "country": country,
        "region": region,
        "lat": lat,
        "lon": lon,
        "image": "https://images.unsplash.com/photo-1488646953014-85cb44e25828?auto=format&fit=crop&w=800&q=80",
        "is_dynamically_discovered": True
    }
