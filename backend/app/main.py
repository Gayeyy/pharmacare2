"""
PharmaCare Backend API (FastAPI).

Çalıştırmak için:
    pip install -r requirements.txt
    uvicorn app.main:app --port 8000

Endpoint'ler (docs/api-contract.md ile birebir):
    GET  /health            -> Sunucu/katalog/OCR/LLM durumu
    GET  /drugs             -> İlaç arama (zengin katalog + temel katalog)
    GET  /live-drug         -> TİTCK prospektüs portalından canlı arama
    POST /scan              -> Görsel yükle, OCR ile ilaç tanı ve sesli özet
    POST /check-interactions-> İlaç listesinde tehlikeli etkileşim kontrolü
    POST /chat              -> Türkçe sohbet asistanı (kural motoru + LLM zinciri)
    GET  /chat/status       -> Dış yapay zekâ kaynaklarının durumu
    GET  /nearby-pharmacies -> Yakındaki eczaneler (OSM kataloğu, mesafe)
    POST /auth/register     -> Üye kaydı (name, email, password) + token
    POST /auth/login        -> Üye girişi (email, password) + token
    GET  /auth/me           -> Token sahibinin güncel profili
    GET  /user/state        -> Kullanıcının ilaç listesi + günlük planı (JSON)
    PUT  /user/state        -> İlaç listesini / planı hesaba kaydet

Kaldırılan uçlar: POST /sync-drugs (openFDA), GET /cache-status (yerini
/health aldı).
"""

import os
import shutil
import tempfile
import time
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware

# backend/.env dosyasını oku (anahtarlar koda yazılmaz; depoya girmez).
_ENV_FILE = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(_ENV_FILE)

from . import (  # noqa: E402 — load_dotenv'ten sonra (env'e bağımlı kurulum)
    auth,
    chatbot,
    drug_data,
    llm_chain,
    ocr_engine,
    pharmacy_data,
    titck_client,
)
from .drug_data import interaction_report  # noqa: E402

app = FastAPI(
    title="PharmaCare API",
    description="Yapay zekā destekli akıllı ilaç tanıma, dozaj takip ve sesli sağlık asistanı",
    version="2.0.0",
)

