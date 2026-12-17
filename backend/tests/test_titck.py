# -*- coding: utf-8 -*-
"""TİTCK istemcisi testleri — sahte JSON/HTML ile ayrıştırma denir.

Ağ çağrısı yapılmaz: istek katmanı monkeypatch ile değiştirilir.
"""

import pytest

from app import titck_client


@pytest.fixture(autouse=True)
def _reset_rate_state(monkeypatch, tmp_path):
    """İstemci başı hız sayacını sıfırla; önbelleği geçici dizine yönlendir."""
    titck_client._request_times.clear()
    monkeypatch.setattr(titck_client, "_session", None)
    monkeypatch.setattr(titck_client, "_token", None)
    monkeypatch.setattr(titck_client, "CACHE_PATH", tmp_path / "titck_cache.json")
    monkeypatch.setattr(titck_client, "_cache", None)


def test_token_html_input_etiketinden_cikarilir():
    html = (
        '<form action="/getkubktviewdatatable" method="post">'
        '<input type="hidden" name="_token" value="abc123XYZ">'
        '<input type="text" name="q">'
        "</form>"
    )
    assert titck_client._extract_token(html) == "abc123XYZ"


def test_token_meta_etiketinden_cikarilir():
    html = '<meta name="_token" content="meta-token-42">'
    assert titck_client._extract_token(html) == "meta-token-42"


def test_token_js_yapilandirmasindan_cikarilir():
    """Portal sayfasında token JS nesnesi içinde '_token: "..."' biçimindedir."""
    html = (
        "var options = { processing: true, serverSide: true, "
        '_token: "KaG3mjfHuNOZUUtF7hbns3mjNLdCEBPNEi3tQyrt", '
        '"columns": [{data: "name"}] };'
    )
    assert titck_client._extract_token(html) == "KaG3mjfHuNOZUUtF7hbns3mjNLdCEBPNEi3tQyrt"
    assert titck_client._extract_token("_token : 'tek-tirnak'") == "tek-tirnak"


def test_token_yoksa_none_doner():
    assert titck_client._extract_token("<html><body>yok</body></html>") is None


def test_pdf_baglantisi_href_ayristirilir():
    cell = (
        '<a href="https://www.titck.gov.tr/storage/Archive/2020/kub/parol.pdf" '
        'target="_blank">KÜB</a>'
    )
    url = titck_client._parse_pdf_link(cell)
    assert url == "https://www.titck.gov.tr/storage/Archive/2020/kub/parol.pdf"


def test_goreceli_pdf_yolu_mutlak_yapilir():
    cell = '<a href="/storage/Archive/2021/kt/ilac.pdf">KT</a>'
    url = titck_client._parse_pdf_link(cell)
    assert url == "https://www.titck.gov.tr/storage/Archive/2021/kt/ilac.pdf"


def test_pdf_baglantisi_yoksa_bos_doner():
    assert titck_client._parse_pdf_link("PDF yok") == ""
    assert titck_client._parse_pdf_link("") == ""


def test_satir_sozlesme_semasina_cevirilir():
    row = {
        "name": "CORASPIN 100 MG ENTERİK KAPLI TABLET",
        "element": "ASETİLSALİSİLİK ASİT",
        "firmName": "BAYER TÜRK KİMYA SAN. LTD. ŞTİ.",
        "confirmationDateKub": "25/09/2026",
        "confirmationDateKt": "25/09/2026",
        "documentPathKub": '<a href="https://www.titck.gov.tr/storage/kub.pdf">KÜB</a>',
        "documentPathKt": '<a href="https://www.titck.gov.tr/storage/kt.pdf">KT</a>',
    }
    mapped = titck_client._map_row(row)
    assert mapped == {
        "name": "CORASPIN 100 MG ENTERİK KAPLI TABLET",
        "active_ingredient": "ASETİLSALİSİLİK ASİT",
        "firm": "BAYER TÜRK KİMYA SAN. LTD. ŞTİ.",
        "kub_date": "25/09/2026",
        "kt_date": "25/09/2026",
        "kub_pdf_url": "https://www.titck.gov.tr/storage/kub.pdf",
        "kt_pdf_url": "https://www.titck.gov.tr/storage/kt.pdf",
    }


