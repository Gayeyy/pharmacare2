"""
PharmaCare ücretsiz yapay zekâ zinciri (otomatik geçişli sağlayıcı sırası).

Sıra (sözleşme): groq → openrouter → zai → cloudflare → sambanova →
custom → pollinations → yerel yanıt. Anahtarı olmayan sağlayıcı atlanır;
LLM_PROVIDERS ile sıra değiştirilebilir; LLM_DISABLED=1 tüm dış çağrıları
kapatır.

Geçiş koşulları: HTTP 429, 401, 403, 402, 5xx, zaman aşımı
(LLM_TIMEOUT_SECONDS, varsayılan 20) ve ağ hatası.

Devre kesici (bellek içi):
    - 429 ya da 5xx veren kaynak 5 dakika atlanır.
    - 401/403 veren kaynak (geçersiz anahtar) oturum boyunca atlanır.

Pollinations: anahtarsız son yedektir; iki deneme arasında en az 45 saniye
olmalı, değilse o turda atlanır.

Sağlayıcı çağrıları _post_json yardımcısı üzerinden yapılır; testler bu
tek noktayı sahte yanıtlarla değiştirerek zincir geçişini deneyebilir.
"""

import logging
import os
import time

import httpx

logger = logging.getLogger(__name__)

# İsteklerin kullanıcı tanımlı üst sınırı (saniye)
DEFAULT_TIMEOUT = 20.0
# Yanıt üretim üst sınırı (token)
MAX_TOKENS = 350

# Devre kesici süreleri
BREAKER_SECONDS = 300.0        # 429 / 5xx -> 5 dakika
POLLINATIONS_MIN_GAP = 45.0    # iki Pollinations denemesi arası en az süre

# Sağlayıcı adları — sözleşmedeki source değerleri
DEFAULT_ORDER = [
    "groq", "openrouter", "zai", "cloudflare", "sambanova", "custom",
    "pollinations",
]

SYSTEM_PROMPT = (
    "Sen PharmaCare adlı Türkçe ilaç bilgi uygulamasının sohbet asistanısın. "
    "Yalnızca sana verilen referans bilgiye dayanarak yanıt verirsin. Verilen "
    "bilgide sorunun cevabı yoksa bilemediğini açıkça söylersin; tahmin "
    "yürütmezsin. Kullanıcıyı hekime veya eczacıya yönlendirirsin; teşhis "
    "koymazsın, reçete yazmazsın, doz önermezsin. Kısa ve anlaşılır Türkçe "
    "yazarsın. Yanıta uyarı metni eklemezsin; uyarı otomatik eklenir."
)


class _ProviderError(Exception):
    """Sağlayıcının HTTP hatası; status, devre kesici kararına girer."""

    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status


# ---------------------------------------------------------------------------
# Bellek içi durum
# ---------------------------------------------------------------------------

_breaker_until: dict[str, float] = {}   # 429/5xx -> yeniden deneme zamanı
_dead_providers: set[str] = set()       # 401/403 -> oturum boyunca kapalı
_pollinations_last = 0.0                # son Pollinations deneme zamanı


def reset_state() -> None:
    """Devre kesicileri sıfırlar (testler ve uzun sunucu ömrü için)."""
    global _pollinations_last
    _breaker_until.clear()
    _dead_providers.clear()
    _pollinations_last = 0.0


# ---------------------------------------------------------------------------
# Sağlayıcı yapılandırması
# ---------------------------------------------------------------------------

def _env(name: str) -> str:
    return os.environ.get(name, "").strip()


