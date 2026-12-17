"""
PharmaCare OCR motoru.

Akış:
    1. Yüklenen görsel ön işlemden geçirilir: gri tonlama + otomatik kontrast
       ile metalik blister / kutu yüzeyindeki parlamaların OCR üzerindeki
       olumsuz etkisi azaltılır.
    2. Ön işlenmiş görselden pytesseract ile hem Türkçe hem İngilizce
       ("tur+eng", "tur", "eng") okuma denenir; kurulu diller arasında
       toplam kelime güveni en yüksek olan sonuç seçilir.
    3. Okunan metin rapidfuzz (fuzzy matching) ile katalogdaki marka
       adlarına VE etken maddelere karşı eşleştirilir.
    4. Eşleşme bulunamazsa önce dosya adı denenir (marka / etken madde).
    5. O da başarısızsa artık yanlış bir ilaç "demo" olarak basılmaz:
       "no_match" sonucu döndürülür (drug=None + en yakın aday önerileri)
       ve arayüz kullanıcıdan doğru ilacı manuel seçmesini ister.
"""

import logging
import re
from datetime import date
from pathlib import Path

from rapidfuzz import fuzz

from .drug_data import DRUGS, normalize_name

logger = logging.getLogger(__name__)

# Hem Türkçe hem İngilizce okuma dene; kurulu diller arasında en iyisi seçilir
OCR_LANG_CANDIDATES = ["tur+eng", "tur", "eng"]

# Bu skoru aşan eşleşmeler geçerli sayılır
MATCH_THRESHOLD = 65

# Ön işlemde uygulanacak kontrast katsayısı (parlak blister yansımaları için)
CONTRAST_ENHANCE = 1.4


def _tesseract_available() -> bool:
    """pytesseract ve Tesseract binary kurulu mu kontrol eder."""
    try:
        import pytesseract  # noqa: F401
        from pytesseract import get_tesseract_version

        get_tesseract_version()
        return True
    except Exception as exc:  # noqa: BLE001
        logger.warning("Tesseract erişilemiyor: %s", exc)
        return False


def ocr_status() -> dict:
    """/health için OCR durumu: program kurulu mu, Türkçe dil verisi var mı?"""
    tesseract_ok = _tesseract_available()
    turkish = False
    if tesseract_ok:
        try:
            import pytesseract

            languages = set(pytesseract.get_languages(config=""))
            turkish = "tur" in languages
        except Exception:  # noqa: BLE001 — dil listesi alınamazsa False kalır
            turkish = False
    return {"tesseract": tesseract_ok, "turkish": turkish}


def _preprocess_image(img):
    """Görseli OCR'a hazırlar: gri tonlama + otomatik kontrast + kontrast artırma.

    Metalik blister ve parlak kutu yüzeylerindeki renkli yansımalar gri tona
    çevrilerek bastırılır; otomatik kontrast ile metin-zemin ayrımı netleşir.
    """
    from PIL import ImageEnhance, ImageOps

    gray = ImageOps.grayscale(img)
    gray = ImageOps.autocontrast(gray, cutoff=1)
    return ImageEnhance.Contrast(gray).enhance(CONTRAST_ENHANCE)


def extract_text_from_image(image_path: str) -> str | None:
    """Görselden OCR ile metin çıkarır. Başarısız olursa None döner (hata yükseltmez).

    Ön işlem uygular, ardından kurulu olan her dil kombinasyonuyla okumayı
    dener; kelimelerin toplam güven skoru en yüksek olan sonucu döndürür.
    Böylece tek bir dil paketinin eksik ya da başarısız olması okumayı
    topluca düşürmez (hem Türkçe hem İngilizce okuma şansı artar).
    """
    if not _tesseract_available():
        return None
    try:
        from PIL import Image
        import pytesseract
        from pytesseract import Output

        with Image.open(image_path) as img:
            # Küçük görsellerde tanıma oranı düşük olur; minimum boyuta büyüt
            if img.width < 300 or img.height < 300:
                scale = max(300 / max(img.width, 1), 300 / max(img.height, 1), 1)
                img = img.resize(
                    (int(img.width * scale), int(img.height * scale)),
                    Image.LANCZOS,
                )
            processed = _preprocess_image(img)

            best_text: str | None = None
            best_conf = 0.0
            for lang in OCR_LANG_CANDIDATES:
                try:
                    data = pytesseract.image_to_data(
                        processed, lang=lang, output_type=Output.DICT
                    )
                except Exception:  # dil paketi kurulu değilse sıradakini dene
                    continue

                words: list[str] = []
                conf_sum = 0.0
                for raw, conf in zip(data.get("text", []), data.get("conf", [])):
                    word = (raw or "").strip()
                    if not word:
                        continue
                    try:
                        c = float(conf)
                    except (TypeError, ValueError):
                        c = -1.0
                    if c > 0:
                        words.append(word)
                        conf_sum += c

                if words and conf_sum > best_conf:
                    best_conf = conf_sum
                    best_text = " ".join(words)

            return best_text
    except Exception as exc:  # noqa: BLE001
        logger.warning("Görsel okunamadı (%s): %s", image_path, exc)
        return None


