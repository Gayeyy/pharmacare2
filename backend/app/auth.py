"""
PharmaCare üyelik ve oturum katmanı — yalnızca Python standart kütüphanesiyle
(sqlite3, hashlib, hmac, secrets, base64, json, time) yazılmıştır; ekstra
kurulum gerektirmez.

Güvenlik tasarımı:
    - Şifreler PBKDF2-HMAC-SHA256 (120.000 iterasyon) + kullanıcı başına
      rastgele 16 bayt salt ile hashlenir; düz metin şifre asla saklanmaz.
    - Oturum token'ları HMAC-SHA256 ile imzalanmış "gövde.imza" biçimli
      JWT benzeri Bearer token'lardır. İmza anahtarı ilk çalıştırmada üretilip
      backend/data/secret.key dosyasında saklandığı için sunucu yeniden
      başlasa bile token'lar geçerliliğini korur.
    - Token doğrulamasında sabit süreli karşılaştırma (hmac.compare_digest)
      kullanılır; token 30 gün sonra kendiliğinden süresi dolar.

SQLite veritabanı: backend/data/pharmacare.db
    users        -> id, name, email (benzersiz), password_hash, salt, created_at
    user_states  -> kullanıcı başına ilaç listesi + günlük doz planı (JSON)

Sunucu açılışında (init_db) tablolar otomatik oluşturulur ve örnek ilaç
listesi + plan içeren demo hesabı eklenir (varsa tekrar oluşturulmaz):
    demo@pharmacare.app / Demo1234!
"""

import base64
import hashlib
import hmac
import json
import secrets
import sqlite3
import time
from pathlib import Path

# Veri dizini: backend/data (drug_sync.py ile aynı konum)
DATA_DIR = Path(__file__).resolve().parent.parent / "data"
DB_PATH = DATA_DIR / "pharmacare.db"
SECRET_PATH = DATA_DIR / "secret.key"

PBKDF2_ITERATIONS = 120_000
SALT_BYTES = 16
TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60  # 30 gün

DEMO_NAME = "Demo Kullanıcı"
DEMO_EMAIL = "demo@pharmacare.app"
DEMO_PASSWORD = "Demo1234!"

# Demo hesabına önceden yüklenen ilaç listesi + günlük plan (frontend'deki
# MedicationItem şemasıyla birebir aynı: name / timeOfDay / takenDates).
DEMO_STATE = [
    {"name": "Parol", "timeOfDay": "Sabah", "takenDates": []},
    {"name": "Coraspin", "timeOfDay": "Akşam", "takenDates": []},
    {"name": "Zyrtec", "timeOfDay": "Gece", "takenDates": []},
]

# Süreç ömrünce tek kez yüklenen imza anahtarı (yoksa oluşturulur).
_SECRET: bytes | None = None


# ---------------------------------------------------------------------------
# Altyapı: veritabanı + imza anahtarı
# ---------------------------------------------------------------------------

def _get_secret() -> bytes:
    """Token imza anahtarını döndürür; ilk çağrıda dosyadan yükler/üretir."""
    global _SECRET
    if _SECRET is None:
        _SECRET = _load_or_create_secret()
    return _SECRET


def _load_or_create_secret() -> bytes:
    """İmza anahtarını yükler; dosya yoksa ÜRETİP data dizinine kaydeder.

    Depodan çıkarıldığı için (tasarım kararı) taze klonlarda anahtar yoktur;
    ilk çalıştırmada burada otomatik üretilir. Var olan anahtara dokunulmaz.
    """
    try:
        if SECRET_PATH.exists():
            data = SECRET_PATH.read_bytes()
            if data:
                return data
        SECRET_PATH.parent.mkdir(parents=True, exist_ok=True)
        data = secrets.token_bytes(32)
        SECRET_PATH.write_bytes(data)
        return data
    except OSError:
        # Dosya sistemine erişilemiyorsa süreç ömrünce geçici anahtar kullan
        return secrets.token_bytes(32)


