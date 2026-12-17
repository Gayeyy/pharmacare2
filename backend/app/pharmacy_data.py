"""
Yakındaki eczaneler — OpenStreetMap kataloğu (backend/data/pharmacies_istanbul.json).

GET /nearby-pharmacies bu modülü kullanır:
    - Yalnız scripts/build_pharmacy_catalog.py ile üretilen JSON dosyasından
      okur; canlı sorgu yoktur. Eski uydurma örnek kayıtlar kaldırılmıştır.
    - lat/lon verilirse Haversine formülüyle mesafe hesaplanır ve sonuçlar en
      yakından uzağa sıralanır.
    - query/district verilirse eczane adı, ilçe ve adres üzerinde filtre yapılır.
    - open_now yalnız açılış saati ayrıştırılabilen kayıtlarda true/false olur;
      ayrıştırılamayanlarda None ("bilinmiyor") döner. is_24h yalnız "24/7"
      kayıtlarında True'dur.
    - Nöbetçi etiketi KONULMAZ: "Bugünün nöbetçi listesi" bağlantısı (duty_list_url)
      İstanbul Eczacı Odası'nın sayfasını açar; atıf satırı zorunludur.
"""

import json
import logging
import math
import re
from datetime import datetime
from pathlib import Path

logger = logging.getLogger(__name__)

EARTH_RADIUS_KM = 6371.0

PHARMACY_PATH = Path(__file__).resolve().parent.parent / "data" / "pharmacies_istanbul.json"

ATTRIBUTION = "© OpenStreetMap katkıları, ODbL 1.0 — https://www.openstreetmap.org/copyright"
DUTY_LIST_URL = "https://www.istanbuleczaciodasi.org.tr/nobetci-eczane/"

# OSM kısa gün adları -> Python weekday (0 = Pazartesi)
_DAY_NAMES = {"mo": 0, "tu": 1, "we": 2, "th": 3, "fr": 4, "sa": 5, "su": 6}

