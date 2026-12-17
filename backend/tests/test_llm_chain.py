# -*- coding: utf-8 -*-
"""LLM zinciri testleri — sahte yanıtlarla geçiş kuralları denir.

Gerçek dış çağrı yapılmaz: llm_chain._post_json monkeypatch ile değiştirilir.
"""

import httpx
import pytest

from app import llm_chain


@pytest.fixture(autouse=True)
def _clean_chain_state(monkeypatch):
    """Her testten önce devre kesicileri sıfırla, anahtarları temizle."""
    llm_chain.reset_state()
    for key in (
        "GROQ_API_KEY", "OPENROUTER_API_KEY", "ZAI_API_KEY",
        "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN",
        "SAMBANOVA_API_KEY", "CUSTOM_LLM_BASE_URL", "CUSTOM_LLM_MODEL",
        "CUSTOM_LLM_API_KEY", "LLM_PROVIDERS", "LLM_DISABLED",
        "LLM_TIMEOUT_SECONDS",
    ):
        monkeypatch.delenv(key, raising=False)


def _configure(monkeypatch, providers: str = "groq,openrouter,pollinations"):
    monkeypatch.setenv("GROQ_API_KEY", "groq-anahtar")
    monkeypatch.setenv("OPENROUTER_API_KEY", "or-anahtar")
    monkeypatch.setenv("LLM_PROVIDERS", providers)


def test_anahtari_olmayan_saglayici_atlanir(monkeypatch):
    """Yalnız Groq anahtarı varsa zincir yalnız Groq + Pollinations olur."""
    monkeypatch.setenv("GROQ_API_KEY", "sadece-groq")
    names = [p["name"] for p in llm_chain._configured_providers()]
    assert names == ["groq", "pollinations"]


def test_llm_disabled_tum_dis_cagrilari_kapatir(monkeypatch):
    _configure(monkeypatch)
    monkeypatch.setenv("LLM_DISABLED", "1")
    assert llm_chain.external_enabled() is False
    assert llm_chain.answer("sistem", "kullanıcı") == (None, None, None)


def test_429_alinca_siradaki_saglayicidan_yanit_gelir(monkeypatch):
    """Groq 429 dönerse OpenRouter'a geçilir; Groq 5 dk için kesiciye girer."""
    _configure(monkeypatch)
    calls = []

    def fake_post_json(url, headers, payload, timeout):
        calls.append(url)
        if url.startswith("https://api.groq.com"):
            raise llm_chain._ProviderError("HTTP 429", status=429)
        return {"choices": [{"message": {"content": "openrouter yanıtı"}}]}

    monkeypatch.setattr(llm_chain, "_post_json", fake_post_json)
    text, source, model = llm_chain.answer("sistem", "kullanıcı")
    assert text == "openrouter yanıtı"
    assert source == "openrouter"
    assert model == "openrouter/free"
    assert any("api.groq.com" in c for c in calls)
    # Devre kesici: Groq 5 dakika atlanır
    assert "groq" in llm_chain._breaker_until
    assert llm_chain._breaker_until["groq"] > __import__("time").time()


def test_401_alan_saglayici_oturum_boyunca_atlanir(monkeypatch):
    _configure(monkeypatch)

    def fake_post_json(url, headers, payload, timeout):
        if url.startswith("https://api.groq.com"):
            raise llm_chain._ProviderError("HTTP 401", status=401)
        return {"choices": [{"message": {"content": "yedek yanıt"}}]}

    monkeypatch.setattr(llm_chain, "_post_json", fake_post_json)
    text, source, _model = llm_chain.answer("sistem", "kullanıcı")
    assert source == "openrouter"
    assert "groq" in llm_chain._dead_providers
    # İkinci çağrıda Groq'a hiç gidilmez
    calls = []

    def fake_post_json2(url, headers, payload, timeout):
        calls.append(url)
        return {"choices": [{"message": {"content": "yedek yanıt"}}]}

    monkeypatch.setattr(llm_chain, "_post_json", fake_post_json2)
    _text, source2, _m = llm_chain.answer("sistem", "kullanıcı")
    assert not any("api.groq.com" in c for c in calls)
    assert source2 == "openrouter"


def test_zaman_asimi_ve_ag_hatasi_siradakine_gecer(monkeypatch):
    _configure(monkeypatch)

    def fake_post_json(url, headers, payload, timeout):
        if url.startswith("https://api.groq.com"):
            raise TimeoutError("zaman aşımı")
        if url.startswith("https://openrouter.ai"):
            raise ConnectionError("ağ hatası")
        return {"choices": [{"message": {"content": "pollinations yanıtı"}}]}

    monkeypatch.setattr(llm_chain, "_post_json", fake_post_json)
    text, source, _model = llm_chain.answer("sistem", "kullanıcı")
    assert text == "pollinations yanıtı"
    assert source == "pollinations"


