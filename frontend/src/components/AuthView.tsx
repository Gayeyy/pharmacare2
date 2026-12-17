// Üye Girişi / Kayıt ekranı — ilk açılışta ve üst çubuktaki "Giriş yap" /
// "Çıkış" akışlarında tam ekran overlay olarak gösterilir:
//   - "Giriş" sekmesi: e-posta + şifre -> POST /auth/login, düğme "Giriş yap"
//   - "Kayıt" sekmesi: ad + e-posta + şifre -> POST /auth/register,
//     düğme "Hesap oluştur"
//   - "Misafir olarak devam et": oturum açmadan yerel kullanım
// Sekme ile düğme aynı adı taşımaz (yanlış öğeye basma hatasına karşı).
// Görsel dil: tek birincil eylem (dolu yeşil), sekme çubuğu ağır gri parça
// olmadan (etkin sekme beyaz + ince çerçeve + yeşil metin), giriş alanları
// tek sabit yükseklikte. Demo hesap notu yalnız ?demo=1 ile görünür.
// Giriş başarılı olduğunda token + kullanıcı App'e aktarılır; hesaptaki ilaç
// listesinin yüklenmesi ve sonraki senkronizasyon AppContext tarafında yürütülür.
// Erişilebilirlik: useModalA11y ile odak tuzağı + kapanınca odak geri + arka
// plan kaydırma kilidi; sekme listesinde ok tuşlarıyla gezinme (WAI-ARIA Tabs).
// Backend kapalıyken hata kartı gösterilir; misafir modu her zaman kullanılabilir.

import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { KeyRound, Link2, LoaderCircle, MapPin, Pill, User } from "lucide-react";
import { loginUser, registerUser } from "../api";
import { useModalA11y, useTabListNavigation } from "../hooks/a11y";
import { ACCENT_SOLID } from "./ui";
import type { AuthUser } from "../types";

interface AuthViewProps {
  /** Giriş/kayıt başarılı olunca çağrılır — App oturumu kurar ve listeyi yükler. */
  onLogin: (token: string, user: AuthUser) => void;
  /** "Misafir olarak devam et" — oturum açmadan uygulamaya devam. */
  onGuest: () => void;
  /** Demo hesap notu yalnız gizli demo modunda (?demo=1) gösterilir. */
  showDemoNote?: boolean;
}

/** Demo hesap bilgileri (sunucu açılışında oluşur); yalnız ?demo=1 ile
 *  açılan bilgi notunda gösterilir. */
const DEMO_EMAIL = "demo@pharmacare.app";
const DEMO_PASSWORD = "Demo1234!";

/** Tüm giriş alanlarında tek sabit yükseklik (48 px taban, büyük yazıda ölçeklenir). */
const inputClass =
  "h-12 w-full rounded-[10px] border border-[#d8d4cb] bg-white px-4 text-base text-[#15191c] " +
  "placeholder:text-[#646b73] focus:outline-none focus:ring-2 focus:ring-[#0f6b4f]";

const labelClass = "mb-1.5 block text-sm font-semibold text-[#3b4148]";

