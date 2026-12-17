# -*- coding: utf-8 -*-
"""Katalog arama + etkileşim kapsamı testleri.

Bu testler backend/data/ altındaki gerçek veri dosyalarını kullanır
(drugs_cache.json, drugs_tr.json); ağ çağrısı yapılmaz.
"""

import pytest

from app import drug_data


def test_turkce_i_i_duyarsiz_normallestirme():
    """PAROL/parol, İLAÇ/ilac büyük-küçük harf ve I/İ duyarsız eşleşmeli."""
    assert drug_data.normalize_name("PAROL") == drug_data.normalize_name("parol")
    assert drug_data.normalize_name("İLAÇ") == drug_data.normalize_name("ilac")
    # Python'un düz lower()'ı "İ"yi iki kod noktasına ayırır; bizim
    # normalleştiricimiz bunu yapmamalı.
    assert "̇" not in drug_data.normalize_name("İLAÇ")
    assert drug_data.normalize_name("CORASPIN") == "coraspin"


def test_zengin_katalog_once_gelir():
    """'parol' araması önce zengin katalog kaydını döndürür (usage dolu)."""
    results = drug_data.search_drugs("parol")
    assert results, "Parol bulunamadı"
    first = results[0]
    assert normalize(first["brand"]) == "parol"
    assert "basic" not in first or first.get("basic") is not True
    assert first["usage"]  # zengin kayıt kullanım metni içerir


def test_buyuk_harf_ve_turkce_karakterle_arama():
    results = drug_data.search_drugs("PAROL")
    assert results and normalize(results[0]["brand"]) == "parol"
    # Zengin katalogdaki bir etken madde: ASETİLSALİSİLİK (İ harfli)
    results2 = drug_data.search_drugs("CORASPIN")
    assert results2 and normalize(results2[0]["brand"]) == "coraspin"


def test_temel_katalogdan_bulma():
    """Temel katalogdaki bir ilaç basic:true ile döner, alanlar boş şablon."""
    drug = _first_basic_by_name("Oxyline")
    if drug is None:
        pytest.skip("Oxyline temel katalogda yok (haftalık liste değişebilir)")
    assert drug["basic"] is True
    assert drug["usage"] == ""
    assert drug["side_effects"] == []
    assert drug["interacts_with"] == []
    assert drug["barcode"].isdigit()
    assert isinstance(drug["suspended"], bool)


def test_barkod_on_ekle_arama():
    """Barkodun ilk birkaç hanesiyle arama temel katalogdan kayıt döndürür."""
    digits_prefix = "8699"
    results = drug_data.search_drugs(digits_prefix)
    assert results, "8699 ön eki hiçbir kayıt bulunamadı"
    assert all(r.get("barcode", "").startswith(digits_prefix) for r in results)


def test_limit_siniri():
    assert len(drug_data.search_drugs(None, 10)) <= 10
    assert len(drug_data.search_drugs("a", 3)) <= 3
    # en çok 50
    assert len(drug_data.search_drugs("a", 500)) <= 50


def test_katalog_istatistikleri():
    stats = drug_data.catalog_stats()
    assert stats["rich"] >= 400          # zengin katalog
    assert stats["basic"] >= 20000       # temel katalog (TİTCK tam liste)
    assert stats["basic_generated_at"]   # meta dolu


def test_etkileşim_uncovered_rapor():
    """Parol (zengin) + katalogda olmayan ad -> uncovered listesinde."""
    report = drug_data.interaction_report(["Parol", "XGibilerdenİlaç123"])
    assert report["rich_checked"] >= 1
    assert "XGibilerdenİlaç123" in report["uncovered"]
    assert report["interactions"] == []


def test_etkileşim_bilinen_etken_madde_kapsanir():
    """'warfarin' zengin kayıt değil ama bilinen etken madde: uncovered değil."""
    report = drug_data.interaction_report(["Coumadin", "warfarin"])
    assert report["uncovered"] == []
    assert report["rich_checked"] >= 1
    assert report["interactions"], "warfarin + Coumadin çakışması bulunmalı"


def test_etkileşim_zengin_cift_bulur():
    report = drug_data.interaction_report(["Parol", "Coumadin"])
    assert report["rich_checked"] == 2
    assert report["uncovered"] == []
    assert report["interactions"], "Parol + Coumadin (parasetamol+warfarin) kayıtlı olmalı"


def _first_basic_by_name(name: str):
    key = drug_data.normalize_name(name)
    for drug in drug_data.BASIC_DRUGS:
        if drug_data.normalize_name(drug["brand"]) == key:
            return drug
    return None


def normalize(text: str) -> str:
    return drug_data.normalize_name(text)
