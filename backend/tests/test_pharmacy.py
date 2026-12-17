# -*- coding: utf-8 -*-
"""Eczane modülü testleri: Haversine yakınlık + opening_hours ayrıştırma.

Gerçek pharmacies_istanbul.json dosyası kullanılır; ağ çağrısı yapılmaz.
"""

from datetime import datetime

from app import pharmacy_data


# ---------------------------------------------------------------------------
# opening_hours ayrıştırıcı
# ---------------------------------------------------------------------------

def _at(hour: int, minute: int = 0, weekday: int = 2):
    """Sabit bir an: 2026-12-02 Çarşamba (weekday=2) saat hour:minute."""
    base = datetime(2026, 12, 2, hour, minute)  # Çarşamba
    shift = (weekday - base.weekday()) % 7
    from datetime import timedelta

    return base + timedelta(days=shift)


def test_24_7_kaydi():
    is_24h, open_now, hours, _o, _c = pharmacy_data.parse_opening_hours("24/7", _at(3))
    assert is_24h is True
    assert open_now is True  # gece 03:00'te bile açık
    assert hours == "7/24"


def test_hafta_ici_kurali():
    # Çarşamba 10:00 -> açık
    is_24h, open_now, hours, opens, closes = pharmacy_data.parse_opening_hours(
        "Mo-Fr 09:00-19:00", _at(10)
    )
    assert (is_24h, open_now, hours) == (False, True, "09:00–19:00")
    assert (opens, closes) == ("09:00", "19:00")
    # Cumartesi 10:00 -> kural bugüne düşmez: kapalı, saat aralığı boş
    _i, open_sat, hours_sat, _o2, _c2 = pharmacy_data.parse_opening_hours(
        "Mo-Fr 09:00-19:00", _at(10, weekday=5)
    )
    assert open_sat is False
    assert hours_sat == ""


def test_coklu_kural_hafta_ici_hafta_sonu():
    oh = "Mo-Sa 09:00-19:00; Su 10:00-18:00"
    _i, open_wed, hours_wed, _o, _c = pharmacy_data.parse_opening_hours(oh, _at(10))
    assert open_wed is True and hours_wed == "09:00–19:00"
    _i, open_sun, hours_sun, opens_sun, closes_sun = pharmacy_data.parse_opening_hours(
        oh, _at(11, weekday=6)
    )
    assert open_sun is True
    assert hours_sun == "10:00–18:00"
    assert (opens_sun, closes_sun) == ("10:00", "18:00")


def test_gun_belirtilmeyen_kural_hergune_uyar():
    _i, open_now, hours, _o, _c = pharmacy_data.parse_opening_hours(
        "09:00-19:00", _at(20)  # 20:00 -> kapalı
    )
    assert open_now is False and hours == "09:00–19:00"


def test_gece_yarisini_asan_aralik():
    _i, open_late, _h, _o, _c = pharmacy_data.parse_opening_hours(
        "Mo 22:00-02:00", _at(23, weekday=0)  # Pazartesi 23:00
    )
    assert open_late is True
    _i, open_morning, _h2, _o2, _c2 = pharmacy_data.parse_opening_hours(
        "Mo 22:00-02:00", _at(9, weekday=0)
    )
    assert open_morning is False


def test_taninmayan_biçim_bilinmiyor_doner():
    for raw in ("", "By appointment", "randevuyla", "PH Mo-Fr 09:00-19:00; PH off"):
        is_24h, open_now, hours, _o, _c = pharmacy_data.parse_opening_hours(raw, _at(10))
        assert open_now is None, f"{raw!r} ayrıştırılmamalı (open_now=None)"
        assert hours == ""


# ---------------------------------------------------------------------------
# Yakınlık araması (gerçek katalog)
# ---------------------------------------------------------------------------

def test_katalog_yuklendi():
    assert pharmacy_data.catalog_count() >= 4000, "İstanbul eczane katalogu eksik"


def test_mesafeye_gore_sirali_sonuc():
    result = pharmacy_data.find_nearby_pharmacies(lat=41.0, lon=28.9, limit=5)
    assert result["count"] == 5
    assert result["source"] == "openstreetmap"
    assert "openstreetmap.org/copyright" in result["attribution"]
    assert result["duty_list_url"] == "https://www.istanbuleczaciodasi.org.tr/nobetci-eczane/"
    distances = [p["distance_km"] for p in result["pharmacies"]]
    assert all(d is not None for d in distances)
    assert distances == sorted(distances), "mesafeler artan sırada olmalı"


def test_limit_ust_siniri():
    result = pharmacy_data.find_nearby_pharmacies(lat=41.0, lon=28.9, limit=100)
    assert result["count"] <= 50


def test_nobetci_etiketi_konulmaz():
    result = pharmacy_data.find_nearby_pharmacies(lat=41.0, lon=28.9, limit=50)
    for p in result["pharmacies"]:
        assert "nöbetçi" not in p["status_note"].lower()
        assert not any("nobet" in str(v).lower() for k, v in p.items() if isinstance(v, str))


def test_isimle_arama():
    # Katalogdan gerçek bir eczane adı seçip onunla arama yap
    sample_name = next(
        (p["name"] for p in pharmacy_data._PHARMACIES if p.get("name")), None
    )
    if not sample_name:
        return
    result = pharmacy_data.find_nearby_pharmacies(query=sample_name[:12])
    assert result["count"] >= 1
    assert any(sample_name[:12].lower() in p["name"].lower() for p in result["pharmacies"])


def test_open_now_null_veya_bool():
    """open_now yalnız True/False/None olabilir; saatli kayıtlarda tutarlı."""
    result = pharmacy_data.find_nearby_pharmacies(limit=50)
    for p in result["pharmacies"]:
        assert p["open_now"] in (True, False, None)
        if p["is_24h"]:
            assert p["hours"] == "7/24"
            assert p["open_now"] is True


def test_gecersiz_koordinat_patlamaz():
    result = pharmacy_data.find_nearby_pharmacies(lat=999, lon=-9999, limit=3)
    assert result["count"] <= 3
