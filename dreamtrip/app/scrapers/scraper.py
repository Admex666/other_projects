# from selenium import webdriver
import json
import time
import math
import requests
try:
    from curl_cffi import requests as c_requests
except ImportError:
    c_requests = None


def _http_get(url: str, **kwargs):
    """HTTP GET with curl_cffi Chrome TLS impersonation and requests fallback."""
    if c_requests is not None:
        return c_requests.get(url, impersonate="chrome", **kwargs)
    return requests.get(url, **kwargs)


def _http_post(url: str, **kwargs):
    """HTTP POST with curl_cffi Chrome TLS impersonation and requests fallback."""
    if c_requests is not None:
        return c_requests.post(url, impersonate="chrome", **kwargs)
    return requests.post(url, **kwargs)
import pandas as pd
from datetime import datetime, timedelta
from typing import Optional, List, Callable
from itertools import product

def get_kiwi_tokens(headless: bool = False) -> dict:
    """
    Kiwi.com tokenek (mockolt) megszerzése - Selenium NÉLKÜL.
    A modern API nem igényel szigorú token ellenőrzést, így a böngészős megoldás
    kiváltható egy egyszerű visszatéréssel. Ez drasztikusan csökkenti a memóriahasználatot.
    """
    print("[INFO] Tokenek optimalizált megszerzése (No-Selenium)...")
    return {
        "umbrella_token": None,
        "visitor_id": None,
        "rand_id": None
    }

from datetime import timedelta

def _perform_single_search(
    origin_id: str,
    dest_id: str,
    tokens: dict,
    date_from: Optional[str],
    date_to: Optional[str],
    adults: int,
    children: int,
    infants: int,
    limit: int,
    currency: str,
    locale: str,
    max_stopovers: Optional[int],
    direct_flights_only: bool,
    debug: bool
) -> List[dict]:
    """Belső segédfüggvény egyetlen API hívás végrehajtásához."""
    
    # GraphQL query - ONE WAY verzió
    graphql_payload = {
        "query": """
        query SearchOneWayItinerariesQuery(
          $search: SearchOnewayInput
          $filter: ItinerariesFilterInput
          $options: ItinerariesOptionsInput
        ) {
          onewayItineraries(search: $search, filter: $filter, options: $options) {
            __typename
            ... on Itineraries {
              metadata {
                itinerariesCount
              }
              itineraries {
                __typename
                ... on ItineraryOneWay {
                  id
                  shareId
                  price {
                    amount
                  }
                  priceEur {
                    amount
                  }
                  provider {
                    name
                    code
                  }
                  sector {
                    id
                    duration
                    sectorSegments {
                      segment {
                        id
                        source {
                          localTime
                          utcTimeIso
                          station {
                            code
                            name
                            city {
                              name
                            }
                            country {
                              code
                            }
                          }
                        }
                        destination {
                          localTime
                          utcTimeIso
                          station {
                            code
                            name
                            city {
                              name
                            }
                            country {
                              code
                            }
                          }
                        }
                        carrier {
                          name
                          code
                        }
                        operatingCarrier {
                          name
                          code
                        }
                        duration
                        code
                      }
                      layover {
                        duration
                      }
                    }
                  }
                  bookingOptions {
                    edges {
                      node {
                        bookingUrl
                        price {
                          amount
                        }
                      }
                    }
                  }
                }
              }
            }
            ... on AppError {
              error: message
            }
          }
        }
        """,
        "variables": {
            "search": {
                "itinerary": {
                    "source": {"ids": [origin_id]},
                    "destination": {"ids": [dest_id]}
                },
                "passengers": {
                    "adults": adults,
                    "children": children,
                    "infants": infants
                }
            },
            "filter": {
                "transportTypes": ["FLIGHT"],
                "limit": limit
            },
            "options": {
                "currency": currency,
                "locale": locale,
                "market": locale,
                "partner": "skypicker"
            }
        }
    }
    
    # Dátumok hozzáadása
    if date_from or date_to:
        departure_date = {}
        if date_from:
            departure_date["start"] = f"{date_from}T00:00:00"
        if date_to:
            departure_date["end"] = f"{date_to}T23:59:59"
        graphql_payload["variables"]["search"]["itinerary"]["outboundDepartureDate"] = departure_date
        if debug:
            print(f"[DEBUG] Dátum intervallum: {departure_date}")
    
    # Átszállások szűrése
    if direct_flights_only:
        graphql_payload["variables"]["filter"]["maxStopsCount"] = 0
    elif max_stopovers is not None:
        graphql_payload["variables"]["filter"]["maxStopsCount"] = max_stopovers
    
    if debug:
        print(f"[DEBUG] Request payload: {json.dumps(graphql_payload['variables'], indent=2, ensure_ascii=False)}")
    
    # API hívás
    headers = {
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    }
    
    if tokens.get("umbrella_token"):
        headers["kw-umbrella-token"] = tokens["umbrella_token"]
    if tokens.get("visitor_id"):
        headers["kw-skypicker-visitor-uniqid"] = tokens["visitor_id"]
    if tokens.get("rand_id"):
        headers["kw-x-rand-id"] = tokens["rand_id"]
    
    try:
        response = _http_post(
            "https://api.skypicker.com/umbrella/v2/graphql?featureName=SearchOneWayItinerariesQuery",
            json=graphql_payload,
            headers=headers,
            timeout=30
        )
        
        if debug:
            print(f"[DEBUG] Response status: {response.status_code}")
        
        if response.status_code != 200:
            print(f"[ERROR] GraphQL API HTTP {response.status_code}: {response.text[:200]}")
            return []
        
        data = response.json()
        
        if "errors" in data:
            print("[ERROR] GraphQL hibák:")
            for error in data["errors"]:
                print(f"  - {error['message']}")
            return []
        
        if not data.get("data") or not data["data"].get("onewayItineraries"):
            print("[ERROR] Nem érkezett adat")
            return []
        
        result = data["data"]["onewayItineraries"]
        
        if result["__typename"] != "Itineraries":
            print(f"[ERROR] Hiba: {result.get('error', 'Ismeretlen hiba')}")
            return []
        
        return result.get("itineraries", [])
        
    except Exception as e:
        print(f"[ERROR] Hiba a kérés során: {e}")
        return []

