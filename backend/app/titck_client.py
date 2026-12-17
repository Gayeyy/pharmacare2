"""
PharmaCare canlı TİTCK prospektüs istemcisi.

TİTCK "İnsanlı Tıbbi Ürünler KÜB-KT Sorgulama" portalından canlı arama yapar
(yalnız yerel kataloglarda bulunamayan ya da ayrıntısı istenen ilaçlar için).

Doğrulanmış yöntem:
    1. GET https://www.titck.gov.tr/kubkt  -> sayfa içi _token
    2. POST https://www.titck.gov.tr/getkubktviewdatatable (DataTables sunucu
       tarafı): _token, draw, start, length, search[value] ve
       columns[i][data] = name, element, firmName, confirmationDateKub,
       confirmationDateKt, documentPathKub, documentPathKt alanları gönderilir.
       Form ve istek başlıkları portal sayfasındaki tablonun gönderdiğiyla
       birebir aynı olmalıdır (sıralama 4. sütuna göre azalan; son iki sütun
       sıralanamaz; X-Requested-With başlığı). Aksi hâlde portal HTTP 500
       döndürür.
    3. Yanıt JSON: recordsFiltered + data[]. PDF bağlantıları documentPathKub
       / documentPathKt alanlarında HTML <a href="..."> olarak gelir; buradan
       ayrıştırılır.

Kibarlık kuralları (tasarım belgesi 6.1):
    - İstemci (IP) başına dakikada en fazla 2 istek.
    - Aynı sorgu 24 saat önbelleklenir (backend/data/titck_cache.json).
    - Hata durumunda belirteç yenilenerek tek yeniden deneme.
    - Ulaşılamazsa sözleşmedeki "unavailable" yanıtı döner; zorlanmaz.

Kullanıcının User-Agent'ı proje adını taşır.
"""

import json
import logging
import re
import threading
import time
from pathlib import Path
from urllib.parse import urljoin

import httpx

from .drug_data import normalize_name

logger = logging.getLogger(__name__)

BASE_URL = "https://www.titck.gov.tr"
PAGE_PATH = "/kubkt"
SEARCH_PATH = "/getkubktviewdatatable"

USER_AGENT = "PharmaCare-BitirmeProjesi/1.0 (PharmaCare ilac takip asistani; canli prospektus aramasi)"
REQUEST_TIMEOUT = 30.0

RATE_LIMIT_MAX = 2          # istemci başına
RATE_WINDOW_SECONDS = 60.0  # dakika başına
CACHE_TTL_SECONDS = 24 * 60 * 60.0
CACHE_PATH = Path(__file__).resolve().parent.parent / "data" / "titck_cache.json"

COLUMN_FIELDS = [
    "name",
    "element",
    "firmName",
    "confirmationDateKub",
    "confirmationDateKt",
    "documentPathKub",
    "documentPathKt",
]
# Portal sayfasındaki tablo ayarları: "order": [[4, "desc"]] ve
# "columnDefs": [{ "orderable": false, "targets": [5, 6] }]
ORDER_COLUMN = 4
NON_ORDERABLE_COLUMNS = frozenset({5, 6})
PAGE_SIZE = 10

# Sayfanın kendi AJAX isteğinin başlıkları (içerik türünü httpx form
# gövdesi için kendisi ekler).
AJAX_HEADERS = {
    "Accept": "application/json, text/javascript, */*; q=0.01",
    "Accept-Language": "tr-TR,tr;q=0.9",
    "X-Requested-With": "XMLHttpRequest",
    "Origin": BASE_URL,
    "Referer": f"{BASE_URL}{PAGE_PATH}",
}

UNAVAILABLE_MESSAGE = (
    "Prospektüs hizmetine şu an erişilemiyor. Lütfen daha sonra tekrar deneyin."
)

# --- Süreç içi durum (bellek içi; sunucu yeniden başlayınca sıfırlanır) ----
_rate_lock = threading.Lock()
_request_times: dict[str, list[float]] = {}
_session_lock = threading.Lock()
_session: httpx.Client | None = None
_token: str | None = None