# "Mo-Fr 09:00-19:00" ya da "09:00-19:00" biçimindeki tek kural
_RULE_RE = re.compile(
    r"^(?:(?P<days>[A-Za-z]{2}(?:-[A-Za-z]{2})?)\s+)?"
    r"(?P<start>\d{1,2}:\d{2})-(?P<end>\d{1,2}:\d{2})$"
)


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """İki nokta arasındaki büyük daire (kuş uçuşu) mesafesi, km cinsinden."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = p2 - p1
    dlam = math.radians(lon2 - lon1)
    a = (
        math.sin(dphi / 2) ** 2
        + math.cos(p1) * math.cos(p2) * math.sin(dlam / 2) ** 2
    )
    return 2 * EARTH_RADIUS_KM * math.asin(math.sqrt(a))


def _normalize(text: str) -> str:
    """Türkçe karakterleri sadeleştirip küçük harfe çevirir (arama için)."""
    return (
        text.replace("İ", "i")
        .replace("I", "i")
        .lower()
        .translate(str.maketrans("çğıöşü", "cgiosu"))
        .strip()
    )


def _to_minutes(hhmm: str) -> int | None:
    """"09:00" -> 540 dönüşümü; hatalı biçimde None döner."""
    try:
        hh, mm = hhmm.split(":")
        hour, minute = int(hh), int(mm)
        if hour > 24 or minute > 59:
            return None
        return hour * 60 + minute
    except (ValueError, AttributeError):
        return None


# ---------------------------------------------------------------------------
# Basit opening_hours ayrıştırıcısı
# ---------------------------------------------------------------------------
# Desteklenen biçimler (yeterli olan basit düzey):
#   "24/7"                       -> 7/24 açık
#   "Mo-Fr 09:00-19:00"          -> hafta içi
#   "Mo-Sa 09:00-19:00; Su 10:00-18:00"
#   "09:00-19:00"                -> gün belirtilmemiş, her gün aynı
# Gece yarısını aşan aralıklar ("22:00-02:00") desteklenir.
# Tanınmayan biçimlerde open_now=None döner ("bilinmiyor").

def _parse_days(days: str | None) -> set[int] | None:
    """"Mo-Fr" ya da "Sa" gibi gün bölümünü Python weekday kümesine çevirir."""
    if not days:
        return None  # gün belirtilmemiş: tüm günler
    days = days.strip().lower()
    if "-" in days:
        start_txt, end_txt = days.split("-", 1)
        start, end = _DAY_NAMES.get(start_txt), _DAY_NAMES.get(end_txt)
        if start is None or end is None:
            return set()
        result = set()
        day = start
        while True:
            result.add(day)
            if day == end:
                break
            day = (day + 1) % 7
        return result
    day = _DAY_NAMES.get(days)
    return {day} if day is not None else set()


def parse_opening_hours(opening_hours: str, now: datetime):
    """Basit opening_hours ayrıştırıcısı.

    Döndürür:
        (is_24h, open_now, hours_display, opens_at, closes_at)
            is_24h        : kayıt "24/7" ise True (yalnız bunun için)
            open_now      : True/False; ayrıştırılamadıysa None
            hours_display : bugüne düşen saat aralığı "09:00–19:00" | "7/24" | ""
            opens_at/closes_at : durum notu için saatler ("", bilinmiyorsa)
    """
    raw = (opening_hours or "").strip()
    if not raw:
        return (False, None, "", "", "")

    if raw in ("24/7", "24-7", "24 saat"):
        return (True, True, "7/24", "", "")

    now_min = now.hour * 60 + now.minute
    today_open: bool | None = None
    today_display = ""
    opens_at = closes_at = ""

    for rule in raw.split(";"):
        rule = rule.strip()
        if not rule:
            continue
        if rule in ("24/7", "24-7"):
            return (True, True, "7/24", "", "")
        match = _RULE_RE.match(rule)
        if not match:
            continue  # tanınmayan kural: göz ardı et
        days = _parse_days(match.group("days"))
        if days is not None and not days:
            continue  # gün adları tanınmadı
        start_min = _to_minutes(match.group("start"))
        end_min = _to_minutes(match.group("end"))
        if start_min is None or end_min is None:
            continue
        if days is not None and now.weekday() not in days:
            # Bugüne düşen kural yoksa saatler yine bilinmiyor sayılmaz:
            # bugün açık gün değil -> kapalı, ancak aralık gösterilmez.
            if today_open is None and today_display == "":
                today_open = False
            continue

        # Bugüne düşen ilk kuralı kullan
        crosses_midnight = end_min <= start_min
        if crosses_midnight:
            is_open = now_min >= start_min or now_min < end_min
        else:
            is_open = start_min <= now_min < end_min
        if not today_display:
            today_open = is_open
            today_display = f"{match.group('start')}–{match.group('end')}"
            opens_at, closes_at = match.group("start"), match.group("end")
        # Bugüne düşen birden çok kural varsa ilk kural temel alınır (basitlik)

    if today_display:
        return (False, today_open, today_display, opens_at, closes_at)
    if today_open is False:
        # Kurallar ayrıştırıldı ama bugüne düşen gün yok (ör. yalnız "Su ...")
        return (False, False, "", "", "")
    # Hiçbir kural tanınmadı
    return (False, None, "", "", "")


# ---------------------------------------------------------------------------
# Katalog yüklemesi
# ---------------------------------------------------------------------------

_PHARMACIES: list[dict] = []
_META: dict = {}


def _load_catalog() -> tuple[list[dict], dict]:
    """pharmacies_istanbul.json okur; yoksa/bozuksa boş liste döndürür."""
    if not PHARMACY_PATH.exists():
        logger.warning("pharmacies_istanbul.json bulunamadı: %s", PHARMACY_PATH)
        return [], {}
    try:
        raw = json.loads(PHARMACY_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        logger.warning("pharmacies_istanbul.json okunamadı: %s", exc)
        return [], {}
    meta = raw.get("meta") if isinstance(raw, dict) and isinstance(raw.get("meta"), dict) else {}
    records = raw.get("pharmacies") if isinstance(raw, dict) else None
    if not isinstance(records, list):
        return [], meta
    pharmacies = [r for r in records if isinstance(r, dict) and r.get("lat") and r.get("lon")]
    return pharmacies, meta


_PHARMACIES, _META = _load_catalog()


def reload_pharmacies() -> int:
    """Katalogu yeniden okur (sunucu çalışırken dosya güncellenirse)."""
    global _PHARMACIES, _META
    _PHARMACIES, _META = _load_catalog()
    return len(_PHARMACIES)


def catalog_count() -> int:
    return len(_PHARMACIES)


def catalog_meta() -> dict:
    """/health için eczane katalogu özeti (kayıt sayısı + üretim tarihi)."""
    return {
        "count": len(_PHARMACIES),
        "generated_at": str(_META.get("generated_at") or ""),
    }


# ---------------------------------------------------------------------------
# Eczane arama
# ---------------------------------------------------------------------------

def find_nearby_pharmacies(
    lat: float | None = None,
    lon: float | None = None,
    query: str | None = None,
    district: str | None = None,
    limit: int | None = None,
) -> dict:
    """
    Koordinat / sorguya göre eczane listesi döndürür (asla hata fırlatmaz).

    - lat/lon verilirse sonuç mesafeye göre sıralanır ve distance_km dolar.
    - Sorgu verilirse ad/ilçe/adres üzerinde arama yapılır.
    - open_now yalnız açılış saati ayrıştırılabilenlerde true/false, aksi
      hâlde None'dur ("Açılış saati bilinmiyor").
    """
    try:
        lat_f = float(lat) if lat is not None else None
        lon_f = float(lon) if lon is not None else None
    except (TypeError, ValueError):
        lat_f = lon_f = None
    if lat_f is not None and not (-90 <= lat_f <= 90):
        lat_f = None
    if lon_f is not None and not (-180 <= lon_f <= 180):
        lon_f = None
    has_coords = lat_f is not None and lon_f is not None

    needle = _normalize(query or district or "")

    try:
        limit_i = 20 if limit is None else max(1, min(int(limit), 50))
    except (TypeError, ValueError):
        limit_i = 20

    now = datetime.now()

    rows: list[dict] = []
    for p in _PHARMACIES:
        if needle:
            haystack = _normalize(
                f"{p.get('name') or ''} {p.get('district') or ''} {p.get('address') or ''}"
            )
            if needle not in haystack:
                continue

        is_24h, open_now, hours_display, opens_at, closes_at = parse_opening_hours(
            p.get("opening_hours") or "", now
        )
        if is_24h:
            status_note = "7/24 açık"
        elif open_now is True:
            status_note = f"Şu an açık · Kapanış {closes_at}"
        elif open_now is False and hours_display:
            status_note = f"Şu an kapalı · Açılış {opens_at}"
        elif open_now is False:
            status_note = "Bugün açık değil (kayıtlı saat yok)"
        else:
            status_note = "Açılış saati bilinmiyor"

        distance_km = None
        if has_coords:
            distance_km = round(_haversine_km(lat_f, lon_f, p["lat"], p["lon"]), 2)

        rows.append({
            "name": p.get("name") or "",
            "district": p.get("district") or "",
            "address": p.get("address") or "",
            "lat": p["lat"],
            "lon": p["lon"],
            "phone": p.get("phone") or "",
            "hours": hours_display,
            "is_24h": is_24h,
            "open_now": open_now,
            "status_note": status_note,
            "distance_km": distance_km,
        })

    if has_coords:
        rows.sort(key=lambda r: r["distance_km"] if r["distance_km"] is not None else 9999.0)
    elif needle:
        rows.sort(key=lambda r: (r["open_now"] is False, r["name"].lower()))
    else:
        rows.sort(key=lambda r: (r["open_now"] is False, r["name"].lower()))

    shown = rows[:limit_i]
    generated_at = str(_META.get("generated_at") or "")
    return {
        "count": len(shown),
        # Eşleşen toplam kayıt: arayüz "İlk 20 / N" ve "Daha fazla göster"
        # için kullanır — liste sessizce bitmez.
        "total": len(rows),
        "pharmacies": shown,
        "source": "openstreetmap",
        "attribution": ATTRIBUTION,
        "duty_list_url": DUTY_LIST_URL,
        "generated_at": generated_at,
    }