def search_one_way_flights(
    origin: str,
    destination: str,
    tokens: dict,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    adults: int = 1,
    children: int = 0,
    infants: int = 0,
    limit: int = 100,
    currency: str = "huf",
    locale: str = "hu",
    max_stopovers: Optional[int] = None,
    direct_flights_only: bool = False,
    debug: bool = False,
    progress_callback: Optional[Callable[[int], None]] = None,
    split_chunks: bool = False
) -> pd.DataFrame:
    """
    Kiwi.com egyirányú járatok keresése.
    """
    print(f"[INFO] Egyirányú járatok: {origin} -> {destination}", end="")
    if date_from and date_to:
        print(f" ({date_from} - {date_to})")
    else:
        print(" (anytime)")
    
    # City ID formázás
    if ":" not in origin:
        if "-" in origin:
            origin_id = f"City:{origin.replace('-', '_')}"
        else:
            origin_id = f"City:{origin.lower()}"
    else:
        origin_id = origin
        
    if ":" not in destination:
        if "-" in destination:
            dest_id = f"City:{destination.replace('-', '_')}"
        else:
            dest_id = f"City:{destination.lower()}"
    else:
        dest_id = destination
    
    # Dátum logika és intelligens sávos darabolás (Kiwi GraphQL 50-es korlát feloldása)
    search_intervals = []
    
    if date_from and date_to:
        start = datetime.strptime(date_from, "%Y-%m-%d")
        end = datetime.strptime(date_to, "%Y-%m-%d")
        total_days = (end - start).days + 1
        
        # Ha a kért limit > 50 és az időablak legalább 8 napos, automatikusan párhuzamos sávokra bontjuk
        if (limit > 50 or split_chunks) and total_days >= 8:
            num_chunks = min(3, max(2, math.ceil(limit / 50)))
            days_per_chunk = math.ceil(total_days / num_chunks)
            print(f"[INFO] Nagy időintervallum ({total_days} nap, cél: {limit} járat) -> {num_chunks} sávos párhuzamos lekérdezés")
            
            curr = start
            for _ in range(num_chunks):
                chunk_end = min(curr + timedelta(days=days_per_chunk - 1), end)
                search_intervals.append({
                    "from": curr.strftime("%Y-%m-%d"),
                    "to": chunk_end.strftime("%Y-%m-%d"),
                    "limit": 50
                })
                curr = chunk_end + timedelta(days=1)
                if curr > end:
                    break
        else:
            search_intervals.append({
                "from": date_from,
                "to": date_to,
                "limit": min(50, limit)
            })
    else:
        search_intervals.append({
            "from": date_from,
            "to": date_to,
            "limit": min(50, limit)
        })

    all_itineraries = []
    total_intervals = len(search_intervals)
    
    if total_intervals > 1:
        # Párhuzamos végrehajtás a gyorsaságért
        from concurrent.futures import ThreadPoolExecutor
        def fetch_chunk(interval):
            return _perform_single_search(
                origin_id=origin_id,
                dest_id=dest_id,
                tokens=tokens,
                date_from=interval['from'],
                date_to=interval['to'],
                adults=adults,
                children=children,
                infants=infants,
                limit=interval['limit'],
                currency=currency,
                locale=locale,
                max_stopovers=max_stopovers,
                direct_flights_only=direct_flights_only,
                debug=debug
            )
        
        with ThreadPoolExecutor(max_workers=total_intervals) as executor:
            chunk_results = list(executor.map(fetch_chunk, search_intervals))
        
        seen_ids = set()
        for chunk in chunk_results:
            for item in chunk:
                item_id = item.get('id')
                if item_id and item_id not in seen_ids:
                    seen_ids.add(item_id)
                    all_itineraries.append(item)
                elif not item_id:
                    all_itineraries.append(item)
    else:
        for idx, interval in enumerate(search_intervals):
            if progress_callback:
                percent = int((idx / total_intervals) * 100)
                progress_callback(percent)

            itineraries = _perform_single_search(
                origin_id=origin_id,
                dest_id=dest_id,
                tokens=tokens,
                date_from=interval['from'],
                date_to=interval['to'],
                adults=adults,
                children=children,
                infants=infants,
                limit=interval['limit'],
                currency=currency,
                locale=locale,
                max_stopovers=max_stopovers,
                direct_flights_only=direct_flights_only,
                debug=debug
            )
            all_itineraries.extend(itineraries)
        
    print(f"[INFO] Összesen {len(all_itineraries)} járat találva ({total_intervals} sávban)\n")

    # DataFrame építése
    flights_data = []
    
    for flight in all_itineraries:
        if flight["__typename"] != "ItineraryOneWay":
            continue
        
        # Alapadatok
        price = float(flight["price"]["amount"])
        price_eur = float(flight["priceEur"]["amount"])
        
        # Sector (útvonal)
        sector = flight["sector"]
        segments = sector["sectorSegments"]
        first_seg = segments[0]["segment"]
        last_seg = segments[-1]["segment"]
        
        dep_airport = first_seg["source"]["station"]["code"]
        dep_city = first_seg["source"]["station"]["city"]["name"]
        dep_time = first_seg["source"]["localTime"]
        dep_utc = first_seg["source"]["utcTimeIso"]
        
        arr_airport = last_seg["destination"]["station"]["code"]
        arr_city = last_seg["destination"]["station"]["city"]["name"]
        arr_time = last_seg["destination"]["localTime"]
        arr_utc = last_seg["destination"]["utcTimeIso"]
        
        duration_hours = sector["duration"] / 3600
        stops = len(segments) - 1
        
        # Légitársaságok
        carriers = list(set([seg["segment"]["carrier"]["name"] for seg in segments]))
        carrier_codes = list(set([seg["segment"]["carrier"]["code"] for seg in segments]))
        
        # Booking URL
        booking_url = None
        if flight.get("bookingOptions") and flight["bookingOptions"]["edges"]:
            booking_url = flight["bookingOptions"]["edges"][0]["node"].get("bookingUrl")
        
        flights_data.append({
            "id": flight["id"],
            "origin": origin,
            "destination": destination,
            "dep_city": dep_city,
            "dep_airport": dep_airport,
            "dep_time": dep_time,
            "dep_utc": dep_utc,
            "arr_city": arr_city,
            "arr_airport": arr_airport,
            "arr_time": arr_time,
            "arr_utc": arr_utc,
            "duration_h": round(duration_hours, 1),
            "stops": stops,
            "carriers": ", ".join(carriers),
            "carrier_codes": ", ".join(carrier_codes),
            "price_huf": price,
            "price_eur": price_eur,
            "provider": flight["provider"]["name"],
            "booking_url": booking_url
        })
    
    df = pd.DataFrame(flights_data)
    
    if not df.empty:
        # Dátum oszlopok konvertálása
        df["dep_time"] = pd.to_datetime(df["dep_time"])
        df["arr_time"] = pd.to_datetime(df["arr_time"])
        df["dep_utc"] = pd.to_datetime(df["dep_utc"])
        df["arr_utc"] = pd.to_datetime(df["arr_utc"])
        
        # Dublikátumok szűrése (ha lenne átfedés)
        df = df.drop_duplicates(subset=["id"])
        
        # Rendezés ár szerint
        df = df.sort_values("price_huf").reset_index(drop=True)
    
    return df

