# -*- coding: utf-8 -*-
"""API uç testleri (TestClient, ağ çağrısı yok).

Kapsam: /health, /drugs, /check-interactions (+uncovered), /chat (izinsiz),
/chat/status, /nearby-pharmacies, /scan boyut-tür reddi, giriş hız sınırı.
"""

import pytest
from fastapi.testclient import TestClient

from app import llm_chain, main
from app.main import app

client = TestClient(app)


@pytest.fixture(autouse=True)
def _clean_state(monkeypatch):
    """Testler arasında giriş hız sayacını ve zincir kesicileri sıfırla."""
    main._login_attempts.clear()
    llm_chain.reset_state()


# ---------------------------------------------------------------------------
# /health
# ---------------------------------------------------------------------------

def test_health_durum_ve_katalog():
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["catalog"]["rich"] >= 400
    assert data["catalog"]["basic"] >= 20000
    assert data["pharmacies"]["count"] >= 4000
    assert "tesseract" in data["ocr"]
    assert "turkish" in data["ocr"]
    assert "external_enabled" in data["llm"]
    assert isinstance(data["llm"]["providers"], list)


# ---------------------------------------------------------------------------
# /drugs
# ---------------------------------------------------------------------------

def test_drugs_arama_parol():
    response = client.get("/drugs", params={"q": "parol"})
    assert response.status_code == 200
    data = response.json()
    assert data["count"] >= 1
    first = data["drugs"][0]
    assert first["brand"].lower() == "parol"
    assert first["usage"]  # zengin kayıt


def test_drugs_temel_kayit_basic_isaretli():
    response = client.get("/drugs", params={"q": "8699", "limit": 50})
    assert response.status_code == 200
    drugs = response.json()["drugs"]
    assert drugs, "8699 ön eki sonuç vermezse temel katalog yolu kırılmış olur"
    assert any(d.get("basic") is True for d in drugs)
    for drug in drugs:
        if drug.get("basic"):
            assert drug["usage"] == ""
            assert drug["side_effects"] == []


def test_drugs_limit_varsayilan_ve_maksimum():
    data = client.get("/drugs").json()
    assert data["count"] <= 50
    data2 = client.get("/drugs", params={"limit": 500}).json()
    assert data2["count"] <= 50


# ---------------------------------------------------------------------------
# /check-interactions
# ---------------------------------------------------------------------------

def test_etkilesim_uncovered_alani():
    response = client.post(
        "/check-interactions", json={"drugs": ["Parol", "KatalogdaYokBoyleBirİlaç"]}
    )
    assert response.status_code == 200
    data = response.json()
    assert data["has_interaction"] is False
    assert data["rich_checked"] == 1
    assert "KatalogdaYokBoyleBirİlaç" in data["uncovered"]


def test_etkilesim_bilinen_cift():
    response = client.post("/check-interactions", json={"drugs": ["Parol", "Coumadin"]})
    data = response.json()
    assert data["has_interaction"] is False  # parasetamol+warfarin: moderate
    assert data["has_warning"] is True
    assert data["interactions"], "moderate kayıt dönmeli"
    assert data["rich_checked"] == 2
    assert data["uncovered"] == []


# ---------------------------------------------------------------------------
# /chat + /chat/status
# ---------------------------------------------------------------------------

def test_chat_izinsiz_yerel_yanit(monkeypatch):
    called = {"count": 0}

    def fail_answer(*args, **kwargs):
        called["count"] += 1
        return None, None, None

    monkeypatch.setattr(llm_chain, "answer", fail_answer)
    response = client.post(
        "/chat",
        json={"message": "Parol nedir?", "allow_external": False},
    )
    assert response.status_code == 200
    data = response.json()
    assert called["count"] == 0, "allow_external false iken zincir çağrılmamalı"
    assert data["source"] == "local"
    assert data["model"] is None
    assert data["intent"] in ("info", "fallback")
    assert data["disclaimer"]
    assert data["suggestions"]


def test_chat_izinsiz_varsayilan():
    """allow_external alanı hiç gönderilmezse dış çağrı yapılmaz."""
    monkeypatch_called = {"count": 0}

    def fail_answer(*args, **kwargs):
        monkeypatch_called["count"] += 1
        return None, None, None

    # Not: main.chat allow_external'i False yorumlar; zincir çağrılmaz.
    from app import chatbot

    original = chatbot._llm_answer
    chatbot._llm_answer = fail_answer
    try:
        response = client.post("/chat", json={"message": "Merhaba"})
    finally:
        chatbot._llm_answer = original
    assert monkeypatch_called["count"] == 0
    data = response.json()
    assert data["source"] == "local"


def test_chat_status_yapisi():
    response = client.get("/chat/status")
    assert response.status_code == 200
    data = response.json()
    assert isinstance(data["external_enabled"], bool)
    assert data["consent_required"] == data["external_enabled"]
    names = [p["name"] for p in data["providers"]]
    assert names[:5] == ["groq", "openrouter", "zai", "cloudflare", "sambanova"]
    assert "custom" in names and "pollinations" in names


# ---------------------------------------------------------------------------
# /nearby-pharmacies
# ---------------------------------------------------------------------------

def test_yakin_eczaneler_sirali():
    response = client.get(
        "/nearby-pharmacies", params={"lat": 41.0, "lon": 28.9, "limit": 5}
    )
    assert response.status_code == 200
    data = response.json()
    assert data["count"] == 5
    assert data["source"] == "openstreetmap"
    assert "ODbL" in data["attribution"]
    assert data["duty_list_url"].endswith("nobetci-eczane/")
    distances = [p["distance_km"] for p in data["pharmacies"]]
    assert distances == sorted(distances)


def test_yakin_eczaneler_her_kosulda_200():
    response = client.get("/nearby-pharmacies", params={"lat": "x", "limit": 3})
    assert response.status_code == 200


# ---------------------------------------------------------------------------
# /scan: tür ve boyut reddi
# ---------------------------------------------------------------------------

def test_scan_goruntu_olmayan_dosya_415():
    response = client.post(
        "/scan",
        files={"file": ("not.txt", "bu bir görüntü değil".encode("utf-8"), "text/plain")},
    )
    assert response.status_code == 415
    assert "detail" in response.json()


def test_scan_8mb_uzeri_413():
    big = b"\x89PNG" + b"\x00" * (8 * 1024 * 1024 + 1)
    response = client.post(
        "/scan", files={"file": ("big.png", big, "image/png")}
    )
    assert response.status_code == 413
    assert "detail" in response.json()


def test_scan_kucuk_goruntuyu_kabul_eder():
    from PIL import Image
    from io import BytesIO

    buffer = BytesIO()
    Image.new("RGB", (64, 64), color=(255, 255, 255)).save(buffer, format="PNG")
    response = client.post(
        "/scan",
        files={"file": ("bos.png", buffer.getvalue(), "image/png")},
    )
    assert response.status_code == 200
    data = response.json()
    assert "found" in data and "method" in data


# ---------------------------------------------------------------------------
# Giriş hız sınırı: IP başına 10 dk'da 10 deneme
# ---------------------------------------------------------------------------

def test_giris_hiz_siniri_429():
    payload = {"email": "yok@pharmacare.app", "password": "hatali"}
    codes = []
    for _ in range(11):
        codes.append(client.post("/auth/login", json=payload).status_code)
    assert codes[:10] == [401] * 10
    assert codes[10] == 429