# CORS: yalnız arayüzün adreslerine izin (CORS_ORIGINS, virgülle ayrılmış).
_CORS_ORIGINS = [
    origin.strip()
    for origin in os.environ.get(
        "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    ).split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Üyelik veritabanı: SQLite şemasını oluştur ve demo hesabını hazırla.
# İmza anahtarı yoksa auth ilk çağrıda otomatik üretir (depoda taşınmaz).
# Başlangıçtaki herhangi bir sorun uygulamanın açılmasını engellememeli.
try:
    auth.init_db()
except Exception:  # noqa: BLE001, S110 — şema hazırlanamadıysa auth uçları
    # hata döner; tarama/sohbet/eczane uçları etkilenmez.
    pass


# ---------------------------------------------------------------------------
# Yardımcılar
# ---------------------------------------------------------------------------

# /scan yükleme sınırları (tasarım 6.9): en fazla 8 MB, yalnız görüntü türü.
MAX_SCAN_BYTES = 8 * 1024 * 1024
_IMAGE_SUFFIXES = frozenset({".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"})

# Giriş uçları için IP başına basit hız sınırı: 10 dakikada 10 deneme.
LOGIN_ATTEMPT_LIMIT = 10
LOGIN_WINDOW_SECONDS = 600.0
_login_attempts: dict[str, list[float]] = {}


def _client_ip(request: Request) -> str:
    """İstemci IP'sini döndürür (arka vekil yoksa doğrudan bağlantı)."""
    return request.client.host if request.client else "bilinmeyen"


def _enforce_login_rate_limit(request: Request) -> None:
    """IP başına giriş deneme sayacını işler; aşıldıysa 429 yükseltir."""
    ip = _client_ip(request)
    now = time.monotonic()
    window = [t for t in _login_attempts.get(ip, []) if now - t < LOGIN_WINDOW_SECONDS]
    if len(window) >= LOGIN_ATTEMPT_LIMIT:
        raise HTTPException(
            status_code=429,
            detail="Çok fazla giriş denemesi. Lütfen 10 dakika sonra tekrar deneyin.",
        )
    window.append(now)
    _login_attempts[ip] = window


def _request_user(request: Request) -> dict | None:
    """
    "Authorization: Bearer <token>" başlığındaki oturum token'ını doğrulayıp
    güncel kullanıcı kaydını döndürür; token yoksa/geçersizse None.
    """
    header = request.headers.get("authorization") or ""
    if not header.lower().startswith("bearer "):
        return None
    payload = auth.verify_token(header[7:].strip())
    if not payload:
        return None
    try:
        return auth.get_user_by_id(int(payload.get("uid")))
    except (TypeError, ValueError):
        return None


def _clean_medications(items: object) -> list | None:
    """
    PUT /user/state gövdesindeki ilaç listesini doğrular ve güvenli biçime
    getirir: beklenen şema [{"name", "timeOfDay", "takenDates"}]. Geçersiz
    öğeler atılır; girdi liste değilse None döner (400 yanıtı için).
    """
    if not isinstance(items, list):
        return None
    clean: list = []
    for item in items[:100]:  # aşırı büyük gövdelere karşı üst sınır
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()[:80]
        time_of_day = str(item.get("timeOfDay") or "Sabah").strip()[:16]
        raw_taken = item.get("takenDates")
        if not isinstance(raw_taken, list):
            raw_taken = []
        taken = [str(d)[:12] for d in raw_taken if isinstance(d, (str, int))][:400]
        if name:
            clean.append({"name": name, "timeOfDay": time_of_day, "takenDates": taken})
    return clean


def build_tts_summary(drug: dict) -> str:
    """İlaç bilgilerinden sesli okunmaya uygun Türkçe özet metin üretir."""
    parts = [
        f"Bu ilacın adı {drug['brand']}.",
        f"Etken maddesi {drug['active_ingredient']}.",
        f"{drug['category']} sınıfındadır.",
        drug["usage"],
    ]
    side_effects = ", ".join(drug["side_effects"][:4])
    parts.append(f"Olası yan etkileri: {side_effects}.")
    if drug.get("interacts_with"):
        interacts = ", ".join(drug["interacts_with"][:5])
        parts.append(f"Ayrıca şu maddelerle etkileşebilir: {interacts}.")
    parts.append("İlacı her zaman doktorunuzun veya eczacınızın önerdiği şekilde kullanın.")
    return " ".join(parts)


# ---------------------------------------------------------------------------
# Endpoint'ler
# ---------------------------------------------------------------------------

@app.get("/")
def root():
    return {"service": "PharmaCare API", "status": "running"}


# ---------------------------------------------------------------------------
# Sağlık durumu (GET /health — arayüz açılışta sunucu bağlantısını kontrol eder)
# ---------------------------------------------------------------------------

@app.get("/health")
def health():
    """Sunucu, kataloglar, eczane verisi, OCR ve yapay zekâ zinciri durumu."""
    return {
        "status": "ok",
        "catalog": drug_data.catalog_stats(),
        "pharmacies": pharmacy_data.catalog_meta(),
        "ocr": ocr_engine.ocr_status(),
        "llm": llm_chain.status(),
    }


# ---------------------------------------------------------------------------
# Üyelik / oturum (auth.py — SQLite + PBKDF2 + imzalı Bearer token)
# ---------------------------------------------------------------------------

@app.post("/auth/register")
async def auth_register(request: Request):
    """
    Yeni üye kaydı. Beklenen JSON gövdesi:
        {"name": "...", "email": "...", "password": "..."}

    Başarılıysa kullanıcı bilgisi + imzalı oturum token'ı döner; e-posta
    zaten kayıtlıysa veya girdiler geçersizse 400 + Türkçe hata mesajı.
    """
    _enforce_login_rate_limit(request)  # kayıt da giriş gibi deneme sayılır
    try:
        data = await request.json()
    except Exception:  # noqa: BLE001
        data = {}
    if not isinstance(data, dict):
        data = {}
    user, error = auth.register_user(
        str(data.get("name") or ""),
        str(data.get("email") or ""),
        str(data.get("password") or ""),
    )
    if error or not user:
        raise HTTPException(status_code=400, detail=error or "Kayıt yapılamadı.")
    return {"ok": True, "user": user, "token": auth.create_token(user["id"], user["email"])}


@app.post("/auth/login")
async def auth_login(request: Request):
    """
    Üye girişi. Beklenen JSON gövdesi: {"email": "...", "password": "..."}
    Kimlik doğrulanamazsa 401 döner; demo hesabı (demo@pharmacare.app) da
    buradan geçer. IP başına 10 dakikada 10 deneme sınırı vardır; aşılırsa
    429 döner.
    """
    _enforce_login_rate_limit(request)
    try:
        data = await request.json()
    except Exception:  # noqa: BLE001
        data = {}
    if not isinstance(data, dict):
        data = {}
    user, error = auth.login_user(
        str(data.get("email") or ""), str(data.get("password") or "")
    )
    if error or not user:
        raise HTTPException(status_code=401, detail=error or "E-posta veya şifre hatalı.")
    return {"ok": True, "user": user, "token": auth.create_token(user["id"], user["email"])}


@app.get("/auth/me")
def auth_me(request: Request):
    """Token sahibinin güncel profilini döndürür (oturum kontrolü için)."""
    user = _request_user(request)
    if not user:
        raise HTTPException(status_code=401, detail="Oturum geçersiz veya süresi dolmuş.")
    return {"ok": True, "user": user}


@app.get("/user/state")
def user_state_get(request: Request):
    """Kullanıcının kayıtlı ilaç listesini ve günlük doz planını döndürür."""
    user = _request_user(request)
    if not user:
        raise HTTPException(status_code=401, detail="Oturum geçersiz veya süresi dolmuş.")
    return {"ok": True, "medications": auth.get_state(user["id"])}


@app.put("/user/state")
async def user_state_put(request: Request):
    """
    Kullanıcının ilaç listesini / günlük doz planını hesaba kaydeder.
    Beklenen JSON gövdesi: {"medications": [{"name", "timeOfDay", "takenDates"}]}
    """
    user = _request_user(request)
    if not user:
        raise HTTPException(status_code=401, detail="Oturum geçersiz veya süresi dolmuş.")
    try:
        data = await request.json()
    except Exception:  # noqa: BLE001
        raise HTTPException(status_code=400, detail="Geçersiz JSON gövdesi.") from None
    raw = data.get("medications") if isinstance(data, dict) else None
    clean = _clean_medications(raw)
    if clean is None:
        raise HTTPException(status_code=400, detail="medications bir JSON dizisi olmalıdır.")
    if not auth.save_state(user["id"], clean):
        raise HTTPException(status_code=500, detail="İlaç listesi kaydedilemedi.")
    return {"ok": True, "saved": len(clean)}


# ---------------------------------------------------------------------------
# İlaç arama: zengin katalog önce, sonra temel katalog; sonra canlı çekme
# ---------------------------------------------------------------------------

@app.get("/drugs")
def get_drugs(q: str | None = None, limit: int | None = None):
    """
    İlaç arama. q yoksa zengin katalogdan ilk limit kayıt; q varsa önce
    zengin katalogda (ad, sonra etken madde), sonra temel katalogda (ad,
    etken madde, barkod) Türkçe I/İ duyarsız arama. limit varsayılan 50,
    en çok 50. Temel kayıtlar basic:true ile işaretlidir.
    """
    drugs = drug_data.search_drugs(q, limit)
    return {"count": len(drugs), "drugs": drugs}


@app.get("/live-drug")
def live_drug(request: Request, q: str = ""):
    """
    TİTCK prospektüs portalından canlı arama (yalnız yerelde bulunamayan ya
    da ayrıntısı istenen ilaçlar için). İstemci başına dakikada 2 istek,
    sorgu başına 24 saat önbellek. HER ZAMAN HTTP 200 döner; portala
    ulaşılamazsa {"ok": false, "error": "unavailable", ...} döner.
    """
    return titck_client.search(q, client_id=_client_ip(request))


@app.get("/chat/status")
def chat_status():
    """Dış yapay zekâ kaynaklarının durumu (arayüzün onay sorusu için)."""
    return llm_chain.status()


@app.get("/nearby-pharmacies")
def nearby_pharmacies(
    lat: str | None = None,
    lon: str | None = None,
    query: str | None = None,
    district: str | None = None,
    limit: str | None = None,
):
    """
    Yakındaki eczaneleri listeler — yalnız OpenStreetMap kataloğundan
    (pharmacies_istanbul.json), canlı sorgu yok.

    - lat/lon verilirse Haversine formülüyle mesafe hesaplanır ve sonuç en
      yakından uzağa sıralanır.
    - query/district verilirse eczane adı, ilçe ve adres üzerinde filtre yapılır.
    - open_now yalnız açılış saati ayrıştırılabilenlerde true/false; aksi hâlde
      null ("Açılış saati bilinmiyor").
    - Hiçbir kayıt "nöbetçi" olarak etiketlenmez; duty_list_url odanın
      sayfasını gösterir.

    Parametreler metin olarak alınır ve elle ayrıştırılır: geçersiz değerler
    (ör. lat=x) 422 yerine sessizce yok sayılır — uç HER ZAMAN HTTP 200 döner.
    """
    try:
        return pharmacy_data.find_nearby_pharmacies(
            lat=lat, lon=lon, query=query, district=district, limit=limit
        )
    except Exception:  # noqa: BLE001 — asla patlamasın
        return {
            "count": 0,
            "total": 0,
            "pharmacies": [],
            "source": "openstreetmap",
            "attribution": pharmacy_data.ATTRIBUTION,
            "duty_list_url": pharmacy_data.DUTY_LIST_URL,
            "generated_at": "",
        }


@app.post("/scan")
async def scan_drug(file: UploadFile):
    """
    Yüklenen ilaç kutusu görselini OCR ile analiz eder; bulunan ilacın tüm
    bilgilerini ve sesli okunmaya uygun Türkçe özet metnini döndürür.

    Kurallar: dosya en fazla 8 MB (değilse 413) ve yalnız görüntü MIME türü
    (değilse 415). Eşleşme bulunamazsa (method="no_match") drug=null döner —
    yanlış bir ilaç demo olarak basılmaz; arayüz "Doğru İlacı Seç" alanıyla
    manuel seçim gösterir.
    """
    content_type = (file.content_type or "").lower()
    if not content_type.startswith("image/"):
        raise HTTPException(
            status_code=415,
            detail="Yalnızca görüntü dosyaları kabul edilir (JPEG, PNG vb.).",
        )

    data = file.file.read(MAX_SCAN_BYTES + 1)
    if len(data) > MAX_SCAN_BYTES:
        raise HTTPException(
            status_code=413, detail="Dosya çok büyük; en fazla 8 MB yüklenebilir."
        )

    # Geçici dosyanın uzantısı yalnız bilinen görüntü uzantılarından seçilir;
    # gelen dosya adındaki başka bir uzantı yola taşınmaz.
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in _IMAGE_SUFFIXES:
        suffix = ".jpg"
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
            tmp.write(data)
            tmp_path = tmp.name
        result = await run_in_threadpool(
            ocr_engine.analyze_image, tmp_path, file.filename
        )
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.unlink(tmp_path)

    drug = result["drug"]
    expiry = result.get("expiry") or {}
    if drug is not None:
        tts_summary = build_tts_summary(drug)
        # SKT geçmiş / yaklaşıyor ise sesli özetin BAŞINA net uyarı ekle
        if expiry.get("status") in ("expired", "soon"):
            tts_summary = f"Dikkat! {expiry['note']} " + tts_summary
    else:
        tts_summary = (
            "Görselden okunabilir bir ilaç adı çıkarılamadı veya katalogda "
            "eşleşme bulunamadı. Lütfen doğru ilacı ekrandaki listeden seçip "
            "onaylayın."
        )
    return {
        "found": result["method"] != "no_match",
        "method": result["method"],
        "confidence": result["confidence"],
        "note": result["note"],
        "drug": drug,
        "tts_summary": tts_summary,
        "suggestions": result.get("suggestions", []),
        # SKT (Son Kullanma Tarihi): OCR'dan tespit edildiyse tarih + durum;
        # edilemediyse status="unknown" — arayüz manuel giriş alanı gösterir.
        "expiry_date": expiry.get("date"),
        "expiry_status": expiry.get("status", "unknown"),
        "expiry_note": expiry.get("note", ""),
    }


@app.post("/chat")
async def chat(request: Request):
    """
    Sohbet asistanı: Türkçe soruyu yerel ilaç kataloğu + etkileşim kural
    motoru ile yanıtlar; allow_external true ise ücretsiz LLM zinciri
    (groq → openrouter → zai → cloudflare → sambanova → custom → pollinations)
    yerel yanıtı "referans bilgi" alarak yanıtı yazar. Zincirdeki hiçbir
    kaynak çalışmazsa yerel yanıt sorunsuz döner (source="local").

    Beklenen JSON gövdesi (yalnızca message zorunlu):
        {
          "message": "İlaçlarımda etkileşim var mı?",
          "current_drugs": ["Parol", "Coraspin"],      # isteğe bağlı bağlam
          "scanned_drug": { "brand": "Parol", ... },   # isteğe bağlı bağlam
          "allow_external": true                       # yoksa/false ise dış çağrı yok
        }

    HER ZAMAN HTTP 200; yanıt: reply, intent, source, model, suggestions,
    disclaimer.
    """
    try:
        data = await request.json()
    except Exception:  # noqa: BLE001
        data = None
    if not isinstance(data, dict):
        data = {}

    message = data.get("message")
    if not isinstance(message, str) or not message.strip():
        # Hata sözlüğü yerine her zaman görünür bir yanıt kartı döndür
        return {
            "reply": (
                "Mesajınızı okuyamadım; lütfen sorunuzu tekrar yazar mısınız?\n\n"
                + chatbot.DISCLAIMER
            ),
            "intent": "empty",
            "source": "local",
            "model": None,
            "suggestions": chatbot.SUGGESTIONS,
            "disclaimer": chatbot.DISCLAIMER,
        }

    raw_drugs = data.get("current_drugs")
    current_drugs = None
    if isinstance(raw_drugs, list):
        current_drugs = [d.strip() for d in raw_drugs if isinstance(d, str) and d.strip()]

    scanned_drug = data.get("scanned_drug")
    if not isinstance(scanned_drug, dict):
        scanned_drug = None

    allow_external = data.get("allow_external") is True

    # Yanıt üretimi kural motoru + (izinliyse) LLM zinciri HTTP çağrıları
    # içerdiği için thread havuzunda çalıştırılır; event loop bloklanmaz.
    # generate_response kendi içinde tüm istisnaları yakaladığı için buradan
    # her zaman geçerli bir yanıt döner; yine de savunmacı bir try/except ile
    # boş yanıt engellenir.
    try:
        return await run_in_threadpool(
            chatbot.generate_response,
            message.strip(),
            current_drugs,
            scanned_drug,
            allow_external,
        )
    except Exception:  # noqa: BLE001 — asla boş/bozuk yanıt dönme
        return {
            "reply": (
                "Üzgünüm, şu anda yanıtı hazırlarken bir sorun oluştu. Lütfen tekrar "
                "deneyin.\n\n" + chatbot.DISCLAIMER
            ),
            "intent": "error",
            "source": "local",
            "model": None,
            "suggestions": chatbot.SUGGESTIONS,
            "disclaimer": chatbot.DISCLAIMER,
        }


@app.post("/check-interactions")
async def check_interactions(request: Request):
    """
    Kullanıcının mevcut ilaç listesini alır (JSON array; marka adı veya etken
    madde). Aralarında tehlikeli bir etken madde etkileşimi varsa uyarı mesajı
    ve sesli uyarı metni döndürür.

    Ek alanlar: rich_checked (zengin katalogdan çözümlenen ilaç sayısı) ve
    uncovered (etkileşim verisi olmayan ilaçlar — yalnız temel katalogda olan
    ya da hiç çözülemeyen adlar). interactions boş ama uncovered doluysa
    arayüz "etkileşim verisi yok" demelidir; "etkileşim yok" DEMEMELİDİR.
    """
    try:
        data = await request.json()
    except Exception:  # noqa: BLE001
        return {"error": "Geçersiz JSON gövdesi."}

    names = data.get("drugs", []) if isinstance(data, dict) else data
    if not isinstance(names, list):
        names = [names]

    # Girdiyi temizle: {"name": ...} objeleri veya düz metin kabul edilir
    clean_names = []
    for item in names:
        if isinstance(item, dict):
            name = item.get("name") or item.get("brand") or item.get("drug")
        else:
            name = item
        if isinstance(name, str) and name.strip():
            clean_names.append(name.strip())

    report = interaction_report(clean_names)
    resolved, interactions = report["resolved"], report["interactions"]

    # MAJOR seviyeli etkileşim varsa "has_interaction" true döner; MODERATE ve
    # MINOR kayıtları uyarı niteliğindedir (has_warning).
    has_interaction = any(i["severity"] == "major" for i in interactions)
    if interactions:
        tts_warning = " ".join(i["tts_message"] for i in interactions)
    elif report["uncovered"]:
        tts_warning = (
            "Bazı ilaçların etkileşim verisi bulunmuyor; bu ilaçlar için "
            "kontrol yapılamadı. Doktorunuza veya eczacınıza danışın."
        )
    else:
        tts_warning = (
            "İlaçlarınız arasında bilinen bir etkileşim bulunamadı. "
            "Yine de doktorunuza danışmanız önerilir."
        )

    return {
        "has_interaction": has_interaction,
        "has_warning": len(interactions) > 0,
        "checked_count": len(resolved),
        "drugs": [label for label, _, _ in resolved],
        "interactions": interactions,
        "tts_warning": tts_warning,
        "rich_checked": report["rich_checked"],
        "uncovered": report["uncovered"],
    }