def _score_drug(drug: dict, text: str) -> float:
    """Bir ilaç kaydının verilen metinle olan benzerlik skorunu hesaplar.

    Hem marka adına hem de etken madde parçalarına bakar; kutu üzerinde
    "TETRADOX" yazabileceği gibi doğrudan "DOKSISIKLIN" da yazabilir.
    """
    text_norm = normalize_name(text)
    if not text_norm:
        return 0.0

    best = 0.0
    # Marka adı görseldeki metnin bir yerinde geçiyor mu?
    best = max(best, fuzz.partial_ratio(normalize_name(drug["brand"]), text_norm))
    # Etken madde de kutu üzerinde yazabilir
    for part in drug["active_ingredient"].split("+"):
        best = max(best, fuzz.partial_ratio(normalize_name(part), text_norm))
    return best


def match_drug_from_text(text: str):
    """OCR metninden en yakın ilacı bulur. (anahtar, skor) döner; yoksa (None, 0)."""
    if not text or not text.strip():
        return None, 0.0
    best_key, best_score = None, 0.0
    for key, drug in DRUGS.items():
        score = _score_drug(drug, text)
        if score > best_score:
            best_key, best_score = key, score
    if best_key is not None and best_score >= MATCH_THRESHOLD:
        return best_key, best_score
    return None, 0.0


def suggest_drugs_from_text(text: str, limit: int = 3) -> list:
    """Eşleşme eşiği aşılamadığında en yakın katalog adaylarını döndürür.

    Arayüzdeki 'Doğru İlacı Seç' alanına ipucu olarak basılır (marka adları).
    """
    if not text or not text.strip():
        return []
    scored: list[tuple[float, str]] = []
    for drug in DRUGS.values():
        score = _score_drug(drug, text)
        if score > 0:
            scored.append((score, drug["brand"]))
    scored.sort(key=lambda item: item[0], reverse=True)
    return [brand for _, brand in scored[:limit]]


def match_drug_from_filename(filename: str):
    """Dosya adından ilaç eşleştirmesi dener (ör. 'parol_kutu.jpg' veya
    'doksisiklin.jpg' — marka adı VE etken madde kontrol edilir)."""
    stem = Path(filename or "").stem
    stem_norm = normalize_name(stem.replace("_", " ").replace("-", " "))
    if not stem_norm:
        return None, 0.0
    best_key, best_score = None, 0.0
    for key, drug in DRUGS.items():
        candidates = [drug["brand"]] + [
            part.strip() for part in drug["active_ingredient"].split("+") if part.strip()
        ]
        score = max(
            max(fuzz.partial_ratio(normalize_name(c), stem_norm) for c in candidates),
            max(fuzz.ratio(normalize_name(c), stem_norm) for c in candidates),
        )
        if score > best_score:
            best_key, best_score = key, score
    if best_key is not None and best_score >= 80:
        return best_key, best_score
    return None, 0.0


# ---------------------------------------------------------------------------
# SKT (Son Kullanma Tarihi) tespiti
# ---------------------------------------------------------------------------

# Kutu üzerindeki SKT etiketleri ("SKT:", "Son Kullanma Tarihi", "EXP"...)
_EXPIRY_KEYWORDS = (
    "son kullanma",
    "son kullanim",
    "son kul",
    "kullanma tarihi",
    "kullanim tarihi",
    "skt",
    "exp",
    "expiry",
)