_cache_lock = threading.Lock()
_cache: dict | None = None  # geç yüklenir


# ---------------------------------------------------------------------------
# Saf yardımcılar (test edilebilir)
# ---------------------------------------------------------------------------

def _extract_token(html: str) -> str | None:
    """Sayfa HTML'inden CSRF _token değerini çıkarır.

    Laravel sayfalarında token hem <meta name="_token" content="..."> hem de
    <input name="_token" value="..."> biçiminde bulunabilir; ikisi de denenir.
    """
    patterns = (
        r'<input[^>]+name="_token"[^>]+value="([^"]+)"',
        r'<input[^>]+value="([^"]+)"[^>]+name="_token"',
        r'<meta[^>]+name="_token"[^>]+content="([^"]+)"',
        r'<meta[^>]+content="([^"]+)"[^>]+name="_token"',
        # Sayfa JS yapılandırmasındaki biçim: _token: "..."
        r'_token\s*:\s*"([^"]+)"',
        r"_token\s*:\s*'([^']+)'",
    )
    for pattern in patterns:
        match = re.search(pattern, html, re.IGNORECASE)
        if match:
            return match.group(1)
    return None


def _parse_pdf_link(html: str) -> str:
    """documentPath hücresindeki <a href="..."> bağlantısını çıkarır."""
    if not html:
        return ""
    match = re.search(r'href="([^"]+)"', html, re.IGNORECASE)
    if not match:
        match = re.search(r"href='([^']+)'", html, re.IGNORECASE)
    if not match:
        return ""
    url = match.group(1).strip()
    if url.startswith("/"):
        url = urljoin(BASE_URL, url)
    return url


def _map_row(row: dict) -> dict:
    """DataTables satırını sözleşmedeki sonuç şemasına çevirir."""
    return {
        "name": str(row.get("name") or "").strip(),
        "active_ingredient": str(row.get("element") or "").strip(),
        "firm": str(row.get("firmName") or "").strip(),
        "kub_date": str(row.get("confirmationDateKub") or "").strip(),
        "kt_date": str(row.get("confirmationDateKt") or "").strip(),
        "kub_pdf_url": _parse_pdf_link(str(row.get("documentPathKub") or "")),
        "kt_pdf_url": _parse_pdf_link(str(row.get("documentPathKt") or "")),
    }


def _cache_get(key: str) -> dict | None:
    """Bellek/disk önbelleğinden 24 saat içindeki sonucu döndürür."""
    global _cache
    with _cache_lock:
        if _cache is None:
            try:
                _cache = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                _cache = {}
        entry = _cache.get(key)
        if not isinstance(entry, dict):
            return None
        if time.time() - float(entry.get("ts") or 0) > CACHE_TTL_SECONDS:
            return None
        return entry


def _cache_put(key: str, results: list[dict]) -> None:
    """Sonucu önbelleğe yazar; süresi geçmiş girdileri temizler."""
    global _cache
    with _cache_lock:
        if _cache is None:
            _cache = {}
        now = time.time()
        _cache = {
            k: v for k, v in _cache.items()
            if isinstance(v, dict) and now - float(v.get("ts") or 0) <= CACHE_TTL_SECONDS
        }
        _cache[key] = {"ts": now, "results": results}
        try:
            CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
            CACHE_PATH.write_text(json.dumps(_cache, ensure_ascii=False), encoding="utf-8")
        except OSError:
            pass  # önbellek yazılamazsa yalnız bellek içi kalır


def _allow_request(client_id: str) -> bool:
    """İstemci başına dakikada 2 istek kuralı; izin verilirse True döner."""
    now = time.monotonic()
    with _rate_lock:
        window = [t for t in _request_times.get(client_id, []) if now - t < RATE_WINDOW_SECONDS]
        if len(window) >= RATE_LIMIT_MAX:
            _request_times[client_id] = window
            return False
        window.append(now)
        _request_times[client_id] = window
        return True


# ---------------------------------------------------------------------------
# Oturum + arama
# ---------------------------------------------------------------------------

