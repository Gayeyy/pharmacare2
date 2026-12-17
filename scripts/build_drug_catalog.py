# -*- coding: utf-8 -*-
"""
build_drug_catalog.py — TİTCK "Ruhsatlı Ürünler Listesi"nden temel ilaç
katalogunu (backend/data/drugs_tr.json) üretir.

Kaynak: https://www.titck.gov.tr/dinamikmodul/85
Sayfada haftalık yayımlanan XLSX dosyalarının bağlantıları bulunur; en son
tarihli olanı indirilir (giriş gerekmez, yaklaşık 3,5 MB), openpyxl ile
okunur ve sözleşmedeki şemaya çevrilir.

Kaynak sütunlar:
    SIRA NO, BARKOD, ÜRÜN ADI, ETKİN MADDE, ATC KODU, RUHSAT SAHİBİ,
    RUHSAT TARİHİ, RUHSAT NUMARASI, DEĞİŞİKLİK, DEĞİŞİKLİK TARİHİ,
    ASKIYA ALINMA TARİHİ

Çıktı şeması (docs/api-contract.md ile birebir):
    {
      "meta": {"source", "source_url", "generated_at", "count"},
      "drugs": [{"barcode", "name", "active_ingredient", "atc",
                 "registrant", "license_no", "suspended"}]
    }

Kibarlık kuralı: TİTCK'ya sayfa için 1 + indirme için en fazla 2 deneme
(toplamda en fazla 3 istek) atılır.

Kullanım (proje kökünden):
    backend/.venv/bin/python scripts/build_drug_catalog.py
"""

import datetime as _dt
import json
import re
import sys
import tempfile
from pathlib import Path

import httpx

# Proje kökleri: betik scripts/ altında durur; çıktı backend/data altına yazılır.
ROOT = Path(__file__).resolve().parent.parent
BACKEND_DATA = ROOT / "backend" / "data"
OUTPUT_PATH = BACKEND_DATA / "drugs_tr.json"

PAGE_URL = "https://www.titck.gov.tr/dinamikmodul/85"
# Kullanıcı adı (User-Agent): uygulamayı tanıtır, sorumlu kişi bulunabilir olsun.
USER_AGENT = "PharmaCare-BitirmeProjesi/1.0 (PharmaCare ilac takip asistani; katalog uretimi)"
REQUEST_TIMEOUT = 120.0

# Sayfadaki XLSX bağlantılarında tarih, dosya adının içinde yer alır:
#   RuhsatlBeeriTbbirnlerListesi04.12.2026_<uuid>.xlsx
_DATE_RE = re.compile(r"Listesi(\d{2}\.\d{2}\.\d{4})_", re.IGNORECASE)
_XLSX_RE = re.compile(r"https?://[^\s\"'<>]+\.xlsx", re.IGNORECASE)

# Kaynak sütun başlıkları (Türkçe; dosyada büyük harfle yazılır)
COL_BARCODE = "BARKOD"
COL_NAME = "ÜRÜN ADI"
COL_ACTIVE = "ETKİN MADDE"
COL_ATC = "ATC KODU"
COL_REGISTRANT = "RUHSAT SAHİBİ"
COL_LICENSE = "RUHSAT NUMARASI"
COL_SUSPENDED = "ASKIYA ALINMA TARİHİ"


def _cell_str(value) -> str:
    """Excel hücresini temiz metne çevirir; None/boş için '' döner."""
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def _barcode_str(value) -> str:
    """Barkodu güvenli metne çevirir: sayısal geldiyse ondalık/sıfır kaybı olmasın.

    Excel barkodu genelde 13-14 haneli sayı olarak saklar (8699541000014.0
    gibi); int'e çevrilip metne alınır. Metin geldiyse olduğu gibi korunur
    (başındaki sıfırlar kaybolmaz).
    """
    if value is None:
        return ""
    if isinstance(value, bool):  # Excel TRUE/FALSE hücreleri bool sayılır
        return ""
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if value.is_integer():
            return str(int(value))
        return str(value).strip()
    return str(value).strip()


def _suspended(value) -> bool:
    """ASKIYA ALINMA TARİHİ hücresi doluysa ürün askıdadır."""
    return _cell_str(value) != ""


def find_latest_xlsx_url(page_html: str) -> str | None:
    """Sayfa HTML'indeki XLSX bağlantılarından en son tarihli olanı döndürür."""
    best_url: str | None = None
    best_date: _dt.date | None = None
    for match in _XLSX_RE.finditer(page_html):
        url = match.group(0)
        date_match = _DATE_RE.search(url)
        if not date_match:
            continue
        try:
            day, month, year = (int(p) for p in date_match.group(1).split("."))
            file_date = _dt.date(year, month, day)
        except ValueError:
            continue
        if best_date is None or file_date > best_date:
            best_date = file_date
            best_url = url
    return best_url