def create_return_combinations(
    outbound_df: pd.DataFrame,
    inbound_df: pd.DataFrame,
    min_stay_days: int = 2,
    max_stay_days: Optional[int] = None
) -> pd.DataFrame:
    """
    Oda-vissza kombinációk generálása két egyirányú DataFrame-ből.
    
    Args:
        outbound_df: Oda járatok DataFrame
        inbound_df: Vissza járatok DataFrame
        min_stay_days: Min tartózkodás napokban
        max_stay_days: Max tartózkodás napokban (None = korlátlan)
        
    Returns:
        DataFrame a visszajárat kombinációkkal
    """
    print(f"\n[INFO] Kombinációk generálása...")
    print(f"   Oda járatok: {len(outbound_df)}")
    print(f"   Vissza járatok: {len(inbound_df)}")
    
    combinations = []
    
    for _, out_flight in outbound_df.iterrows():
        for _, in_flight in inbound_df.iterrows():
            out_dep_dt = pd.to_datetime(out_flight["dep_time"])
            in_dep_dt = pd.to_datetime(in_flight["dep_time"])
            
            # Pontos naptári éjszakák száma (pl. 10.12 - 10.14 = 2 éjszaka)
            stay_days = (in_dep_dt.date() - out_dep_dt.date()).days
            
            if stay_days < min_stay_days:
                continue
            
            if max_stay_days and stay_days > max_stay_days:
                continue
            
            total_price_huf = out_flight["price_huf"] + in_flight["price_huf"]
            total_price_eur = out_flight["price_eur"] + in_flight["price_eur"]
            
            combinations.append({
                # Outbound
                "out_id": out_flight["id"],
                "out_dep_city": out_flight["dep_city"],
                "out_dep_airport": out_flight["dep_airport"],
                "out_dep_time": out_flight["dep_time"],
                "out_arr_city": out_flight["arr_city"],
                "out_arr_airport": out_flight["arr_airport"],
                "out_arr_time": out_flight["arr_time"],
                "out_duration_h": out_flight["duration_h"],
                "out_stops": out_flight["stops"],
                "out_carriers": out_flight["carriers"],
                "out_carrier_codes": out_flight.get("carrier_codes", ""),
                "out_airline": out_flight["carriers"],
                "out_price_huf": out_flight["price_huf"],
                "out_booking_url": out_flight["booking_url"],
                
                # Inbound
                "in_id": in_flight["id"],
                "in_dep_city": in_flight["dep_city"],
                "in_dep_airport": in_flight["dep_airport"],
                "in_dep_time": in_flight["dep_time"],
                "in_arr_city": in_flight["arr_city"],
                "in_arr_airport": in_flight["arr_airport"],
                "in_arr_time": in_flight["arr_time"],
                "in_duration_h": in_flight["duration_h"],
                "in_stops": in_flight["stops"],
                "in_carriers": in_flight["carriers"],
                "in_carrier_codes": in_flight.get("carrier_codes", ""),
                "in_airline": in_flight["carriers"],
                "in_price_huf": in_flight["price_huf"],
                "in_booking_url": in_flight["booking_url"],
                
                # Összesített
                "stay_days": stay_days,
                "exact_stay_nights": stay_days,
                "total_price_huf": total_price_huf,
                "total_price_eur": total_price_eur,
                "total_stops": out_flight["stops"] + in_flight["stops"]
            })
    
    df = pd.DataFrame(combinations)
    
    if not df.empty:
        df = df.sort_values("total_price_huf").reset_index(drop=True)
        print(f"[INFO] {len(df)} érvényes kombináció\n")
    else:
        print("[INFO] Nincs érvényes kombináció\n")
    
    return df

