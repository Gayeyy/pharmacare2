"""
PharmaCare - Türkiye'de sık kullanılan ilaçların veritabanı.

İki katmanlı katalog:
    1. Zengin katalog  — backend/data/drugs_cache.json (kullanım, yan etkiler,
       etkileşim listeleri olan kayıtlar; yerleşik veri + önbellek binici)
    2. Temel katalog   — backend/data/drugs_tr.json (scripts/build_drug_catalog.py
       TİTCK Ruhsatlı Ürünler Listesi'nden üretir; yalnız kimlik alanları)

Zengin kayıt alanları:
    brand            : Marka adı
    active_ingredient: Etken madde
    category         : İlaç kategorisi
    usage            : Kullanım talimatı (Türkçe, sade metin)
    side_effects     : Olası yan etkiler (liste)
    interacts_with   : Etkileşime girdiği etken maddeler (liste)

Temel kayıtlar Drug biçimine çevrilerek sunulur: basic=True, usage="" ,
side_effects=[] , interacts_with=[] + barcode/atc/registrant/suspended.
"""

import json
import logging
from itertools import combinations
from pathlib import Path

from rapidfuzz import fuzz, process

# ---------------------------------------------------------------------------
# Yardımcılar
# ---------------------------------------------------------------------------

_TURKISH_MAP = str.maketrans("çğıöşüÇĞİÖŞÜ", "cgiosucgiosu")

def normalize_name(text: str) -> str:
    """Karşılaştırma için metni küçültür ve Türkçe karakterleri sadeleştirir.

    Türkçe I/İ duyarsızlığı lower() ÖNCESİNDE çözülür: Python'un "İ".lower()
    çıktısı "i" + bitişik nokta (iki kod noktası) olduğu için doğrudan
    lower() çağrısı Türkçe metinlerde eşleşme bozar; burada İ/I/ı önce "i"
    yapılır, böylece "PAROL" == "parol" ve "İLAÇ" == "ilac" eşleşir.
    """
    if not text:
        return ""
    lowered = str(text).replace("İ", "i").replace("I", "i").replace("ı", "i")
    return lowered.lower().translate(_TURKISH_MAP).strip()

# Bilinen etken madde eş anlamlıları (normalleştirilmiş halleriyle)
SYNONYMS = {
    "aspirin": "asetilsalisilik asit",
    "asa": "asetilsalisilik asit",
    "salisilik asit": "asetilsalisilik asit",
    "paracetamol": "parasetamol",
    "acetaminophen": "parasetamol",
    "metoprolol tartrat": "metoprolol",
    "ibuprofenum": "ibuprofen",
    "doxycycline": "doksisiklin",
    "azithromycin": "azitromisin",
    "metronidazole": "metronidazol",
    "clarithromycin": "klaritromisin",
    "cefuroxime": "sefuroksim",
    "cetirizine": "setirizin",
    "esomeprazole": "esomeprazol",
}

# ---------------------------------------------------------------------------
# YERLEŞİK İLAÇ VERİTABANI
# ---------------------------------------------------------------------------