# Üretim/lot damgaları SKT ile karıştırılmamalı — bunlar varsa anahtar
# kelimesiz tam metin taraması yapılmaz.
_PRODUCTION_KEYWORDS = ("uretim", "imal", "production", "mfg", "lot", "parti")

# Tarih biçimleri — öncelik sırasıyla (en belirgin 4 haneli yıl biçimleri önce).
# my2 (MM/YY, 2 haneli yıl) yalnızca SKT anahtar kelimesinin yakınında
# güvenli sayılır; parti numaralarıyla karışmasını böylece engelleriz.
_EXPIRY_PATTERNS = [
    # YYYY-MM-DD / YYYY.MM.DD / YYYY/MM/DD
    ("ymd", re.compile(r"\b(20\d{2})[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])\b")),
    # DD.MM.YYYY / DD/MM/YYYY (Türk kutularında en yaygın biçim)
    ("dmy", re.compile(r"\b(0?[1-9]|[12]\d|3[01])\s*[./]\s*(0?[1-9]|1[0-2])\s*[./]\s*(20\d{2})\b")),
    # MM/YYYY / MM.YYYY (ör. "08.2026")
    ("my", re.compile(r"\b(0?[1-9]|1[0-2])\s*[./]\s*(20\d{2})\b")),
    # MM/YY (ör. "08/26") — sadece anahtar kelime yakınında kullanılır
    ("my2", re.compile(r"\b(0?[1-9]|1[0-2])\s*/\s*(\d{2})\b")),
]


def _parse_expiry_match(kind: str, groups: tuple) -> date | None:
    """Regex eşleşmesinden tarih nesnesi üretir; geçersizse None döner.

    Gün bilgisi olmayan biçimlerde (MM/YY, MM/YYYY) ayın SON GÜNÜ kabul
    edilir — o ay boyunca ilaç geçerli sayılır.
    """
    try:
        if kind == "ymd":
            return date(int(groups[0]), int(groups[1]), int(groups[2]))
        if kind == "dmy":
            return date(int(groups[2]), int(groups[1]), int(groups[0]))
        if kind == "my":
            year, month = int(groups[1]), int(groups[0])
        elif kind == "my2":
            year, month = 2000 + int(groups[1]), int(groups[0])
        else:
            return None
        # Ayın son günü (ör. Şubat 2027 -> 28.02.2027):
        # sonraki ayın 1'inin ordinal değerinden bir gün çıkar.
        if month == 12:
            return date(year, 12, 31)
        return date.fromordinal(date(year, month + 1, 1).toordinal() - 1)
    except ValueError:
        return None