def _provider_defs() -> list[dict]:
    """Ortam değişkenlerinden sağlayıcı tanımlarını üretir (sıralı liste)."""
    defs = [
        {
            "name": "groq",
            "base_url": "https://api.groq.com/openai/v1",
            "model": "qwen/qwen3.8-27b",
            "api_key": _env("GROQ_API_KEY"),
            "adapter": "openai",
        },
        {
            "name": "openrouter",
            "base_url": "https://openrouter.ai/api/v1",
            "model": "openrouter/free",
            "api_key": _env("OPENROUTER_API_KEY"),
            "adapter": "openai",
            # OpenRouter önerisi: uygulamayı tanıtan başlıklar
            "extra_headers": {"X-Title": "PharmaCare"},
        },
        {
            "name": "zai",
            "base_url": "https://api.z.ai/api/paas/v4",
            "model": "glm-4.7-flash",
            "api_key": _env("ZAI_API_KEY"),
            "adapter": "openai",
        },
        {
            "name": "cloudflare",
            "base_url": (
                "https://api.cloudflare.com/client/v4/accounts/"
                f"{_env('CLOUDFLARE_ACCOUNT_ID')}/ai/run/"
                "@cf/meta/llama-3.1-8b-instruct"
            ),
            "model": "@cf/meta/llama-3.1-8b-instruct",
            "api_key": _env("CLOUDFLARE_API_TOKEN"),
            "adapter": "cloudflare",
        },
        {
            # SambaNova model adı doğrulanamadı; ortam değişkeniyle
            # değiştirilebilir (SAMBANOVA_MODEL).
            "name": "sambanova",
            "base_url": "https://api.sambanova.ai/v1",
            "model": _env("SAMBANOVA_MODEL") or "google/gemma-4-31B-it",
            "api_key": _env("SAMBANOVA_API_KEY"),
            "adapter": "openai",
        },
        {
            "name": "custom",
            "base_url": _env("CUSTOM_LLM_BASE_URL"),
            "model": _env("CUSTOM_LLM_MODEL"),
            "api_key": _env("CUSTOM_LLM_API_KEY"),
            "adapter": "openai",
        },
        {
            "name": "pollinations",
            "base_url": "https://text.pollinations.ai/openai",
            "model": "openai",
            "api_key": "",
            "adapter": "openai",
        },
    ]
    order_env = _env("LLM_PROVIDERS")
    if order_env:
        wanted = [part.strip() for part in order_env.split(",") if part.strip()]
    else:
        wanted = DEFAULT_ORDER
    by_name = {d["name"]: d for d in defs}
    ordered = [by_name[name] for name in wanted if name in by_name]
    # LLM_PROVIDERS'ta yazılmayan ama tanımlı sağlayıcılar sona eklenmez:
    # sıra tamamen LLM_PROVIDERS'tan gelir; verilmemişse varsayılan sıra.
    return ordered


def _is_configured(provider: dict) -> bool:
    """Sağlayıcı kullanılabilir mi? Anahtarsız sağlayıcı (Pollinations) daima
    yapılandırılmış sayılır; custom uç adres + model istemektedir."""
    if provider["name"] == "pollinations":
        return True
    if provider["name"] == "custom":
        return bool(provider["base_url"]) and bool(provider["model"])
    return bool(provider["api_key"])


def _configured_providers() -> list[dict]:
    return [p for p in _provider_defs() if _is_configured(p)]


def external_enabled() -> bool:
    """LLM_DISABLED kapalı ve en az bir dış kaynak etkin mi?"""
    if _env("LLM_DISABLED") in ("1", "true", "yes"):
        return False
    return bool(_configured_providers())


def status() -> dict:
    """/chat/status yanıtı: hangi kaynakların etkin olduğu + onay gerekip
    gerekmediği."""
    providers = [
        {
            "name": p["name"],
            "enabled": _is_configured(p),
            "model": p["model"] if _is_configured(p) else None,
        }
        for p in _provider_defs()
    ]
    enabled = external_enabled()
    return {
        "external_enabled": enabled,
        "consent_required": enabled,
        "providers": providers,
    }


# ---------------------------------------------------------------------------
# Çağrı katmanı (testler _post_json'u sahte yanıtlarla değiştirir)
# ---------------------------------------------------------------------------

def _post_json(url: str, headers: dict, payload: dict, timeout: float) -> dict:
    """POST isteği atar; 3xx+ yanıtlarda _ProviderError yükseltir."""
    try:
        response = httpx.post(url, headers=headers, json=payload, timeout=timeout)
    except httpx.TimeoutException as exc:
        raise TimeoutError(f"zaman aşımı: {exc}") from exc
    except httpx.HTTPError as exc:
        raise ConnectionError(f"ağ hatası: {exc}") from exc
    if response.status_code >= 300:
        raise _ProviderError(f"HTTP {response.status_code}", status=response.status_code)
    try:
        return response.json()
    except ValueError as exc:
        raise _ProviderError(f"Yanıt JSON değil: {exc}") from exc