def test_tumu_basarisizsa_yerel_yanit_doner(monkeypatch):
    _configure(monkeypatch)

    def fake_post_json(url, headers, payload, timeout):
        raise llm_chain._ProviderError("HTTP 500", status=500)

    monkeypatch.setattr(llm_chain, "_post_json", fake_post_json)
    assert llm_chain.answer("sistem", "kullanıcı") == (None, None, None)


def test_pollinations_45_saniye_kurali(monkeypatch):
    """Pollinations az önce denendiyse bu turda atlanır."""
    _configure(monkeypatch)
    llm_chain._pollinations_last = __import__("time").time()
    calls = []

    def fake_post_json(url, headers, payload, timeout):
        calls.append(url)
        raise llm_chain._ProviderError("HTTP 500", status=500)

    monkeypatch.setattr(llm_chain, "_post_json", fake_post_json)
    llm_chain.answer("sistem", "kullanıcı")
    assert not any("pollinations" in c for c in calls)


def test_cloudflare_adaptoru_result_response_okur(monkeypatch):
    monkeypatch.setenv("CLOUDFLARE_ACCOUNT_ID", "acc123")
    monkeypatch.setenv("CLOUDFLARE_API_TOKEN", "cf-token")
    monkeypatch.setenv("LLM_PROVIDERS", "cloudflare")

    def fake_post_json(url, headers, payload, timeout):
        assert "@cf/meta/llama-3.1-8b-instruct" in url
        assert headers["Authorization"] == "Bearer cf-token"
        return {"success": True, "result": {"response": "cloudflare yanıtı"}}

    monkeypatch.setattr(llm_chain, "_post_json", fake_post_json)
    text, source, model = llm_chain.answer("sistem", "kullanıcı")
    assert text == "cloudflare yanıtı"
    assert source == "cloudflare"
    assert model == "@cf/meta/llama-3.1-8b-instruct"


def test_chatbot_izinsiz_dis_cagri_yapmaz(monkeypatch):
    """allow_external False/eksikken zincir hiç çağrılmaz; source=local."""
    from app import chatbot, llm_chain

    _configure(monkeypatch)
    called = {"count": 0}

    def fail_answer(*args, **kwargs):
        called["count"] += 1
        return None, None, None

    monkeypatch.setattr(llm_chain, "answer", fail_answer)
    result = chatbot.generate_response("Parol nedir?", allow_external=False)
    assert called["count"] == 0
    assert result["source"] == "local"
    assert result["model"] is None
    assert "Parol" in result["reply"]


def test_chatbot_tumu_basarisizsa_yerel_yanit_verir(monkeypatch):
    from app import chatbot, llm_chain

    _configure(monkeypatch)
    monkeypatch.setattr(llm_chain, "answer", lambda *a, **k: (None, None, None))
    result = chatbot.generate_response("Parol nedir?", allow_external=True)
    assert result["source"] == "local"
    assert result["model"] is None
    assert "Parol" in result["reply"]


def test_chatbot_zincirden_yanit_alirsa_model_doner(monkeypatch):
    from app import chatbot, llm_chain

    _configure(monkeypatch)
    monkeypatch.setattr(
        llm_chain, "answer", lambda *a, **k: ("Yapay zekâ yanıtı", "groq", "qwen/qwen3.8-27b")
    )
    result = chatbot.generate_response("Parol nedir?", allow_external=True)
    assert result["source"] == "groq"
    assert result["model"] == "qwen/qwen3.8-27b"
    assert "Yapay zekâ yanıtı" in result["reply"]
    assert chatbot.DISCLAIMER in result["reply"]


def test_saglayici_sirasi_env_ile_degisir(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "g")
    monkeypatch.setenv("OPENROUTER_API_KEY", "o")
    monkeypatch.setenv("LLM_PROVIDERS", "pollinations,groq")
    names = [p["name"] for p in llm_chain._configured_providers()]
    assert names == ["pollinations", "groq"]


def test_uzun_sureli_http_hatasi_kesiciye_girmez(monkeypatch):
    """402/404 gibi tek seferlik hatalar devre kesiciye girmez, yalnız geçilir."""
    _configure(monkeypatch)

    def fake_post_json(url, headers, payload, timeout):
        raise llm_chain._ProviderError("HTTP 402", status=402)

    monkeypatch.setattr(llm_chain, "_post_json", fake_post_json)
    llm_chain.answer("sistem", "kullanıcı")
    assert not llm_chain._breaker_until
    assert not llm_chain._dead_providers


# httpx bağımlılığının test ortamında da kullanılabilir olduğunu denetle
def test_httpx_import_edilebilir():
    assert httpx.TimeoutException is not None
