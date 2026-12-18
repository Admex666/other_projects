"""
Extract OKT Accommodations, Water Sources, Shops, and Transit Stops
from Geofabrik Hungary OSM PBF using pyosmium.

Outputs: landing_predikalo1/companion/data/okt_pois.json
"""

import json
import math
import os
import sys
import urllib.request
import osmium

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "../companion/data"))
OKT_DATASET_PATH = os.path.join(DATA_DIR, "okt_dataset.json")
POIS_OUTPUT_PATH = os.path.join(DATA_DIR, "okt_pois.json")
PBF_CACHE_PATH = os.path.join(DATA_DIR, "hungary-latest.osm.pbf")
GEOFABRIK_URL = "https://download.geofabrik.de/europe/hungary-latest.osm.pbf"

ACCOMMODATION_TYPES = {
    "hotel", "guest_house", "hostel", "alpine_hut",
    "chalet", "camp_site", "motel", "apartment", "wilderness_hut"
}
SHOP_TYPES = {"supermarket", "convenience", "bakery", "general"}


def haversine_km(lat1, lon1, lat2, lon2):
    r = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    )
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def build_spatial_grid(okt_points, cell_deg=0.05):
    """Build a fast spatial hash grid of OKT points (~5km cells) for O(1) proximity lookup."""
    grid = {}
    for pt in okt_points:
        gx = int(pt["lat"] / cell_deg)
        gy = int(pt["lon"] / cell_deg)
        grid.setdefault((gx, gy), []).append(pt)
    return grid, cell_deg


def find_nearest_okt_point(lat, lon, grid, cell_deg, max_dist_km=4.0):
    gx = int(lat / cell_deg)
    gy = int(lon / cell_deg)
    best_pt = None
    best_dist = float("inf")
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for pt in grid.get((gx + dx, gy + dy), []):
                # Quick bounding precheck
                if abs(pt["lat"] - lat) > 0.05 or abs(pt["lon"] - lon) > 0.07:
                    continue
                d = haversine_km(lat, lon, pt["lat"], pt["lon"])
                if d < best_dist:
                    best_dist = d
                    best_pt = pt
    if best_pt and best_dist <= max_dist_km:
        return best_pt, round(best_dist, 2)
    return None, None


class OktPoiHandler(osmium.SimpleHandler):
    def __init__(self, grid, cell_deg):
        super().__init__()
        self.grid = grid
        self.cell_deg = cell_deg
        self.accommodations = []
        self.water = []
        self.shops = []
        self.transit_stops = []

    def _classify_and_add(self, osm_id, osm_type, lat, lon, tags):
        tourism = tags.get("tourism", "")
        amenity = tags.get("amenity", "")
        natural = tags.get("natural", "")
        shop = tags.get("shop", "")
        highway = tags.get("highway", "")
        railway = tags.get("railway", "")
        public_transport = tags.get("public_transport", "")
        name = tags.get("name", "").strip()

        category = None
        sub_type = None
        max_dist = 3.5

        if tourism in ACCOMMODATION_TYPES:
            category = "accommodation"
            sub_type = tourism
            max_dist = 4.0
        elif amenity == "shelter" or tags.get("shelter_type") in ("basic_hut", "lean_to", "weather_shelter"):
            category = "accommodation"
            sub_type = "shelter"
            max_dist = 2.0
        elif amenity == "drinking_water" or natural == "spring":
            category = "water"
            sub_type = "drinking_water" if amenity == "drinking_water" else "spring"
            max_dist = 1.5
        elif shop in SHOP_TYPES:
            category = "shop"
            sub_type = shop
            max_dist = 3.0
        elif (
            highway == "bus_stop"
            or railway in ("station", "halt", "tram_stop")
            or public_transport in ("stop_position", "platform", "station")
        ) and name:
            category = "transit"
            sub_type = "railway" if railway in ("station", "halt") else "bus_stop"
            max_dist = 3.5

        if not category:
            return

        nearest_pt, dist_km = find_nearest_okt_point(lat, lon, self.grid, self.cell_deg, max_dist)
        if not nearest_pt:
            return

        item = {
            "id": f"{osm_type}/{osm_id}",
            "name": name or f"Névtelen ({sub_type})",
            "type": sub_type,
            "lat": round(lat, 5),
            "lon": round(lon, 5),
            "oktKm": nearest_pt["globalKm"],
            "stageNumber": nearest_pt["stageNumber"],
            "distToTrailKm": dist_km,
        }

        if category == "accommodation":
            if tags.get("website"):
                item["website"] = tags.get("website")
            if tags.get("phone"):
                item["phone"] = tags.get("phone")
            if tags.get("capacity"):
                item["capacity"] = tags.get("capacity")
            self.accommodations.append(item)
        elif category == "water":
            self.water.append(item)
        elif category == "shop":
            self.shops.append(item)
        elif category == "transit":
            self.transit_stops.append(item)

    def node(self, n):
        if not n.location.valid():
            return
        self._classify_and_add(n.id, "node", n.location.lat, n.location.lon, n.tags)

    def area(self, a):
        # Handle building/landuse areas (hotels, camp_sites, supermarkets) via centroid
        try:
            tourism = a.tags.get("tourism", "")
            shop = a.tags.get("shop", "")
            if tourism not in ACCOMMODATION_TYPES and shop not in SHOP_TYPES:
                return
            # Compute simple bbox center of outer rings
            lats, lons = [], []
            for ring in a.outer_rings():
                for node_ref in ring:
                    if node_ref.location.valid():
                        lats.append(node_ref.location.lat)
                        lons.append(node_ref.location.lon)
            if lats and lons:
                clat = sum(lats) / len(lats)
                clon = sum(lons) / len(lons)
                self._classify_and_add(a.orig_id(), "way", clat, clon, a.tags)
        except Exception:
            pass