_CITY_ID_CACHE: dict = {}

def get_city_id_api(city_name: str) -> Optional[str]:
    """Kiwi API használata város / reptér ID lekéréséhez."""
    if not city_name or not city_name.strip():
        return None
    
    clean = city_name.strip()
    cache_key = clean.lower()
    if cache_key in _CITY_ID_CACHE:
        return _CITY_ID_CACHE[cache_key]
    # 1. Ha van zárójelben IATA kód (pl. 'Budapest (BUD)'), azt használjuk fel kereséshez
    import re
    match = re.search(r'\(([A-Z]{3})\)', clean)
    term = match.group(1) if match else clean
    HU_CITY_ALIASES = {
        "varsó": "Warsaw",
        "warso": "Warsaw",
        "krakkó": "Krakow",
        "krakow": "Krakow",
        "milánó": "Milan",
        "milan": "Milan",
        "bécs": "Vienna",
        "róma": "Rome",
        "párizs": "Paris",
        "london": "London",
        "málta": "Malta",
        "valletta": "Valletta",
        "barcelona": "Barcelona",
        "budapest": "Budapest",
        "tokió": "Tokyo",
        "tokyo": "Tokyo",
        "debrecen": "Debrecen",
        "pozsony": "Bratislava",
        "prága": "Prague",
        "funchal": "Funchal",
        "madeira": "Funchal",
        "lisszabon": "Lisbon",
        "athén": "Athens",
        "szantorini": "Santorini",
        "szófia": "Sofia",
        "bukarest": "Bucharest",
        "belgrád": "Belgrade",
        "szarajevó": "Sarajevo",
        "páfosz": "Paphos",
        "larnaca": "Larnaca"
    }

    clean_lower = clean.lower()
    for hu_name, en_name in HU_CITY_ALIASES.items():
        if hu_name in clean_lower:
            term = en_name
            break

    url = f"https://api.skypicker.com/locations?term={requests.utils.quote(term)}&limit=10"
    try:
        response = _http_get(url, timeout=10)
        if response.status_code != 200:
            print(f"[ERROR] Városkeresés HTTP {response.status_code} ({city_name})")
            return None
        data = response.json().get('locations', [])
        # 1. Elsődlegesen város szintű azonosítót keresünk (e.g. 'budapest_hu')
        for loc in data:
            if loc.get('type') == 'city':
                _CITY_ID_CACHE[cache_key] = loc.get('id')
                return _CITY_ID_CACHE[cache_key]
        # 2. Ha csak repülőtér van, de van szülő városa
        for loc in data:
            if loc.get('type') == 'airport' and loc.get('city'):
                _CITY_ID_CACHE[cache_key] = loc.get('city', {}).get('id')
                return _CITY_ID_CACHE[cache_key]
        # 3. Fallback bármelyik reptér/város ID-ra
        for loc in data:
            if loc.get('type') in ['city', 'airport']:
                _CITY_ID_CACHE[cache_key] = loc.get('id')
                return _CITY_ID_CACHE[cache_key]
    except Exception as e:
        print(f"[ERROR] API hiba a városkeresésnél ({city_name}): {e}")
    return None

