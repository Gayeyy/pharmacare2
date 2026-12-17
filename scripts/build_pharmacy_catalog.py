# -*- coding: utf-8 -*-
"""
build_pharmacy_catalog.py — OpenStreetMap'ten İstanbul'daki eczaneleri çeker
ve backend/data/pharmacies_istanbul.json üretir.

Sorgu (doğrulanmış, 5.048 kayıt):
    [out:json][timeout:180];
    area["ISO3166-2"="TR-34"]->.a;
    nwr["amenity"="pharmacy"](area.a);
    out center;

Not: `out body` yerine `out center` kullanılır — node olmayan (yol/alan
olarak çizilmiş) eczanelerin de lat/lon'u gelsin diye; kayıt sayısı değişmez.

Kibarlık kuralı: Overpass'a en fazla 5 istek atılır. Yansılar kararsız
olabildiği için sırasıyla şu uçlar denenir:
    1. https://ovp.dresel.systems/api/interpreter
    2. https://overpass-api.de/api/interpreter
    3. https://overpass.kumi.systems/api/interpreter

Çıktı şeması (docs/api-contract.md ile birebir):
    {
      "meta": {"source", "license", "attribution", "generated_at", "count"},
      "pharmacies": [{"osm_id", "name", "phone", "street", "housenumber",
                      "district", "lat", "lon", "opening_hours",
                      "dispensing", "wheelchair", "address"}]
    }

Kullanım (proje kökünden):
    backend/.venv/bin/python scripts/build_pharmacy_catalog.py
"""

import datetime as _dt
import json
import sys
import tempfile
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parent.parent
BACKEND_DATA = ROOT / "backend" / "data"
OUTPUT_PATH = BACKEND_DATA / "pharmacies_istanbul.json"

QUERY = (
    "[out:json][timeout:180];"
    'area["ISO3166-2"="TR-34"]->.a;'
    'nwr["amenity"="pharmacy"](area.a);'
    "out center;"
)