def _connect() -> sqlite3.Connection:
    """Her işlem için yeni bağlantı açar (thread havuzu güvenli kullanım)."""
    conn = sqlite3.connect(DB_PATH, timeout=5.0)
    conn.row_factory = sqlite3.Row
    return conn


def _now_iso() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime())


def init_db() -> None:
    """Tabloları oluşturur ve demo hesabını hazırlar (sunucu açılışında)."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    _get_secret()
    conn = _connect()
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                salt TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS user_states (
                user_id INTEGER PRIMARY KEY,
                state_json TEXT NOT NULL DEFAULT '[]',
                updated_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            """
        )
        conn.commit()
    finally:
        conn.close()
    _ensure_demo_account()


def _ensure_demo_account() -> None:
    """Demo hesabı yoksa örnek ilaç listesiyle oluşturur; varsa dokunmaz."""
    conn = _connect()
    try:
        row = conn.execute("SELECT id FROM users WHERE email = ?", (DEMO_EMAIL,)).fetchone()
        if row:
            return
        salt = secrets.token_bytes(SALT_BYTES)
        conn.execute(
            "INSERT INTO users (name, email, password_hash, salt, created_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (DEMO_NAME, DEMO_EMAIL, _hash_password(DEMO_PASSWORD, salt), salt.hex(), _now_iso()),
        )
        user_id = conn.execute("SELECT last_insert_rowid() AS id").fetchone()["id"]
        conn.execute(
            "INSERT INTO user_states (user_id, state_json, updated_at) VALUES (?, ?, ?)",
            (user_id, json.dumps(DEMO_STATE, ensure_ascii=False), _now_iso()),
        )
        conn.commit()
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Şifre hashleme (PBKDF2-HMAC-SHA256)
# ---------------------------------------------------------------------------

def _hash_password(password: str, salt: bytes) -> str:
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS
    )
    return digest.hex()


def _verify_password(password: str, salt_hex: str, expected_hex: str) -> bool:
    try:
        salt = bytes.fromhex(salt_hex)
    except ValueError:
        return False
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS
    )
    return hmac.compare_digest(digest.hex(), expected_hex)


# ---------------------------------------------------------------------------
# Bearer token üretimi / doğrulaması (JWT benzeri: base64url(gövde).imza)
# ---------------------------------------------------------------------------