def search_flights_by_city_name_v2(
    origin_name: str,
    destination_name: str,
    tokens: dict,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    adults: int = 1,
    children: int = 0,
    infants: int = 0,
    limit: int = 100,
    currency: str = "huf",
    locale: str = "hu",
    max_stopovers: Optional[int] = None,
    direct_flights_only: bool = False,
    headless: bool = True,
    debug: bool = False,
    progress_callback: Optional[Callable[[int], None]] = None,
    split_chunks: bool = False
) -> pd.DataFrame:
    """
    Járatok keresése város nevek alapján - JAVÍTOTT VERZIÓ.
    """
    origin_city_id = get_city_id_api(origin_name)
    if not origin_city_id:
        print(f"[ERROR] Nem sikerült megszerezni az origin ID-t: {origin_name}")
        return pd.DataFrame()
    
    dest_city_id = get_city_id_api(destination_name)
    if not dest_city_id:
        print(f"[ERROR] Nem sikerült megszerezni a destination ID-t: {destination_name}")
        return pd.DataFrame()
    
    if not origin_city_id or not dest_city_id:
        print(f"[ERROR] Nem sikerült megszerezni a City ID-kat")
        return pd.DataFrame()
    
    # 3. Keresés a helyes City ID-kkel
    return search_one_way_flights(
        origin=origin_city_id,
        destination=dest_city_id,
        tokens=tokens,
        date_from=date_from,
        date_to=date_to,
        adults=adults,
        children=children,
        infants=infants,
        limit=limit,
        currency=currency,
        locale=locale,
        max_stopovers=max_stopovers,
        direct_flights_only=direct_flights_only,
        debug=debug,
        progress_callback=progress_callback,
        split_chunks=split_chunks
    )