def _open_session() -> tuple[httpx.Client, str]:
    """GET /kubkt ile çerez + _token alır; yeni oturum açar."""
    client = httpx.Client(
        headers={"User-Agent": USER_AGENT},
        timeout=REQUEST_TIMEOUT,
        follow_redirects=True,
    )
    response = client.get(f"{BASE_URL}{PAGE_PATH}")
    response.raise_for_status()
    token = _extract_token(response.text)
    if not token:
        raise RuntimeError("Sayfada _token bulunamadı.")
    return client, token


def _build_form(token: str, query: str) -> dict[str, str]:
    """DataTables 1.10 sunucu tarafı formu; kubkt sayfasındaki tablonun
    gönderdiği alan kümesiyle birebir aynıdır."""
    form: dict[str, str] = {
        "_token": token,
        "draw": "1",
        "start": "0",
        "length": str(PAGE_SIZE),
        "search[value]": query,
        "search[regex]": "false",
        "order[0][column]": str(ORDER_COLUMN),
        "order[0][dir]": "desc",
    }
    for i, field in enumerate(COLUMN_FIELDS):
        form[f"columns[{i}][data]"] = field
        form[f"columns[{i}][name]"] = ""
        form[f"columns[{i}][searchable]"] = "true"
        form[f"columns[{i}][orderable]"] = (
            "false" if i in NON_ORDERABLE_COLUMNS else "true"
        )
        form[f"columns[{i}][search][value]"] = ""
        form[f"columns[{i}][search][regex]"] = "false"
    return form


def _search_attempt(query: str) -> list[dict]:
    """Tek DataTables arama denemesi; sonuç listesi döndürür, hata yükseltir."""
    global _session, _token
    with _session_lock:
        if _session is None or _token is None:
            _session, _token = _open_session()
        client, token = _session, _token

    response = client.post(
        f"{BASE_URL}{SEARCH_PATH}",
        data=_build_form(token, query),
        headers=AJAX_HEADERS,
    )
    response.raise_for_status()
    payload = response.json()
    rows = payload.get("data")
    if not isinstance(rows, list):
        raise RuntimeError("Yanıtta data dizisi yok.")
    return [_map_row(row) for row in rows if isinstance(row, dict)]


def search(query: str, client_id: str = "-") -> dict:
    """Canlı TİTCK araması; sözleşmedeki yanıt sözlüğünü döndürür (asla hata
    fırlatmaz, her koşulda 200 gövdesi üretir)."""
    q = str(query or "").strip()
    if len(q) < 2:
        return {"ok": False, "results": [], "error": "invalid",
                "message": "Arama için en az iki karakter yazın."}

    cache_key = normalize_name(q)
    cached = _cache_get(cache_key)
    if cached is not None:
        return {"ok": True, "results": cached["results"], "cached": True}

    if not _allow_request(client_id):
        return {"ok": False, "results": [], "error": "rate_limited",
                "message": "Canlı arama sınırına ulaştınız (dakikada 2 istek). Lütfen biraz bekleyin."}

    # Hata durumunda belirteç yenilenerek tek yeniden deneme yapılır.
    global _session, _token
    last_error: Exception | None = None
    for attempt in range(2):
        try:
            results = _search_attempt(q)
            if not results:
                # Boş sonuç önbelleğe yazılmaz; kullanıcı sonra tekrar deneyebilir.
                return {"ok": False, "results": [], "error": "not_found",
                        "message": "Portalda bu sorguyla kayıt bulunamadı."}
            _cache_put(cache_key, results)
            return {"ok": True, "results": results, "cached": False}
        except Exception as exc:  # noqa: BLE001 — ağ/HTTP/ayrıştırma hataları
            last_error = exc
            # Belirteci/oturumu yenileyip tek kez dene
            with _session_lock:
                try:
                    if _session is not None:
                        _session.close()
                except Exception:  # noqa: BLE001
                    pass
                _session, _token = None, None
    logger.warning("TİTCK canlı arama başarısız: %r", last_error)
    return {"ok": False, "results": [], "error": "unavailable", "message": UNAVAILABLE_MESSAGE}