def fetch_latest_xlsx(tmp_dir: Path) -> tuple[Path, str]:
    """Sayfayı çekip en son XLSX'i indirir; (dosya_yolu, url) döndürür.

    TİTCK kibar kullanım: sayfa için 1, indirme için en fazla 2 deneme.
    """
    headers = {"User-Agent": USER_AGENT}
    with httpx.Client(headers=headers, timeout=REQUEST_TIMEOUT, follow_redirects=True) as client:
        page = client.get(PAGE_URL)
        page.raise_for_status()
        url = find_latest_xlsx_url(page.text)
        if not url:
            raise RuntimeError("Sayfada tarihli bir XLSX bağlantısı bulunamadı.")

        target = tmp_dir / "ruhsatli_urunler.xlsx"
        last_error: Exception | None = None
        for attempt in range(2):  # kibarlık: en fazla 2 indirme denemesi
            try:
                response = client.get(url)
                response.raise_for_status()
                target.write_bytes(response.content)
                return target, url
            except httpx.HTTPError as exc:
                last_error = exc
                if response.status_code in (403, 429):
                    # Zorlama yok: engel/captcha görürsen bir kez daha deneme
                    # yapılmaz; doğrudan hata raporlanır.
                    break
        raise RuntimeError(f"XLSX indirilemedi: {url} ({last_error})")


def parse_xlsx(xlsx_path: Path) -> list[dict]:
    """Excel dosyasını okuyup sözleşme şemasındaki kayıt listesini üretir."""
    from openpyxl import load_workbook  # yalnız bu betikte gerekiyor

    workbook = load_workbook(xlsx_path, read_only=True, data_only=True)
    sheet = workbook.active
    rows = sheet.iter_rows(values_only=True)

    # Başlık satırını bul: ilk 10 satır içinde "BARKOD" geçen satır.
    header_row: list | None = None
    columns: dict[str, int] = {}
    for _ in range(10):
        candidate = next(rows, None)
        if candidate is None:
            break
        cells = [_cell_str(c).upper() for c in candidate]
        if COL_BARCODE in cells:
            header_row = candidate
            columns = {cell.upper(): i for i, cell in enumerate(cells) if cell}
            break
    if header_row is None:
        raise RuntimeError("Başlık satırı ('BARKOD' sütunu) bulunamadı.")

    def col(name: str) -> int:
        idx = columns.get(name)
        return -1 if idx is None else idx

    idx_barcode, idx_name = col(COL_BARCODE), col(COL_NAME)
    idx_active, idx_atc = col(COL_ACTIVE), col(COL_ATC)
    idx_registrant, idx_license = col(COL_REGISTRANT), col(COL_LICENSE)
    idx_suspended = col(COL_SUSPENDED)

    drugs: list[dict] = []
    for row in rows:
        name = _cell_str(row[idx_name]) if idx_name < len(row) else ""
        barcode = _barcode_str(row[idx_barcode]) if 0 <= idx_barcode < len(row) else ""
        if not name and not barcode:
            continue  # tamamen boş satır
        drugs.append({
            "barcode": barcode,
            "name": name,
            "active_ingredient": (
                _cell_str(row[idx_active]) if 0 <= idx_active < len(row) else ""
            ),
            "atc": _cell_str(row[idx_atc]) if 0 <= idx_atc < len(row) else "",
            "registrant": (
                _cell_str(row[idx_registrant]) if 0 <= idx_registrant < len(row) else ""
            ),
            "license_no": (
                _cell_str(row[idx_license]) if 0 <= idx_license < len(row) else ""
            ),
            "suspended": bool(
                idx_suspended >= 0 and idx_suspended < len(row) and _suspended(row[idx_suspended])
            ),
        })
    workbook.close()
    return drugs


def main() -> int:
    print("[1/3] TİTCK sayfası okunuyor ve en son XLSX bulunuyor...")
    tmp_dir = Path(tempfile.mkdtemp(prefix="pharmacare_titck_"))
    try:
        xlsx_path, source_url = fetch_latest_xlsx(tmp_dir)
        size_kb = xlsx_path.stat().st_size / 1024
        print(f"      indirildi: {source_url}")
        print(f"      boyut: {size_kb:.0f} KB (geçici dizin: {tmp_dir})")

        print("[2/3] Excel okunuyor...")
        drugs = parse_xlsx(xlsx_path)
    finally:
        # Geçici dizindeki indirilen dosya güvenilmeyen veridir; işlenince silinir.
        if tmp_dir.exists():
            for leftover in tmp_dir.glob("*"):
                leftover.unlink(missing_ok=True)
            tmp_dir.rmdir()

    payload = {
        "meta": {
            "source": "TİTCK Ruhsatlı Ürünler Listesi",
            "source_url": source_url,
            "generated_at": _dt.date.today().isoformat(),
            "count": len(drugs),
        },
        "drugs": drugs,
    }

    print("[3/3] JSON yazılıyor...")
    BACKEND_DATA.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(
        json.dumps(payload, ensure_ascii=False), encoding="utf-8"
    )

    # --- Rapor -------------------------------------------------------------
    suspended_count = sum(1 for d in drugs if d["suspended"])
    print()
    print("=== ÖZET ===")
    print(f"Kaynak          : {source_url}")
    print(f"Çıktı           : {OUTPUT_PATH} ({OUTPUT_PATH.stat().st_size / 1024:.0f} KB)")
    print(f"Kayıt sayısı    : {len(drugs)}")
    print(f"Askıdaki kayıt  : {suspended_count}")
    if drugs:
        print(f"İlk kayıt       : {json.dumps(drugs[0], ensure_ascii=False)}")
        print(f"Son kayıt       : {json.dumps(drugs[-1], ensure_ascii=False)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