def test_form_portalin_tablo_ayarlarina_uyar():
    """Form, kubkt sayfasındaki DataTables isteğiyle aynı alan kümesidir.

    Sıralama 4. sütuna (confirmationDateKt) göre azalandır, son iki sütun
    (PDF bağlantıları) sıralanamaz. Bu biçimden sapınca portal 500 döner.
    """
    form = titck_client._build_form("tok", "coraspin")
    assert form["_token"] == "tok"
    assert form["search[value]"] == "coraspin"
    assert form["order[0][column]"] == "4"
    assert form["order[0][dir]"] == "desc"
    for i, field in enumerate(titck_client.COLUMN_FIELDS):
        assert form[f"columns[{i}][data]"] == field
        assert form[f"columns[{i}][orderable]"] == (
            "false" if i in titck_client.NON_ORDERABLE_COLUMNS else "true"
        )
    assert "columns[7][data]" not in form
    assert titck_client.AJAX_HEADERS["X-Requested-With"] == "XMLHttpRequest"


def test_search_kisa_sorgu_gecersiz_doner():
    result = titck_client.search("a", client_id="t1")
    assert result["ok"] is False
    assert result["error"] == "invalid"


def test_search_basarili_sorgu_sonuc_doner(monkeypatch):
    rows = [
        {
            "name": "PAROL 500 MG TABLET",
            "element": "PARASETAMOL",
            "firmName": "ATABAY",
            "confirmationDateKub": "01/01/2026",
            "confirmationDateKt": "01/01/2026",
            "documentPathKub": '<a href="https://www.titck.gov.tr/storage/a.pdf">K</a>',
            "documentPathKt": '<a href="https://www.titck.gov.tr/storage/b.pdf">K</a>',
        }
    ]
    monkeypatch.setattr(
        titck_client,
        "_search_attempt",
        lambda q: [titck_client._map_row(r) for r in rows],
    )
    result = titck_client.search("parol", client_id="t1")
    assert result["ok"] is True
    assert result["cached"] is False
    assert result["results"][0]["active_ingredient"] == "PARASETAMOL"


def test_search_sonuc_yoksa_not_found(monkeypatch):
    monkeypatch.setattr(titck_client, "_search_attempt", lambda q: [])
    result = titck_client.search("zzzdeneme", client_id="t1")
    assert result["ok"] is False
    assert result["error"] == "not_found"


def test_search_ogeler_24_saat_onbellekten_doner(monkeypatch):
    monkeypatch.setattr(titck_client, "_search_attempt", lambda q: [])
    first = titck_client.search("onbellektest", client_id="t1")
    assert first["error"] == "not_found"

    monkeypatch.setattr(
        titck_client, "_cache_get", lambda key: {"ts": 0, "results": [{"name": "X"}]}
    )
    second = titck_client.search("onbellektest", client_id="t1")
    assert second["ok"] is True
    assert second["cached"] is True


def test_hiz_siniri_dakikada_iki_istek():
    """Aynı istemciden 3. istek reddedilir (rate_limited)."""
    assert titck_client._allow_request("ip1") is True
    assert titck_client._allow_request("ip1") is True
    assert titck_client._allow_request("ip1") is False
    assert titck_client._allow_request("ip2") is True  # başka istemci etkilenmez


def test_portal_ulasilamazsa_unavailable_doner(monkeypatch):
    """Ağ hatasında tek yeniden deneme sonra error=unavailable."""
    attempts = {"count": 0}

    def failing_attempt(q):
        attempts["count"] += 1
        raise ConnectionError("portal yanıt vermiyor")

    monkeypatch.setattr(titck_client, "_search_attempt", failing_attempt)
    result = titck_client.search("coraspin", client_id="t1")
    assert result["ok"] is False
    assert result["error"] == "unavailable"
    assert result["message"] == titck_client.UNAVAILABLE_MESSAGE
    assert attempts["count"] == 2  # belirteç yenileme sonrası tek deneme