def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def _b64url_decode(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def create_token(user_id: int, email: str) -> str:
    """Kullanıcı için 30 gün geçerli imzalı oturum token'ı üretir."""
    payload = json.dumps(
        {"uid": int(user_id), "email": email, "exp": int(time.time()) + TOKEN_TTL_SECONDS},
        separators=(",", ":"),
    ).encode("utf-8")
    body = _b64url(payload)
    signature = hmac.new(_get_secret(), body.encode("ascii"), hashlib.sha256).digest()
    return f"{body}.{_b64url(signature)}"


def verify_token(token: str) -> dict | None:
    """Token'ın imzasını ve süresini doğrular; geçersizse None döner."""
    try:
        body, signature = token.split(".")
        expected = hmac.new(_get_secret(), body.encode("ascii"), hashlib.sha256).digest()
        if not hmac.compare_digest(_b64url_decode(signature), expected):
            return None
        payload = json.loads(_b64url_decode(body))
        if not isinstance(payload, dict):
            return None
        if int(payload.get("exp") or 0) < time.time():
            return None
        return payload
    except Exception:  # noqa: BLE001 — bozuk token her durumda geçersizdir
        return None


# ---------------------------------------------------------------------------
# Kullanıcı işlemleri
# ---------------------------------------------------------------------------

def _user_row_to_dict(row: sqlite3.Row) -> dict:
    return {"id": row["id"], "name": row["name"], "email": row["email"]}


def register_user(
    name: str, email: str, password: str
) -> tuple[dict | None, str | None]:
    """
    Yeni üye kaydı oluşturur.

    Dönüş: (kullanıcı, None) başarılıysa; (None, hata_mesajı) geçersiz girdi
    veya e-posta çakışmasında. Hata mesajları arayüzde doğrudan gösterilir.
    """
    name = (name or "").strip()
    email = (email or "").strip().lower()
    if len(name) < 2 or len(name) > 60:
        return None, "Ad soyad en az 2 karakter olmalıdır."
    if "@" not in email or "." not in email or len(email) > 120:
        return None, "Geçerli bir e-posta adresi girin."
    if len(password or "") < 6 or len(password) > 72:
        return None, "Şifre en az 6 karakter olmalıdır."

    salt = secrets.token_bytes(SALT_BYTES)
    try:
        conn = _connect()
        try:
            conn.execute(
                "INSERT INTO users (name, email, password_hash, salt, created_at) "
                "VALUES (?, ?, ?, ?, ?)",
                (name, email, _hash_password(password, salt), salt.hex(), _now_iso()),
            )
            user_id = conn.execute("SELECT last_insert_rowid() AS id").fetchone()["id"]
            conn.execute(
                "INSERT INTO user_states (user_id, state_json, updated_at) VALUES (?, ?, ?)",
                (user_id, "[]", _now_iso()),
            )
            conn.commit()
        finally:
            conn.close()
    except sqlite3.IntegrityError:
        return None, "Bu e-posta ile kayıtlı bir hesap zaten var."
    except sqlite3.Error:
        return None, "Kayıt şu anda yapılamadı; lütfen tekrar deneyin."

    return {"id": user_id, "name": name, "email": email}, None


def login_user(email: str, password: str) -> tuple[dict | None, str | None]:
    """E-posta + şifre doğrular; başarılıysa kullanıcı sözlüğü döner."""
    email = (email or "").strip().lower()
    if not email or not password:
        return None, "E-posta ve şifre zorunludur."
    conn = _connect()
    try:
        row = conn.execute(
            "SELECT id, name, email, password_hash, salt FROM users WHERE email = ?",
            (email,),
        ).fetchone()
    finally:
        conn.close()
    if row is None or not _verify_password(password, row["salt"], row["password_hash"]):
        return None, "E-posta veya şifre hatalı."
    return _user_row_to_dict(row), None


def get_user_by_id(user_id: int) -> dict | None:
    """Token'daki uid ile güncel kullanıcı kaydını getirir."""
    try:
        conn = _connect()
        try:
            row = conn.execute(
                "SELECT id, name, email FROM users WHERE id = ?", (int(user_id),)
            ).fetchone()
        finally:
            conn.close()
        return _user_row_to_dict(row) if row else None
    except (TypeError, ValueError, sqlite3.Error):
        return None


# ---------------------------------------------------------------------------
# Kullanıcı verisi: ilaç listesi + günlük doz planı (JSON)
# ---------------------------------------------------------------------------

def get_state(user_id: int) -> list:
    """Kullanıcının kayıtlı ilaç listesini döndürür (yoksa boş liste)."""
    conn = _connect()
    try:
        row = conn.execute(
            "SELECT state_json FROM user_states WHERE user_id = ?", (int(user_id),)
        ).fetchone()
    finally:
        conn.close()
    if row is None:
        return []
    try:
        data = json.loads(row["state_json"])
        return data if isinstance(data, list) else []
    except (json.JSONDecodeError, TypeError):
        return []


def save_state(user_id: int, state: list) -> bool:
    """İlaç listesini kaydeder (upsert); başarısızsa False döner."""
    try:
        conn = _connect()
        try:
            conn.execute(
                "INSERT INTO user_states (user_id, state_json, updated_at) VALUES (?, ?, ?) "
                "ON CONFLICT(user_id) DO UPDATE SET "
                "state_json = excluded.state_json, updated_at = excluded.updated_at",
                (int(user_id), json.dumps(state, ensure_ascii=False), _now_iso()),
            )
            conn.commit()
        finally:
            conn.close()
        return True
    except (TypeError, ValueError, sqlite3.Error):
        return False