def _call_openai_compatible(provider: dict, system_prompt: str, user_prompt: str,
                            timeout: float) -> str:
    headers = {"User-Agent": "PharmaCare-BitirmeProjesi/1.0"}
    if provider["api_key"]:
        headers["Authorization"] = f"Bearer {provider['api_key']}"
    headers.update(provider.get("extra_headers") or {})
    payload = {
        "model": provider["model"],
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "max_tokens": MAX_TOKENS,
        "temperature": 0.3,
    }
    url = provider["base_url"].rstrip("/") + "/chat/completions"
    data = _post_json(url, headers, payload, timeout)
    text = data["choices"][0]["message"]["content"]
    return str(text or "")


def _call_cloudflare(provider: dict, system_prompt: str, user_prompt: str,
                     timeout: float) -> str:
    """Cloudflare Workers AI uyarlamacısı (OpenAI uyumlu olmayabilir).

    Yerel REST ucu: POST {endpoint} {"messages": [...]} -> {"result": {...}}.
    result.response düz metindir; bazı modeller "choices" da dönebilir, ikisi
    de denenir.
    """
    headers = {
        "User-Agent": "PharmaCare-BitirmeProjesi/1.0",
        "Authorization": f"Bearer {provider['api_key']}",
    }
    payload = {
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "max_tokens": MAX_TOKENS,
    }
    data = _post_json(provider["base_url"], headers, payload, timeout)
    result = data.get("result")
    if isinstance(result, str):
        return result
    if isinstance(result, dict):
        if result.get("response") is not None:
            return str(result["response"] or "")
        choices = result.get("choices")
        if isinstance(choices, list) and choices:
            message = choices[0].get("message") or {}
            return str(message.get("content") or "")
    if isinstance(data, dict) and data.get("errors"):
        raise _ProviderError(f"Cloudflare hatası: {data['errors']}")
    return ""


_ADAPTERS = {
    "openai": _call_openai_compatible,
    "cloudflare": _call_cloudflare,
}


# ---------------------------------------------------------------------------
# Zincir
# ---------------------------------------------------------------------------

def _note_failure(provider_name: str, status: int | None) -> None:
    """Geçiş kuralına göre devre kesicileri günceller."""
    if status == 429 or (status is not None and 500 <= status < 600):
        _breaker_until[provider_name] = time.time() + BREAKER_SECONDS
    elif status in (401, 403):
        _dead_providers.add(provider_name)


def answer(system_prompt: str, user_prompt: str, timeout: float | None = None):
    """Zinciri sırayla dener.

    Döndürür: (metin, source, model) — hiçbir kaynak yanıt vermezse
    (None, None, None); çağıran taraf yerel yanıtı kullanır (source=local).
    """
    if timeout is None:
        try:
            timeout = float(_env("LLM_TIMEOUT_SECONDS") or DEFAULT_TIMEOUT)
        except ValueError:
            timeout = DEFAULT_TIMEOUT
    if not external_enabled():
        return None, None, None  # LLM_DISABLED ya da hiçbir kaynak etkin değil

    global _pollinations_last
    now = time.time()
    for provider in _configured_providers():
        name = provider["name"]
        if name in _dead_providers:
            continue
        if _breaker_until.get(name, 0.0) > now:
            continue
        if name == "pollinations":
            if now - _pollinations_last < POLLINATIONS_MIN_GAP:
                continue  # iki deneme arasında 45 sn kuralı
            _pollinations_last = now

        adapter = _ADAPTERS[provider["adapter"]]
        try:
            text = adapter(provider, system_prompt, user_prompt, timeout)
        except _ProviderError as exc:
            logger.info("LLM zinciri: %s atlandı (%s)", name, exc)
            _note_failure(name, exc.status)
            continue
        except (TimeoutError, ConnectionError) as exc:
            logger.info("LLM zinciri: %s atlandı (%s)", name, exc)
            continue
        except Exception as exc:  # noqa: BLE001 — beklenmeyen yanıt biçimi
            logger.info("LLM zinciri: %s atlandı (yanıt ayrıştırılamadı: %s)", name, exc)
            continue

        text = (text or "").strip()
        if text:
            return text, name, provider["model"]
    return None, None, None