def detect_expiry(text: str) -> dict | None:
    """OCR metninden Son Kullanma Tarihi'ni (SKT) bulur.

    Önce SKT anahtar kelimelerinin ("SKT", "Son Kullanma Tarihi", "EXP"...)
    hemen peşindeki pencerede tarih aranır; bulunamazsa ve metinde üretim /
    parti damgası yoksa, 4 haneli yıl içeren belirgin biçimler tam metinde
    denenir. Hiçbir şey bulunamazsa None döner — tahmin üretilmez.

    Dönen sözlük:
        date   : "YYYY-MM-DD" (gün içermeyen biçimlerde ayın son günü)
        matched: OCR'da okunan ham tarih ifadesi
        status : "expired" | "soon" | "ok"
        note   : Türkçe durum açıklaması (arayüzde/sesli özette kullanılır)
    """
    if not text or not text.strip():
        return None
    n_text = normalize_name(text)

    found: tuple[str, date, str] | None = None

    # 1) Anahtar kelime yakınındaki pencerede ara (my2 dahil)
    for keyword in _EXPIRY_KEYWORDS:
        start = 0
        while True:
            idx = n_text.find(keyword, start)
            if idx == -1:
                break
            window = n_text[idx + len(keyword): idx + len(keyword) + 40]
            for kind, pattern in _EXPIRY_PATTERNS:
                match = pattern.search(window)
                if not match:
                    continue
                parsed = _parse_expiry_match(kind, match.groups())
                if parsed:
                    found = (kind, parsed, match.group(0))
                    break
            if found:
                break
            start = idx + 1
        if found:
            break

    # 2) Anahtar kelime bulunamadıysa: üretim damgası yoksa tam metinde
    #    belirgin biçimleri dene (MM/YY hariç — çok belirsiz).
    if not found and not any(k in n_text for k in _PRODUCTION_KEYWORDS):
        for kind, pattern in _EXPIRY_PATTERNS[:3]:
            match = pattern.search(n_text)
            if not match:
                continue
            parsed = _parse_expiry_match(kind, match.groups())
            if parsed:
                found = (kind, parsed, match.group(0))
                break

    if not found:
        return None

    kind, expiry, matched = found
    today = date.today()
    if expiry < today:
        status = "expired"
        note = (
            f"Son kullanma tarihi {expiry.strftime('%d.%m.%Y')} tarihinde geçmiş. "
            "Bu ilacı kullanmayın; eczacınıza danışarak imha edin."
        )
    elif (expiry - today).days <= 30:
        status = "soon"
        note = (
            f"SKT yaklaşıyor: {expiry.strftime('%d.%m.%Y')} — 30 gün içinde sona eriyor. "
            "Yeni kutu temin etmeyi planlayın."
        )
    else:
        status = "ok"
        note = f"Son kullanma tarihi: {expiry.strftime('%d.%m.%Y')} — geçerli."

    logger.info("SKT bulundu (%s, %s): %s", kind, matched, expiry.isoformat())
    return {
        "date": expiry.isoformat(),
        "matched": matched,
        "status": status,
        "note": note,
    }


def analyze_image(image_path: str, original_filename: str | None = None) -> dict:
    """
    Görseli uçtan uca analiz eder ve her durumda bir sonuç sözlüğü döndürür.

    Dönen sözlük:
        drug        : İlaç kaydı; eşleşme yoksa None. Artık yanlış bir ilaç
                      "demo" olarak basılmaz — arayüz kullanıcıdan manuel
                      seçim ister.
        method      : "ocr" | "filename" | "no_match"
        confidence  : 0-100 arası benzerlik skoru
        note        : Sonucun nasıl bulunduğunu açıklayan kısa Türkçe not
        suggestions : Eşleşme yoksa OCR metnine göre en yakın katalog
                      adayları (marka adları, en fazla 3)
    """
    # SKT tespiti ilaç eşleşmesinden bağımsızdır: OCR metni okunabildiyse
    # kutu üzerindeki son kullanma tarihi de aranır (eşleşme yoksa bile).
    text = extract_text_from_image(image_path)
    expiry = detect_expiry(text) if text else None

    # 1. OCR dene (ön işlem + çoklu dil + marka/etken madde eşleştirmesi)
    if text:
        key, score = match_drug_from_text(text)
        if key:
            return {
                "drug": DRUGS[key],
                "method": "ocr",
                "confidence": round(score, 1),
                "note": (
                    "Görselden okunan metin ile eşleştirildi "
                    "(marka adı ve etken madde kontrolü)."
                ),
                "suggestions": [],
                "expiry": expiry,
            }
        logger.info("OCR metin okudu ama eşleşme bulunamadı: %r", text[:120])

    # 2. Dosya adından dene (marka / etken madde)
    if original_filename:
        key, score = match_drug_from_filename(original_filename)
        if key:
            return {
                "drug": DRUGS[key],
                "method": "filename",
                "confidence": round(score, 1),
                "note": "Görsel okunamadı; dosya adından eşleştirildi.",
                "suggestions": [],
                "expiry": expiry,
            }

    # 3. Eşleşme yok: yanlış ilaç basmak yerine net uyarı + aday önerileri
    suggestions = suggest_drugs_from_text(text) if text else []
    return {
        "drug": None,
        "method": "no_match",
        "confidence": 0.0,
        "note": (
            "Görselden okunabilir bir ilaç adı çıkarılamadı veya okunan metin "
            "katalogdaki hiçbir ilaçla eşleşmedi. Doğru ilacı ekrandaki "
            "'Doğru İlacı Seç' alanından seçip onaylayabilirsiniz."
        ),
        "suggestions": suggestions,
        "expiry": expiry,
    }