_BUILTIN_DRUGS = {
    "parol": {
        "brand": "Parol",
        "active_ingredient": "Parasetamol",
        "category": "Ağrı kesici ve ateş düşürücü",
        "usage": (
            "Ağrı ve ateş için kullanılır. Erişkinlerde gerektiğinde 6 saat arayla "
            "500 mg alınabilir; günde en fazla 4 tablet (2 gram) kullanılmalıdır. "
            "Açken veya tokken alınabilir."
        ),
        "side_effects": [
            "Bulantı",
            "Karın ağrısı",
            "Nadiren alerjik döküntü",
            "Aşırı dozda karaciğer hasarı",
        ],
        "interacts_with": [
            "warfarin",
            "karbamazepin",
            "alkol",
            "parasetamol",
            "dekstropropoksifen",
        ],
    },
    "majezik": {
        "brand": "Majezik",
        "active_ingredient": "Deksketoprofen",
        "category": "Ağrı kesici (NSAİİ)",
        "usage": (
            "Kısa süreli şiddetli ağrılarda kullanılır. Yemekle birlikte günde "
            "en fazla 3 kez 25 mg alınabilir. Tedavi süresince bol su içilmelidir."
        ),
        "side_effects": [
            "Mide bulantısı",
            "Mide ekşimesi",
            "Baş dönmesi",
            "Mide ülseri ve kanama riski",
        ],
        "interacts_with": [
            "warfarin",
            "asetilsalisilik asit",
            "ibuprofen",
            "naproksen",
            "lityum",
            "metotreksat",
            "deksketoprofen",
        ],
    },
    "apranax": {
        "brand": "Apranax",
        "active_ingredient": "Naproksen",
        "category": "Ağrı kesici ve iltihap giderici (NSAİİ)",
        "usage": (
            "Eklem ve romatizma ağrıları, adet sancısı için kullanılır. Günde "
            "2 kez 275 mg, yemeklerle birlikte alınmalıdır."
        ),
        "side_effects": [
            "Mide rahatsızlığı",
            "Mide kanaması",
            "Baş dönmesi",
            "Ödem",
        ],
        "interacts_with": [
            "warfarin",
            "asetilsalisilik asit",
            "ibuprofen",
            "deksketoprofen",
            "metotreksat",
            "lityum",
            "naproksen",
        ],
    },
    "augmentin": {
        "brand": "Augmentin",
        "active_ingredient": "Amoksisilin + Klavulanik asit",
        "category": "Antibiyotik",
        "usage": (
            "Bakteriyel enfeksiyonların tedavisinde doktor önerisiyle kullanılır. "
            "Genellikle günde 2-3 kez 1 tablet alınır. Antibiyotik tedaviye "
            "doktorun belirttiği süre boyunca kesintisiz devam edilmelidir."
        ),
        "side_effects": [
            "İshal",
            "Bulantı",
            "Karın ağrısı",
            "Alerjik döküntü",
        ],
        "interacts_with": [
            "metotreksat",
            "allopurinol",
            "warfarin",
            "probenesid",
        ],
    },
    "coraspin": {
        "brand": "Coraspin",
        "active_ingredient": "Asetilsalisilik asit",
        "category": "Kan sulandırıcı (antiplatelet)",
        "usage": (
            "Kan sulandırıcı etkisiyle kalp-damar hastalıklarına karşı korunmak "
            "için günde 1 kez 100 mg alınır. Ağrı kesici dozları için doktor "
            "önerisi şarttır."
        ),
        "side_effects": [
            "Mide yanması",
            "Mide kanaması",
            "Ülser",
            "Alerjik reaksiyonlar",
        ],
        "interacts_with": [
            "warfarin",
            "ibuprofen",
            "deksketoprofen",
            "naproksen",
            "metotreksat",
            "asetilsalisilik asit",
        ],
    },
    "arveles": {
        "brand": "Arveles",
        "active_ingredient": "Deksketoprofen",
        "category": "Ağrı kesici (NSAİİ)",
        "usage": (
            "Kısa süreli ağrı tedavisinde kullanılır. Günde en fazla 3 kez 25 mg, "
            "bir bardak su ile ve yemekle birlikte alınmalıdır."
        ),
        "side_effects": [
            "Mide bulantısı",
            "Hazımsızlık",
            "Baş ağrısı",
            "Mide kanaması riski",
        ],
        "interacts_with": [
            "warfarin",
            "asetilsalisilik asit",
            "ibuprofen",
            "naproksen",
            "deksketoprofen",
            "metotreksat",
            "lityum",
        ],
    },
    "lansor": {
        "brand": "Lansor",
        "active_ingredient": "Lansoprazol",
        "category": "Proton pompa inhibitörü (mide asidi)",
        "usage": (
            "Reflü, mide ülseri ve asit bağlı rahatsızlıklarda kullanılır. "
            "Sabah aç karnına günde 1 kez 30 mg alınır."
        ),
        "side_effects": [
            "Baş ağrısı",
            "İshal",
            "Karın ağrısı",
            "Bulantı",
        ],
        "interacts_with": [
            "klopidogrel",
            "atazanavir",
            "demir",
            "ketokonazol",
            "metotreksat",
        ],
    },
    "nurofen": {
        "brand": "Nurofen",
        "active_ingredient": "İbuprofen",
        "category": "Ağrı kesici, ateş düşürücü ve iltihap giderici (NSAİİ)",
        "usage": (
            "Ağrı, ateş ve iltihaplı durumlar için kullanılır. Günde 2-3 kez "
            "400 mg, yemekle birlikte alınmalıdır."
        ),
        "side_effects": [
            "Mide bulantısı",
            "Mide kanaması",
            "Böbrek fonksiyon bozukluğu",
            "Alerjik döküntü",
        ],
        "interacts_with": [
            "warfarin",
            "asetilsalisilik asit",
            "deksketoprofen",
            "naproksen",
            "lityum",
            "ibuprofen",
        ],
    },
    "dolorex": {
        "brand": "Dolorex",
        "active_ingredient": "Parasetamol + Orfenadrin",
        "category": "Ağrı kesici ve kas gevşetici kombinasyonu",
        "usage": (
            "Kas spazmı ile birlikte görülen ağrılarda kullanılır. Günde 2-3 kez "
            "1 tablet alınabilir. Alkol ile birlikte kullanılmamalıdır."
        ),
        "side_effects": [
            "Ağız kuruluğu",
            "Sersemlik",
            "Uyuşukluk",
            "Bulantı",
        ],
        "interacts_with": [
            "mao inhibitörü",
            "alkol",
            "parasetamol",
            "sedatifler",
        ],
    },
    "beloc": {
        "brand": "Beloc",
        "active_ingredient": "Metoprolol",
        "category": "Beta bloker (tansiyon ve kalp)",
        "usage": (
            "Yüksek tansiyon, göğüs ağrısı ve kalp ritim bozukluklarında kullanılır. "
            "Günde 1-2 kez 100 mg, doktor önerisiyle alınır. İlaç aniden "
            "kesilmemelidir."
        ),
        "side_effects": [
            "Yorgunluk",
            "Baş dönmesi",
            "Nabız yavaşlaması",
            "Soğuk el ve ayaklar",
        ],
        "interacts_with": [
            "verapamil",
            "diltiazem",
            "digoksin",
            "insülin",
            "mao inhibitörü",
        ],
    },
    "tetradox": {
        "brand": "Tetradox",
        "active_ingredient": "Doksisiklin",
        "category": "Antibiyotik (tetrasiklin grubu)",
        "usage": (
            "Doktor önerisiyle bakteriyel enfeksiyonlarda (solunum yolu, cilt, "
            "akne, kene ısırığı kaynaklı hastalık vb.) kullanılır. Genellikle "
            "günde 1-2 kez, bol su ile aç karnına alınır. Süt, antasit, kalsiyum "
            "veya demir preparatlarıyla birlikte alınmamalı ve tedavi süresince "
            "güneşten korunulmalıdır."
        ),
        "side_effects": [
            "Bulantı",
            "Yemek borusunda yanma ve tahriş",
            "Işığa duyarlılık (güneşte kızarıklık)",
            "İshal",
        ],
        "interacts_with": [
            "warfarin",
            "demir",
            "antasit",
            "karbamazepin",
            "rifampisin",
        ],
    },
    "azitro": {
        "brand": "Azitro",
        "active_ingredient": "Azitromisin",
        "category": "Antibiyotik (makrolid grubu)",
        "usage": (
            "Üst ve alt solunum yolu ile cilt-yumuşak doku enfeksiyonlarında "
            "doktor önerisiyle kullanılır. Genellikle günde 1 kez aç karnına ve "
            "3-5 gün süreyle alınır. Antasitlerle arasında en az 2 saat olmalıdır."
        ),
        "side_effects": [
            "Bulantı",
            "Karın ağrısı",
            "İshal",
            "Baş ağrısı",
        ],
        "interacts_with": [
            "warfarin",
            "antasit",
            "atorvastatin",
            "amiodaron",
        ],
    },
    "flagyl": {
        "brand": "Flagyl",
        "active_ingredient": "Metronidazol",
        "category": "Antibiyotik (anaerob bakteri ve parazit enfeksiyonları)",
        "usage": (
            "Anaerob bakteri ve bazı parazit enfeksiyonlarının tedavisinde "
            "doktor önerisiyle kullanılır. Genellikle günde 2-3 kez yemekle "
            "birlikte alınır. Tedavi süresince ve sonrasında en az 48 saat "
            "boyunca kesinlikle alkol alınmamalıdır."
        ),
        "side_effects": [
            "Ağızda metalik tat",
            "Bulantı",
            "Baş ağrısı",
            "İdrarda koyulaşma",
        ],
        "interacts_with": [
            "alkol",
            "warfarin",
            "lityum",
            "fenitoin",
        ],
    },
    "klacid": {
        "brand": "Klacid",
        "active_ingredient": "Klaritromisin",
        "category": "Antibiyotik (makrolid grubu)",
        "usage": (
            "Solunum yolu enfeksiyonları ve bazı mide enfeksiyonlarında "
            "(H. pylori eradikasyonu) doktor önerisiyle kullanılır. Genellikle "
            "günde 2 kez yemekle birlikte alınır. Kullandığınız diğer ilaçları "
            "doktorunuza bildiriniz; pek çok ilaçla etkileşebilir."
        ),
        "side_effects": [
            "Ağızda acı-metalik tat",
            "Bulantı",
            "Karın ağrısı",
            "Baş ağrısı",
        ],
        "interacts_with": [
            "warfarin",
            "simvastatin",
            "atorvastatin",
            "karbamazepin",
            "ergotamin",
        ],
    },
    "zinnat": {
        "brand": "Zinnat",
        "active_ingredient": "Sefuroksim",
        "category": "Antibiyotik (sefalosporin grubu)",
        "usage": (
            "Solunum yolu, sinüzit, boğaz, cilt ve idrar yolu enfeksiyonlarında "
            "doktor önerisiyle kullanılır. Genellikle günde 2 kez yemekle birlikte "
            "alınır (yemek emilimi artırır). Penisilin alerjisi varsa doktorunuzu "
            "bilgilendiriniz."
        ),
        "side_effects": [
            "Bulantı",
            "İshal",
            "Baş ağrısı",
            "Alerjik döküntü",
        ],
        "interacts_with": [
            "warfarin",
            "probenesid",
        ],
    },
    "aspirin": {
        "brand": "Aspirin",
        "active_ingredient": "Asetilsalisilik asit",
        "category": "Kan sulandırıcı ve ağrı kesici",
        "usage": (
            "Düşük dozda (100-300 mg) kalp-damar koruması için kan sulandırıcı "
            "olarak, yüksek dozda (500 mg) ağrı ve ateş için kullanılır. "
            "Genellikle yemekle birlikte alınır. Çocuklarda viral enfeksiyon "
            "sırasında kullanılmamalıdır (Reye sendromu riski)."
        ),
        "side_effects": [
            "Mide yanması",
            "Mide kanaması riski",
            "Kulak çınlaması (yüksek dozda)",
            "Alerjik reaksiyonlar",
        ],
        "interacts_with": [
            "warfarin",
            "ibuprofen",
            "naproksen",
            "deksketoprofen",
            "metotreksat",
        ],
    },
    "coumadin": {
        "brand": "Coumadin",
        "active_ingredient": "Warfarin",
        "category": "Kan sulandırıcı (antikoagülan)",
        "usage": (
            "Pıhtı oluşumunu önlemek için doktor kontrolünde kullanılır. Doz "
            "kişiye özel belirlenir ve düzenli kan testi (INR) takibi şarttır. "
            "İlaç her gün aynı saatte alınmalıdır; K vitamini içeren yeşil "
            "yapraklı besinlerde ani değişiklik yapılmamalıdır."
        ),
        "side_effects": [
            "Diş eti ve burun kanaması",
            "Ciltte kolay morarma",
            "İdrarda pembeleşme",
            "Nadir deri nekrozu",
        ],
        "interacts_with": [
            "asetilsalisilik asit",
            "ibuprofen",
            "naproksen",
            "deksketoprofen",
            "parasetamol",
            "doksisiklin",
            "azitromisin",
            "klaritromisin",
            "metronidazol",
        ],
    },
    "zyrtec": {
        "brand": "Zyrtec",
        "active_ingredient": "Setirizin",
        "category": "Antihistaminik (alerji ilacı)",
        "usage": (
            "Alerjik nezle ve kurdeşende kullanılır. Genellikle günde 1 kez "
            "10 mg alınır. Alkol ve uyku verici ilaçlarla birlikte kullanılmamalı, "
            "araç kullanımında dikkat edilmelidir."
        ),
        "side_effects": [
            "Uyuşukluk",
            "Ağız kuruluğu",
            "Baş ağrısı",
            "Halsizlik",
        ],
        "interacts_with": [
            "alkol",
            "sedatifler",
            "teofilin",
        ],
    },
    "nexium": {
        "brand": "Nexium",
        "active_ingredient": "Esomeprazol",
        "category": "Proton pompa inhibitörü (mide asidi)",
        "usage": (
            "Reflü, mide ülseri ve asit bağlı rahatsızlıklarda kullanılır. Sabah "
            "aç karnına günde 1 kez alınır. Uzun süreli kullanımda doktor "
            "kontrolü önerilir."
        ),
        "side_effects": [
            "Baş ağrısı",
            "Karın ağrısı",
            "Gaz",
            "Bulantı",
        ],
        "interacts_with": [
            "klopidogrel",
            "digoksin",
            "atazanavir",
            "ketokonazol",
        ],
    },
}