export default function AuthView({ onLogin, onGuest, showDemoNote = false }: AuthViewProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"login" | "register" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  // Odak tuzağı + Escape'siz overlay: kapatma düğmesi yoktur (giriş zorunlu ekran);
  // odak tuzağı ve kaydırma kilidi yine uygulanır. onClose yalnız odak içeride
  // tutar (misafir/kayıt akışlarıyla ekran kapanır, o zaman App odağı geri alır).
  useModalA11y(true, dialogRef, () => {
    // Giriş ekranı tam ekran bir dialog'dur; dışarı odak kaçmasın.
    dialogRef.current?.focus();
  });

  // Sekmeler: ok tuşlarıyla gezinme (WAI-ARIA tabs)
  const { setTabRef, onKeyDown: onTabKeyDown } = useTabListNavigation({
    count: 2,
    activeIndex: mode === "login" ? 0 : 1,
    onActivate: (index) => switchMode(index === 0 ? "login" : "register"),
  });

  const switchMode = (next: "login" | "register") => {
    setMode(next);
    setError(null);
  };

  // --- Giriş / kayıt ---------------------------------------------------------
  const handleLogin = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !password) {
      setError("E-posta ve şifre girin.");
      return;
    }
    setBusy("login");
    setError(null);
    try {
      const result = await loginUser(email.trim(), password);
      onLogin(result.token, result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Giriş yapılamadı.");
    } finally {
      setBusy(null);
    }
  };

  const handleRegister = async (event: FormEvent) => {
    event.preventDefault();
    if (name.trim().length < 2) {
      setError("Ad soyad en az 2 karakter olmalıdır.");
      return;
    }
    if (!email.trim().includes("@")) {
      setError("Geçerli bir e-posta adresi girin.");
      return;
    }
    if (password.length < 6) {
      setError("Şifre en az 6 karakter olmalıdır.");
      return;
    }
    setBusy("register");
    setError(null);
    try {
      const result = await registerUser(name.trim(), email.trim(), password);
      onLogin(result.token, result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kayıt yapılamadı.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Üye girişi"
      className="fixed inset-0 z-50 overflow-y-auto bg-[#f7f6f3]"
    >
      <div className="flex min-h-full">
        {/* Sol marka paneli (masaüstü): koyu yeşil zemin, gerçek olgular — slogan yok */}
        <aside
          aria-label="PharmaCare hakkında"
          className="hidden w-[42%] shrink-0 flex-col justify-between bg-[#0b5540] p-10 text-white lg:flex"
        >
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="grid size-11 shrink-0 place-items-center rounded-xl bg-white/15"
            >
              <Pill className="size-6" />
            </span>
            <div>
              <p className="text-xl font-bold tracking-tight">PharmaCare</p>
              <p className="text-xs font-semibold text-white/80">İlaç takip asistanı</p>
            </div>
          </div>

          {/* Üç gerçek olgu (PRODUCT.md sayıları) */}
          <ul className="space-y-5">
            <li className="flex items-start gap-3">
              <Pill className="mt-0.5 size-5 shrink-0 text-white/90" aria-hidden="true" />
              <span className="text-sm leading-relaxed">
                <strong className="pc-num block text-lg font-bold">23 binin üzerinde</strong>
                <span className="text-white/85">TİTCK kayıtlı ilaç katalogda aranır</span>
              </span>
            </li>
            <li className="flex items-start gap-3">
              <Link2 className="mt-0.5 size-5 shrink-0 text-white/90" aria-hidden="true" />
              <span className="text-sm leading-relaxed">
                <strong className="block text-lg font-bold">Etkileşim kontrolü</strong>
                <span className="text-white/85">Bilinen riskli ilaç çiftleri listelenir</span>
              </span>
            </li>
            <li className="flex items-start gap-3">
              <MapPin className="mt-0.5 size-5 shrink-0 text-white/90" aria-hidden="true" />
              <span className="text-sm leading-relaxed">
                <strong className="pc-num block text-lg font-bold">İstanbul'da 5.048</strong>
                <span className="text-white/85">eczane, mesafe sırasıyla listelenir</span>
              </span>
            </li>
          </ul>

          <p className="text-xs leading-relaxed text-white/75">
            Üyelik zorunlu değil — misafir olarak da kullanabilirsiniz. İlaç listeniz
            giriş yaptığınızda hesabınıza kaydedilir.
          </p>
        </aside>

        {/* Sağ kolon: form kartı (en çok 440 px) */}
        <div className="flex w-full flex-1 items-center justify-center px-4 py-10 sm:px-6">
          <div
            ref={dialogRef}
            tabIndex={-1}
            className="w-full max-w-[440px] rounded-xl border border-[#e4e1da] bg-white p-6 focus:outline-none sm:p-8"
          >
            {/* Marka bloğu: yalnız dar ekranda (masaüstünde soldaki panel taşır) */}
            <div className="flex items-center gap-3 lg:hidden">
              <span
                aria-hidden="true"
                className={`grid size-11 shrink-0 place-items-center rounded-xl ${ACCENT_SOLID}`}
              >
                <Pill className="size-6" />
              </span>
              <div>
                <p className="text-xl font-bold tracking-tight text-[#15191c]">
                  Pharma<span className="text-[#0f6b4f]">Care</span>
                </p>
                <p className="text-xs font-semibold text-[#646b73]">İlaç takip asistanı</p>
              </div>
            </div>

          {/* Sekmeler: Giriş / Kayıt — ağır gri parça yok; etkin sekme
              beyaz + ince çerçeve + yeşil metin, ok tuşlarıyla gezinilebilir.
              Sekme adları isimdir; eylem düğmeleri farklı adı taşır. */}
          <div
            className="mt-6 flex gap-2 border-b border-[#e4e1da] pb-3"
            role="tablist"
            aria-label="Giriş ya da kayıt seçimi"
            onKeyDown={onTabKeyDown}
          >
            <button
              ref={setTabRef(0)}
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              tabIndex={mode === "login" ? 0 : -1}
              onClick={() => switchMode("login")}
              className={`rounded-[10px] px-4 py-2.5 text-sm font-bold transition-colors ${
                mode === "login"
                  ? "border border-[#cfe2d9] bg-white text-[#0b5540]"
                  : "border border-transparent text-[#3b4148] hover:bg-[#f1efea] hover:text-[#15191c]"
              }`}
            >
              Giriş
            </button>
            <button
              ref={setTabRef(1)}
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              tabIndex={mode === "register" ? 0 : -1}
              onClick={() => switchMode("register")}
              className={`rounded-[10px] px-4 py-2.5 text-sm font-bold transition-colors ${
                mode === "register"
                  ? "border border-[#cfe2d9] bg-white text-[#0b5540]"
                  : "border border-transparent text-[#3b4148] hover:bg-[#f1efea] hover:text-[#15191c]"
              }`}
            >
              Kayıt
            </button>
          </div>

          {/* Hata kartı */}
          {error && (
            <p
              role="alert"
              className="mt-4 rounded-[10px] border border-[#efc4bf] bg-[#fbeae8] p-3.5 text-sm font-semibold text-[#7a1d15]"
            >
              {error}
            </p>
          )}

          {mode === "login" ? (
            <form onSubmit={handleLogin} className="mt-5 space-y-4">
              <div>
                <label htmlFor="auth-email" className={labelClass}>
                  E-posta
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="ornek@pharmacare.app"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="auth-password" className={labelClass}>
                  Şifre
                </label>
                <input
                  id="auth-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="••••••••"
                  className={inputClass}
                />
              </div>
              <button
                type="submit"
                disabled={busy !== null}
                className={`inline-flex h-12 w-full items-center justify-center gap-2 rounded-[10px] px-5 text-base font-semibold
                  transition disabled:cursor-not-allowed disabled:opacity-40 ${ACCENT_SOLID}`}
              >
                {busy === "login" ? (
                  <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />
                ) : (
                  <KeyRound className="size-5" aria-hidden="true" />
                )}
                {busy === "login" ? "Giriş yapılıyor…" : "Giriş yap"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="mt-5 space-y-4">
              <div>
                <label htmlFor="auth-name" className={labelClass}>
                  Ad Soyad
                </label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Adınız Soyadınız"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="auth-register-email" className={labelClass}>
                  E-posta
                </label>
                <input
                  id="auth-register-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="ornek@pharmacare.app"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="auth-register-password" className={labelClass}>
                  Şifre
                </label>
                <input
                  id="auth-register-password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="En az 6 karakter"
                  className={inputClass}
                />
              </div>
              <button
                type="submit"
                disabled={busy !== null}
                className={`inline-flex h-12 w-full items-center justify-center gap-2 rounded-[10px] px-5 text-base font-semibold
                  transition disabled:cursor-not-allowed disabled:opacity-40 ${ACCENT_SOLID}`}
              >
                {busy === "register" ? (
                  <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />
                ) : (
                  <User className="size-5" aria-hidden="true" />
                )}
                {busy === "register" ? "Hesap oluşturuluyor…" : "Hesap oluştur"}
              </button>
            </form>
          )}

          {/* Ayraç */}
          <div className="mt-6 flex items-center gap-3">
            <span className="h-px flex-1 bg-[#e4e1da]" />
            <span className="text-xs font-semibold text-[#646b73]">veya</span>
            <span className="h-px flex-1 bg-[#e4e1da]" />
          </div>

          {/* Misafir akışı: ikincil çerçeveli eylem */}
          <div className="mt-4">
            <button
              type="button"
              onClick={onGuest}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-[10px] border border-[#d8d4cb] bg-white px-5 text-base font-semibold
                text-[#15191c] transition-colors hover:bg-[#f1efea]"
            >
              <User className="size-5 text-[#0f6b4f]" aria-hidden="true" />
              Misafir olarak devam et
            </button>
          </div>

          {/* Gizlilik notu (açık yeşil kutu); demo hesap bilgisi yalnız ?demo=1 */}
          <div className="mt-5 rounded-[10px] bg-[#e6f1ec] p-3.5">
            {showDemoNote && (
              <p className="text-xs font-semibold text-[#0b5540]">
                Demo hesabı: <span className="font-bold">{DEMO_EMAIL}</span> · şifre:{" "}
                <span className="font-bold">{DEMO_PASSWORD}</span> — örnek ilaç listesi ve
                plan yüklü gelir.
              </p>
            )}
            <p className={`text-xs text-[#0b5540] ${showDemoNote ? "mt-1.5" : ""}`}>
              Misafir modunda tüm özellikler çalışır; ilaç listeniz yalnızca bu cihazda
              tutulur. Giriş yapınca listeniz hesabınıza kaydedilir.
            </p>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