def download_pbf_if_needed():
    if os.path.exists(PBF_CACHE_PATH) and os.path.getsize(PBF_CACHE_PATH) > 50_000_000:
        print(f"Using cached PBF: {PBF_CACHE_PATH} ({os.path.getsize(PBF_CACHE_PATH)/(1024*1024):.1f} MB)")
        return
    print(f"Downloading Geofabrik Hungary PBF from {GEOFABRIK_URL}...")
    req = urllib.request.Request(GEOFABRIK_URL, headers={"User-Agent": "VitaSteps-OKT-Builder/1.0"})
    with urllib.request.urlopen(req) as resp, open(PBF_CACHE_PATH, "wb") as out:
        total = int(resp.headers.get("Content-Length", 0))
        downloaded = 0
        while True:
            chunk = resp.read(1024 * 512)
            if not chunk:
                break
            out.write(chunk)
            downloaded += len(chunk)
            if total > 0 and downloaded % (20 * 1024 * 1024) < 1024 * 512:
                print(f"  Downloaded {downloaded/(1024*1024):.1f} / {total/(1024*1024):.1f} MB...")
    print("PBF download complete.")


def main():
    if not os.path.exists(OKT_DATASET_PATH):
        print(f"ERROR: {OKT_DATASET_PATH} not found. Run build_okt_dataset.js first.", file=sys.stderr)
        sys.exit(1)

    with open(OKT_DATASET_PATH, "r", encoding="utf-8") as f:
        okt = json.load(f)

    okt_points = []
    for st in okt.get("stages", []):
        for pt in st.get("points", []):
            okt_points.append({
                "lat": pt["lat"],
                "lon": pt["lon"],
                "globalKm": pt["globalKm"],
                "stageNumber": st["stageNumber"]
            })

    print(f"Loaded {len(okt_points)} OKT polyline points across {len(okt['stages'])} stages.")
    grid, cell_deg = build_spatial_grid(okt_points, cell_deg=0.05)

    download_pbf_if_needed()

    print("Scanning Hungary OSM PBF for accommodations, water, shops, and transit stops...")
    handler = OktPoiHandler(grid, cell_deg)
    handler.apply_file(PBF_CACHE_PATH, locations=True)

    # Sort all lists by oktKm
    for lst in (handler.accommodations, handler.water, handler.shops, handler.transit_stops):
        lst.sort(key=lambda x: (x["oktKm"], x["distToTrailKm"]))

    # Deduplicate transit stops with identical name within 0.3 km on OKT
    dedup_transit = []
    seen_transit = {}
    for t in handler.transit_stops:
        key = t["name"].lower()
        if key in seen_transit and abs(t["oktKm"] - seen_transit[key]) < 0.3:
            continue
        seen_transit[key] = t["oktKm"]
        dedup_transit.append(t)

    output = {
        "generatedAt": okt.get("generatedAt"),
        "counts": {
            "accommodations": len(handler.accommodations),
            "water": len(handler.water),
            "shops": len(handler.shops),
            "transitStops": len(dedup_transit),
        },
        "accommodations": handler.accommodations,
        "water": handler.water,
        "shops": handler.shops,
        "transitStops": dedup_transit,
    }

    with open(POIS_OUTPUT_PATH, "w", encoding="utf-8") as f:
        json.dump(output, f, ensure_ascii=False, indent=2)

    print("DONE! POI extraction summary:")
    print(json.dumps(output["counts"], indent=2))
    print(f"Saved to {POIS_OUTPUT_PATH}")


if __name__ == "__main__":
    main()