# ---------------------------------------------------------------------------
# Zengin katalog katmanı: backend/data/drugs_cache.json (değişmez, olduğu gibi)
# ---------------------------------------------------------------------------

CACHE_PATH = Path(__file__).resolve().parent.parent / "data" / "drugs_cache.json"
# Temel katalog: TİTCK Ruhsatlı Ürünler Listesi'nden üretilen dosya.
BASIC_PATH = Path(__file__).resolve().parent.parent / "data" / "drugs_tr.json"


def _standard_to_internal(record: dict) -> dict | None:
    """Standart şema kaydını iç şemaya çevirir; marka adı yoksa None döner."""
    brand = str(record.get("brand_name") or record.get("brand") or "").strip()
    if not brand:
        return None
    active = record.get("active_ingredients", record.get("active_ingredient", "Bilinmiyor"))
    if isinstance(active, list):
        active = " + ".join(str(a) for a in active)
    return {
        "brand": brand,
        "active_ingredient": str(active),
        "category": str(record.get("category") or "Senkronize edilmiş ilaç kaydı"),
        "usage": str(record.get("usage_instructions") or record.get("usage")
                  or "Kullanım bilgisi bulunamadı."),
        "side_effects": list(record.get("side_effects") or []),
        "interacts_with": list(record.get("interacting_ingredients")
                               or record.get("interacts_with") or []),
    }