MIRRORS = [
    "https://ovp.dresel.systems/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
MAX_REQUESTS = 5  # kibarlık üst sınırı: toplam deneme sayısı
REQUEST_TIMEOUT = 200.0

ATTRIBUTION = "© OpenStreetMap katkıları, ODbL 1.0 — https://www.openstreetmap.org/copyright"


def _tag(tags: dict, *keys: str):
    """Etiket sözlüğünden ilk dolu değeri döndürür; hiçbiri yoksa None."""
    for key in keys:
        value = tags.get(key)
        if value is not None and str(value).strip() != "":
            return str(value).strip()
    return None


def _truthy_tag(value) -> bool | None:
    """yes/no etiketini bool'a çevirir; yoksa None."""
    if value is None:
        return None
    lowered = value.lower()
    if lowered in ("yes", "true", "1"):
        return True
    if lowered in ("no", "false", "0"):
        return False
    return None


def fetch_elements(tmp_dir: Path) -> tuple[list, str]:
    """Overpass'tan öğeleri çeker; (elements, kullanılan_uç) döndürür.

    En fazla MAX_REQUESTS deneme yapılır; 403/429 gibi engel yanıtlarında
    zorlanmaz, sıradaki yansıya geçilir.
    """
    raw_path = tmp_dir / "overpass_response.json"
    attempts = 0
    last_error = ""
    for mirror in MIRRORS:
        if attempts >= MAX_REQUESTS:
            break
        attempts += 1
        try:
            with httpx.Client(timeout=REQUEST_TIMEOUT, follow_redirects=True) as client:
                response = client.post(mirror, data={"data": QUERY})
                if response.status_code in (429, 403, 504):
                    last_error = f"{mirror} -> HTTP {response.status_code}"
                    continue  # zorlama yok, sıradaki yansı
                response.raise_for_status()
                raw_path.write_bytes(response.content)
                data = response.json()
                elements = data.get("elements") or []
                if not elements:
                    last_error = f"{mirror} -> boş yanıt"
                    continue
                return elements, mirror
        except (httpx.HTTPError, ValueError) as exc:
            last_error = f"{mirror} -> {exc.__class__.__name__}: {exc}"
            continue
    raise RuntimeError(
        f"Overpass'a {attempts} istekle ulaşılamadı. Son hata: {last_error}"
    )


def convert_element(element: dict) -> dict | None:
    """Overpass öğesini sözleşme şemasına çevirir; konumu yoksa None."""
    tags = element.get("tags") or {}

    lat = element.get("lat", element.get("center", {}).get("lat"))
    lon = element.get("lon", element.get("center", {}).get("lon"))
    if lat is None or lon is None:
        return None

    name = _tag(tags, "name") or ""
    phone = _tag(tags, "phone", "contact:phone") or ""
    street = _tag(tags, "addr:street") or ""
    housenumber = _tag(tags, "addr:housenumber") or ""
    district = (
        _tag(tags, "addr:district", "addr:suburb", "addr:neighbourhood") or ""
    )
    opening_hours = _tag(tags, "opening_hours") or ""

    dispensing = _truthy_tag(_tag(tags, "dispensing"))
    wheelchair_raw = _tag(tags, "wheelchair")
    wheelchair = wheelchair_raw if wheelchair_raw in ("yes", "no", "limited") else None

    # Tek satırlık birleşik adres: cadde + no + ilçe (olanlar birleştirilir)
    address_parts = []
    if street:
        address_parts.append(street)
    if housenumber:
        address_parts.append(f"No: {housenumber}")
    if district:
        address_parts.append(district)
    address = ", ".join(address_parts)

    osm_id = element.get("id")
    return {
        "osm_id": int(osm_id) if isinstance(osm_id, int) else osm_id,
        "name": name,
        "phone": phone,
        "street": street,
        "housenumber": housenumber,
        "district": district,
        "lat": float(lat),
        "lon": float(lon),
        "opening_hours": opening_hours,
        "dispensing": dispensing,
        "wheelchair": wheelchair,
        "address": address,
    }


def main() -> int:
    print("[1/3] Overpass API'ye istek gönderiliyor (en fazla 5 deneme)...")
    tmp_dir = Path(tempfile.mkdtemp(prefix="pharmacare_overpass_"))
    try:
        elements, used_mirror = fetch_elements(tmp_dir)
        print(f"      kullanılan uç : {used_mirror}")
        print(f"      dönen öğe     : {len(elements)}")

        print("[2/3] Öğeler sözleşme şemasına çevriliyor...")
        pharmacies: list[dict] = []
        skipped = 0
        seen_ids: set = set()
        for element in elements:
            record = convert_element(element)
            if record is None:
                skipped += 1
                continue
            if record["osm_id"] in seen_ids:
                continue  # aynı öğe iki kez gelirse tek kayıt tut
            seen_ids.add(record["osm_id"])
            pharmacies.append(record)
        if skipped:
            print(f"      konumsuz (atlanan) öğe: {skipped}")
    finally:
        for leftover in tmp_dir.glob("*"):
            leftover.unlink(missing_ok=True)
        if tmp_dir.exists():
            tmp_dir.rmdir()

    payload = {
        "meta": {
            "source": "OpenStreetMap (Overpass API)",
            "license": "ODbL 1.0",
            "attribution": ATTRIBUTION,
            "generated_at": _dt.date.today().isoformat(),
            "count": len(pharmacies),
        },
        "pharmacies": pharmacies,
    }

    print("[3/3] JSON yazılıyor...")
    BACKEND_DATA.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(
        json.dumps(payload, ensure_ascii=False), encoding="utf-8"
    )

    # --- Rapor: kayıt sayısı + doluluk oranları -----------------------------
    total = len(pharmacies)

    def rate(field: str) -> float:
        filled = sum(1 for p in pharmacies if p.get(field))
        return (100.0 * filled / total) if total else 0.0

    print()
    print("=== ÖZET ===")
    print(f"Çıktı            : {OUTPUT_PATH} ({OUTPUT_PATH.stat().st_size / 1024:.0f} KB)")
    print(f"Kayıt sayısı     : {total}")
    print(f"Doluluk — ad     : %{rate('name'):.1f}")
    print(f"Doluluk — telefon: %{rate('phone'):.1f}")
    print(f"Doluluk — adres  : %{rate('address'):.1f}")
    print(f"Doluluk — ilçe   : %{rate('district'):.1f}")
    print(f"Doluluk — saat   : %{rate('opening_hours'):.1f}")
    if pharmacies:
        print(f"İlk kayıt        : {json.dumps(pharmacies[0], ensure_ascii=False)[:220]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
