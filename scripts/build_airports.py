#!/usr/bin/env python3
import csv
import datetime as dt
import hashlib
import io
import json
import math
import re
import urllib.request
from pathlib import Path

SOURCE_URL = (
    "https://raw.githubusercontent.com/"
    "davidmegginson/ourairports-data/main/airports.csv"
)
USER_AGENT = "SkyDelta-airport-index/1.0"

TYPE_PRIORITY = {
    "large_airport": 5,
    "medium_airport": 4,
    "small_airport": 3,
    "seaplane_base": 2,
    "heliport": 1,
    "balloonport": 0,
}

def number_or_none(value):
    if value is None or str(value).strip() == "":
        return None
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    return result if math.isfinite(result) else None

def main():
    request = urllib.request.Request(
        SOURCE_URL,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "text/csv",
        },
    )

    with urllib.request.urlopen(request, timeout=90) as response:
        raw = response.read()

    text = raw.decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(text))

    by_icao = {}

    for row in reader:
        icao = (row.get("icao_code") or "").strip().upper()
        airport_type = (row.get("type") or "").strip().lower()

        if not re.fullmatch(r"[A-Z0-9]{4}", icao):
            continue
        if airport_type == "closed":
            continue

        lat = number_or_none(row.get("latitude_deg"))
        lon = number_or_none(row.get("longitude_deg"))

        if lat is None or lon is None:
            continue
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            continue

        airport = {
            "icao": icao,
            "name": (row.get("name") or "").strip(),
            "city": (row.get("municipality") or "").strip(),
            "country": (row.get("iso_country") or "").strip(),
            "type": airport_type,
            "lat": lat,
            "lon": lon,
            "elevationFt": number_or_none(row.get("elevation_ft")),
        }

        existing = by_icao.get(icao)
        if (
            existing is None
            or TYPE_PRIORITY.get(airport_type, -1)
            > TYPE_PRIORITY.get(existing["type"], -1)
        ):
            by_icao[icao] = airport

    airports = sorted(by_icao.values(), key=lambda item: item["icao"])
    generated_at = dt.datetime.now(dt.timezone.utc).isoformat()

    payload = {
        "schemaVersion": 1,
        "source": "OurAirports airports.csv",
        "sourceUrl": SOURCE_URL,
        "generatedAt": generated_at,
        "sourceSha256": hashlib.sha256(raw).hexdigest(),
        "disclaimer": (
            "Airport coordinates are not guaranteed accurate and are not "
            "for navigation or operational use."
        ),
        "airports": airports,
    }

    repo_root = Path(__file__).resolve().parents[1]
    output = repo_root / "data" / "airports.json"
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    print(f"Wrote {len(airports)} ICAO airports to {output}")
    print(f"Index generated at {generated_at}")
    print(f"Source SHA-256: {payload['sourceSha256']}")

if __name__ == "__main__":
    main()