def _load_cache_overlay() -> dict:
    """drugs_cache.json varsa okuyup yerleşik katalog üzerine binecek
    kayıtları döndürür. Dosya yoksa veya bozuksa boş sözlük döner (hata vermez)."""
    if not CACHE_PATH.exists():
        return {}
    try:
        raw = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        logging.getLogger(__name__).warning("drugs_cache.json okunamadı: %s", exc)
        return {}

    records = raw.get("drugs") if isinstance(raw, dict) else None
    if not isinstance(records, list):
        return {}

    overlay: dict[str, dict] = {}
    for record in records:
        if isinstance(record, dict):
            internal = _standard_to_internal(record)
            if internal:
                overlay[normalize_name(internal["brand"])] = internal
    return overlay


def _build_drugs() -> dict:
    """Aktif kataloğu üretir: yerleşik veri + (varsa) önbellek binic kayıtları."""
    drugs = {key: dict(value) for key, value in _BUILTIN_DRUGS.items()}
    drugs.update(_load_cache_overlay())
    return drugs


# Aktif ilaç kataloğu (zengin): önbellek varsa onun verisi geçerli, yoksa yerleşik.
DRUGS = _build_drugs()


# ---------------------------------------------------------------------------
# Temel katalog katmanı: backend/data/drugs_tr.json (TİTCK ruhsatlı ürünler)
# ---------------------------------------------------------------------------

def _basic_to_drug(record: dict) -> dict | None:
    """Temel katalog kaydını Drug biçimine çevirir (basic=True + kimlik alanları)."""
    name = str(record.get("name") or "").strip()
    barcode = str(record.get("barcode") or "").strip()
    if not name and not barcode:
        return None
    return {
        "brand": name or barcode,
        "active_ingredient": str(record.get("active_ingredient") or "").strip(),
        "category": "Temel katalog kaydı (ayrıntı yok)",
        "usage": "",
        "side_effects": [],
        "interacts_with": [],
        "basic": True,
        "barcode": barcode,
        "atc": str(record.get("atc") or "").strip(),
        "registrant": str(record.get("registrant") or "").strip(),
        "suspended": bool(record.get("suspended")),
    }


def _load_basic_catalog() -> tuple[list[dict], dict]:
    """drugs_tr.json okuyup Drug biçimli kayıt listesi + meta döndürür.

    Dosya yoksa ya da bozuksa (ör. katalog henüz üretilmediyse) boş liste
    döner — uygulama yalnız zengin katalogla çalışmaya devam eder.
    """
    if not BASIC_PATH.exists():
        return [], {}
    try:
        raw = json.loads(BASIC_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        logging.getLogger(__name__).warning("drugs_tr.json okunamadı: %s", exc)
        return [], {}
    records = raw.get("drugs") if isinstance(raw, dict) else None
    meta = raw.get("meta") if isinstance(raw.get("meta"), dict) else {}
    if not isinstance(records, list):
        return [], meta
    drugs = []
    for record in records:
        if isinstance(record, dict):
            drug = _basic_to_drug(record)
            if drug:
                drugs.append(drug)
    return drugs, meta


# Temel katalog: Drug biçimli kayıtlar + arama dizinleri + meta
BASIC_DRUGS, BASIC_META = _load_basic_catalog()

# Arama dizinleri: normalleştirilmiş ad / etken madde / barkod -> kayıt indeksleri
_BASIC_NAME_INDEX: dict[str, list[int]] = {}
_BASIC_INGREDIENT_INDEX: dict[str, list[int]] = {}
_BASIC_BARCODES: list[str] = []


def _build_basic_indexes() -> None:
    _BASIC_NAME_INDEX.clear()
    _BASIC_INGREDIENT_INDEX.clear()
    _BASIC_BARCODES.clear()
    for i, drug in enumerate(BASIC_DRUGS):
        name_key = normalize_name(drug["brand"])
        if name_key:
            _BASIC_NAME_INDEX.setdefault(name_key, []).append(i)
        ingredient_key = normalize_name(drug["active_ingredient"])
        if ingredient_key:
            _BASIC_INGREDIENT_INDEX.setdefault(ingredient_key, []).append(i)
        _BASIC_BARCODES.append(drug.get("barcode") or "")


_build_basic_indexes()


def reload_drugs() -> int:
    """Zengin ve temel katalogları yeniden okuyup yerinde günceller."""
    fresh = _build_drugs()
    DRUGS.clear()
    DRUGS.update(fresh)
    global BASIC_DRUGS, BASIC_META
    BASIC_DRUGS, BASIC_META = _load_basic_catalog()
    _build_basic_indexes()
    return len(DRUGS)


# ---------------------------------------------------------------------------
# Katalog arama (zengin önce, sonra temel) — GET /drugs için
# ---------------------------------------------------------------------------

def _rich_matches(query_norm: str) -> list[dict]:
    """Zengin katalogda arar: önce ad eşleşmeleri, sonra etken madde."""
    name_hits: list[dict] = []
    exact_hits: list[dict] = []
    for drug in DRUGS.values():
        brand_key = normalize_name(drug["brand"])
        if brand_key and query_norm in brand_key:
            if brand_key == query_norm:
                exact_hits.append(drug)
            else:
                name_hits.append(drug)
    ingredient_hits = []
    if not exact_hits and not name_hits:
        for drug in DRUGS.values():
            for part in drug["active_ingredient"].split("+"):
                part_key = normalize_name(part)
                if part_key and query_norm in part_key:
                    ingredient_hits.append(drug)
                    break
    return exact_hits + name_hits + ingredient_hits


def _basic_matches(query_norm: str, digits: str) -> list[dict]:
    """Temel katalogda arar: ad, etken madde, barkod (öneki)."""
    hits: list[dict] = []
    seen: set[int] = set()

    def _add(indexes: list[int]) -> None:
        for i in indexes:
            if i not in seen:
                seen.add(i)
                hits.append(BASIC_DRUGS[i])

    for key, indexes in _BASIC_NAME_INDEX.items():
        if query_norm in key:
            _add(indexes)
    if not hits:
        for key, indexes in _BASIC_INGREDIENT_INDEX.items():
            if query_norm in key:
                _add(indexes)
    if digits and not hits:
        # Barkod araması: sorgunun rakamları barkodun ön eki olmalı
        for i, barcode in enumerate(_BASIC_BARCODES):
            if barcode and barcode.startswith(digits):
                hits.append(BASIC_DRUGS[i])
        hits = hits[:20]  # kısa barkod ön ekleri çok satır getirebilir
    return hits


def search_drugs(q: str | None, limit: int | None = None) -> list[dict]:
    """Sözleşmedeki arama sırasıyla sonuç üretir.

    q yok: zengin katalogdan ilk limit kayıt. q var: önce zengin (ad, sonra
    etken madde), sonra temel (ad, etken madde, barkod); zengin kayıtlar önce
    gelir. limit varsayılan 50, en çok 50.
    """
    try:
        limit_i = 50 if limit is None else max(1, min(int(limit), 50))
    except (TypeError, ValueError):
        limit_i = 50

    if q is None or not str(q).strip():
        return list(DRUGS.values())[:limit_i]

    query_norm = normalize_name(str(q))
    if not query_norm:
        return []
    digits = "".join(ch for ch in str(q) if ch.isdigit())

    results: list[dict] = []
    seen_brands: set[str] = set()
    for drug in _rich_matches(query_norm):
        key = normalize_name(drug["brand"])
        if key in seen_brands:
            continue
        seen_brands.add(key)
        results.append(drug)
    for drug in _basic_matches(query_norm, digits):
        key = normalize_name(drug["brand"])
        if key in seen_brands:
            continue
        seen_brands.add(key)
        results.append(drug)
    return results[:limit_i]


def catalog_stats() -> dict:
    """/health için katalog istatistikleri."""
    return {
        "rich": len(DRUGS),
        "basic": len(BASIC_DRUGS),
        "basic_generated_at": str(BASIC_META.get("generated_at") or ""),
    }


# ---------------------------------------------------------------------------
# Etkileşim kuralları
# ---------------------------------------------------------------------------

# Tehlike seviyesine göre etkileşim mesaj şablonları
DANGEROUS_INTERACTIONS = {
    # NSAI + kan sulandırıcı / NSAI + NSAI -> kanama riski
    frozenset({"asetilsalisilik asit", "warfarin"}): (
        "major",
        "Kan sulandırıcı etkiler birbirini güçlendirir ve iç kanama riski ciddi şekilde artar.",
    ),
    frozenset({"asetilsalisilik asit", "ibuprofen"}): (
        "major",
        "İbuprofen, aspirinin kan sulandırıcı etkisini azaltır ve mide kanaması riskini artırır.",
    ),
    frozenset({"asetilsalisilik asit", "deksketoprofen"}): (
        "major",
        "İki ilaç birlikte alındığında mide ve bağırsak kanaması riski artar.",
    ),
    frozenset({"asetilsalisilik asit", "naproksen"}): (
        "major",
        "Birlikte kullanımda mide kanaması ve ülser riski belirgin şekilde artar.",
    ),
    frozenset({"ibuprofen", "deksketoprofen"}): (
        "major",
        "İki farklı ağrı kesici (NSAİİ) birlikte kullanılmamalıdır; mide kanaması riski doğar.",
    ),
    frozenset({"ibuprofen", "naproksen"}): (
        "major",
        "İki NSAİİ birlikte alındığında mide kanaması ve böbrek hasarı riski artar.",
    ),
    frozenset({"deksketoprofen", "naproksen"}): (
        "major",
        "İki NSAİİ birlikte alındığında mide kanaması ve böbrek hasarı riski artar.",
    ),
    frozenset({"ibuprofen", "warfarin"}): (
        "major",
        "Warfarin ile birlikte kullanımda kanama riski ciddi ölçüde artar.",
    ),
    frozenset({"deksketoprofen", "warfarin"}): (
        "major",
        "Warfarin ile birlikte kullanımda kanama riski ciddi ölçüde artar.",
    ),
    frozenset({"naproksen", "warfarin"}): (
        "major",
        "Warfarin ile birlikte kullanımda kanama riski ciddi ölçüde artar.",
    ),
    frozenset({"parasetamol", "warfarin"}): (
        "moderate",
        "Uzun süreli kullanımda warfarinin kan sulandırıcı etkisini artırabilir; doktor kontrolü önerilir.",
    ),
    # Beta bloker + kalsiyum kanal blokeri -> kalp ritmi yavaşlaması
    frozenset({"metoprolol", "verapamil"}): (
        "major",
        "Birlikte kullanımda kalp atış hızı ciddi şekilde yavaşlayabilir (bradikardi).",
    ),
    frozenset({"metoprolol", "diltiazem"}): (
        "major",
        "Birlikte kullanımda kalp atış hızı ve tansiyon aşırı düşebilir.",
    ),
    # Diğer bilinen riskler
    frozenset({"lansoprazol", "klopidogrel"}): (
        "moderate",
        "Lansoprazol, klopidogrelin kan sulandırıcı etkisini azaltabilir.",
    ),
    frozenset({"amoksisilin", "metotreksat"}): (
        "moderate",
        "Metotreksatın vücutta birikmesine ve toksik etkiye yol açabilir.",
    ),
    frozenset({"metotreksat", "asetilsalisilik asit"}): (
        "major",
        "Metotreksatın vücuttan atılımı azalır; toksik etki riski artar.",
    ),
    # Yeni eklenen ilaçlar: antibiyotik + warfarin (INR / kanama riski)
    frozenset({"doksisiklin", "warfarin"}): (
        "moderate",
        "Doksisiklin warfarinin kan sulandırıcı etkisini artırabilir; INR takibi önerilir.",
    ),
    frozenset({"azitromisin", "warfarin"}): (
        "moderate",
        "Azitromisin warfarinin etkisini güçlendirebilir; kanama belirtileri izlenmelidir.",
    ),
    frozenset({"klaritromisin", "warfarin"}): (
        "moderate",
        "Klaritromisin warfarin düzeyini yükselterek kanama riski yaratabilir.",
    ),
    frozenset({"metronidazol", "warfarin"}): (
        "major",
        "Metronidazol warfarinin etkisini belirgin şekilde artırır; ciddi kanama riski doğar.",
    ),
    frozenset({"sefuroksim", "warfarin"}): (
        "moderate",
        "Sefuroksim warfarinin etkisini artırabilir; INR kontrolü önerilir.",
    ),
    # Makrolid + statin -> kas yıkımı (rabdomiyoliz) riski
    frozenset({"klaritromisin", "simvastatin"}): (
        "major",
        "Klaritromisin simvastatinin kanda birikmesine yol açarak kas yıkımı (rabdomiyoliz) riski doğurur.",
    ),
    frozenset({"klaritromisin", "atorvastatin"}): (
        "moderate",
        "Klaritromisin atorvastatin düzeyini yükseltebilir; kas ağrısı belirtileri izlenmelidir.",
    ),
    # Doksisiklin + mineraller -> emilim bozulur
    frozenset({"doksisiklin", "demir"}): (
        "moderate",
        "Demir preparatları doksisiklinin emilimini ciddi ölçüde azaltır; en az 2-3 saat arayla alınmalıdır.",
    ),
    # Antihistaminik + alkol
    frozenset({"setirizin", "alkol"}): (
        "moderate",
        "Alkol setirizinin uyuşukluk etkisini artırır; araç kullanımından kaçınılmalıdır.",
    ),
    # PPI + kan sulandırıcı
    frozenset({"esomeprazol", "klopidogrel"}): (
        "moderate",
        "Esomeprazol klopidogrelin kan sulandırıcı etkisini azaltabilir.",
    ),
    frozenset({"metronidazol", "lityum"}): (
        "moderate",
        "Metronidazol lityum düzeyini yükseltebilir; doktor kontrolü gerekir.",
    ),
}

# Bilinen hafif / klinik önemi düşük çiftler (MINOR): birlikte kullanım
# genellikle uygundur; bilgi amaçlı hatırlatma olarak listelenir.
MINOR_INTERACTIONS = {
    frozenset({"parasetamol", "ibuprofen"}): (
        "Parasetamol ve ibuprofenin birlikte kullanımı yaygındır ve genellikle "
        "güvenli kabul edilir; her birinin önerilen doz aralığına uyulmalıdır."
    ),
    frozenset({"parasetamol", "amoksisilin"}): (
        "Parasetamol ile amoksisilin arasında bilinen klinik önemi yüksek bir "
        "etkileşim yoktur."
    ),
    frozenset({"parasetamol", "azitromisin"}): (
        "Parasetamol ile azitromisin arasında bilinen klinik önemi yüksek bir "
        "etkileşim yoktur."
    ),
    frozenset({"parasetamol", "sefuroksim"}): (
        "Parasetamol ile sefuroksim arasında bilinen klinik önemi yüksek bir "
        "etkileşim yoktur."
    ),
    frozenset({"setirizin", "parasetamol"}): (
        "Setirizin ile parasetamol arasında bilinen önemli bir etkileşim yoktur."
    ),
}

# ---------------------------------------------------------------------------
# Arama / eşleştirme yardımcıları
# ---------------------------------------------------------------------------

def get_drug(key: str):
    """Marka adına göre ilaç kaydını döndürür (bulunamazsa None)."""
    return DRUGS.get(normalize_name(key))

def all_drugs() -> list:
    """Kayıtlı tüm ilaçların listesini döndürür."""
    return list(DRUGS.values())

def active_ingredients(key: str) -> list:
    """Bir ilacın etken maddelerini normalleştirilmiş liste olarak döndürür."""
    drug = get_drug(key)
    if not drug:
        return []
    parts = [p.strip() for p in drug["active_ingredient"].split("+")]
    normalized = []
    for part in parts:
        n = normalize_name(part)
        normalized.append(SYNONYMS.get(n, n))
    return normalized


# ---------------------------------------------------------------------------
# İsim çözümleme + etkileşim tarama
# (main.py /check-interactions ve chatbot.py /chat ortak kullanır —
#  mantık tek yerde durur, iki endpoint aynı sonuçları üretir.)
# ---------------------------------------------------------------------------

def resolve_drug_key(name: str) -> str | None:
    """Marka adı veya etken madde verilen ismi ilaç anahtarına çevirir.

    Arama her çağrıda canlı DRUGS kataloğu üzerinden yapılır; böylece
    /sync-drugs ile sonradan eklenen ilaçlar da bulunabilir.
    """
    n = normalize_name(name)
    if not n:
        return None
    n = SYNONYMS.get(n, n)

    # Kesin eşleşme: marka adı veya etken madde parçaları
    for key, drug in DRUGS.items():
        if normalize_name(drug["brand"]) == n:
            return key
        for part in drug["active_ingredient"].split("+"):
            if normalize_name(part) == n:
                return key

    # Fuzzy fallback
    keys = {normalize_name(d["brand"]): k for k, d in DRUGS.items()}
    result = process.extractOne(n, keys.keys(), scorer=fuzz.ratio, score_cutoff=75)
    if result:
        return keys[result[0]]
    return None


def entry_ingredients(name: str) -> tuple[str, list[str], list[str]]:
    """
    Kullanıcının verdiği isimden (marka veya etken madde) çözümlenmiş bilgi üretir.

    Döner: (etiket, etken madde listesi, etkileşim listesi)
    Etiket: veritabanında varsa marka adı, yoksa ham giriş metni.
    """
    key = resolve_drug_key(name)
    if key:
        drug = DRUGS[key]
        interactions = [SYNONYMS.get(normalize_name(i), normalize_name(i))
                        for i in drug["interacts_with"]]
        return drug["brand"], active_ingredients(key), interactions
    # Veritabanında olmayan madde (ör. warfarin) -> doğrudan etken madde sayılır
    n = normalize_name(name)
    n = SYNONYMS.get(n, n)
    return name.strip(), [n], []


def find_interactions(names: list) -> tuple[list, list]:
    """İsim listesindeki ilaçlar arasındaki etkileşimleri tarar.

    Dönen: (resolved, interactions)
        resolved     : [(etiket, [etken maddeler], [etkileşim listesi]), ...]
        interactions : tespit edilen etkileşim kayıtları (sözlük listesi)
    """
    resolved = []
    for name in names:
        entry = entry_ingredients(name)
        if entry[1]:
            resolved.append(entry)

    interactions = []
    seen = set()
    for (label_a, ings_a, inter_a), (label_b, ings_b, inter_b) in combinations(resolved, 2):
        for ing_a in ings_a:
            for ing_b in ings_b:
                # 1) Bilinen riskli çiftler tablosu (major / moderate kayıtları)
                pair = frozenset({ing_a, ing_b})
                if ing_a != ing_b and pair in DANGEROUS_INTERACTIONS:
                    severity, message = DANGEROUS_INTERACTIONS[pair]
                # 2) Aynı etken madde iki kez (doz aşımı riski) -> MAJOR
                elif ing_a == ing_b:
                    severity = "major"
                    message = (
                        "Bu iki ilaç aynı etken maddeyi içerir; birlikte alınması "
                        "doz aşımı riski yaratır."
                    )
                # 3) İlaç kayıtlarındaki etkileşim listeleri -> MODERATE
                elif ing_b in inter_a or ing_a in inter_b:
                    severity = "moderate"
                    message = (
                        "Bu iki ilaç birlikte kullanıldığında birbirinin etkisini "
                        "değiştirebilir ve dikkat gerektiren yan etki riski doğabilir."
                    )
                # 4) Bilinen hafif çiftler -> MINOR (bilgi amaçlı)
                elif ing_a != ing_b and pair in MINOR_INTERACTIONS:
                    severity = "minor"
                    message = MINOR_INTERACTIONS[pair]
                else:
                    continue

                sig = (label_a, label_b, ing_a, ing_b)
                if sig in seen:
                    continue
                seen.add(sig)
                prefix = "Bilgi:" if severity == "minor" else "Dikkat!"
                interactions.append({
                    "drug_a": label_a,
                    "drug_b": label_b,
                    "ingredient_a": ing_a,
                    "ingredient_b": ing_b,
                    "severity": severity,
                    "message": message,
                    "tts_message": (
                        f"{prefix} {label_a} ve {label_b} birlikte kullanıldığında "
                        f"{message} Lütfen doktorunuza veya eczacınıza danışın."
                    ),
                })
    return resolved, interactions


# ---------------------------------------------------------------------------
# Kapsam raporu: rich_checked / uncovered (POST /check-interactions için)
# ---------------------------------------------------------------------------

def _known_ingredient_vocabulary() -> set[str]:
    """Etkileşim kurallarında adı geçen tüm etken maddelerin kümesi.

    Katalogda zengin kaydı olmayan bir giriş (ör. "warfarin") bu kümede
    varsa etkileşim kontrolüne katılabilen "bilinen madde" sayılır; yoksa
    ilaç adı çözülememiş demektir ve "uncovered" listesine girer.
    """
    vocab: set[str] = set()
    for pair in DANGEROUS_INTERACTIONS:
        vocab.update(pair)
    for pair in MINOR_INTERACTIONS:
        vocab.update(pair)
    for key, value in SYNONYMS.items():
        vocab.add(key)
        vocab.add(value)
    for drug in DRUGS.values():
        for part in drug["active_ingredient"].split("+"):
            if part.strip():
                vocab.add(normalize_name(part))
        for item in drug["interacts_with"]:
            vocab.add(normalize_name(item))
    return vocab


KNOWN_INGREDIENTS = _known_ingredient_vocabulary()


def interaction_report(names: list) -> dict:
    """POST /check-interactions raporunu üretir.

    Döndürür:
        resolved     : [(etiket, [etken maddeler], [etkileşim listesi]), ...]
        interactions : tespit edilen etkileşim kayıtları
        rich_checked : zengin katalogdan çözümlenen ilaç sayısı
        uncovered    : etkileşim verisi olmayan ilaç adları (yalnız temel
                       katalogda olanlar ya da hiç çözülemeyenler)
    """
    resolved, interactions = find_interactions(names)

    rich_checked = 0
    uncovered: list[str] = []
    seen_uncovered: set[str] = set()
    for name in names:
        if not isinstance(name, str) or not name.strip():
            continue
        raw = name.strip()
        key = resolve_drug_key(raw)
        if key:
            rich_checked += 1
            continue
        normalized = normalize_name(raw)
        normalized = SYNONYMS.get(normalized, normalized)
        if normalized in KNOWN_INGREDIENTS:
            # Bilinen bir etken madde adı: kural tablosu üzerinden kontrol edilir
            continue
        if normalized not in seen_uncovered:
            seen_uncovered.add(normalized)
            uncovered.append(raw)

    return {
        "resolved": resolved,
        "interactions": interactions,
        "rich_checked": rich_checked,
        "uncovered": uncovered,
    }

