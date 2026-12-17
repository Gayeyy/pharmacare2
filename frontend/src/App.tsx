// PharmaCare ana uygulama iskeleti (desktop first — bkz. şartname 4b):
//   - ViewId bazlı sayfa geçişleri (Genel bakış / İlaç okut / Hatırlatmalar /
//     Etkileşim kontrolü / Yakındaki eczaneler); masaüstünde 248px sol sütun,
//     mobilde alt sekme barı. İçerik en çok 1320px genişlikte, kenarlarda
//     32px nefesle akar.
//   - Sayfa başlığı TEK yerde: üst çubukta (masaüstünde 64px); sağda hesap,
//     sohbet asistanı düğmesi ve büyük yazı modu "AA". Görünüm değişince
//     içerik en üste döner.
//   - Tüm paylaşılan durum AppContext'te yaşar; bileşenler useApp() ile erişir.
//   - Üyelik: açılışta AuthView (Giriş / Kayıt / Misafir) gösterilir; hesap
//     kısayolu üst çubukta.
//   - Katalog büyüklüğü sol sütunun alt bilgi satırında sessizce görünür;
//     sunucu bağlı değilken tüm sayfaların üstünde açıklayıcı bant (ServerBanner).
//   - Sohbet Asistanı masaüstünde sağa yaslanmış panel (üst çubuk düğmesiyle
//     açılır; içerik yer açar), mobilde tam ekran sayfa; "Sor" düğmesi context
//     üzerinden açar. Demo senaryo düğmeleri yalnız ?demo=1 ile görünür.

import { useCallback, useEffect } from "react";
import { LogIn, MessageCircleText, Pill, Type } from "lucide-react";
import AppProvider, { useApp } from "./context/AppContext";
import AuthView from "./components/AuthView";
import CameraScanner from "./components/CameraScanner";
import ChatAssistant from "./components/ChatAssistant";
import Dashboard from "./components/Dashboard";
import DemoScenarios from "./components/DemoScenarios";
import MedSchedule from "./components/MedSchedule";
import MedicationList from "./components/MedicationList";
import PharmacyFinder from "./components/PharmacyFinder";
import ServerBanner from "./components/ServerBanner";
import VoiceBar from "./components/VoiceBar";
import { BottomBar, Sidebar } from "./components/NavMenu";
import { ACCENT_SOLID, PillButton } from "./components/ui";
import type { ViewId } from "./types";

/** Üst çubukta gösterilen sayfa başlıkları (tek başlık kaynağı). */
const PAGE_TITLES: Record<ViewId, string> = {
  overview: "Genel bakış",
  scan: "İlaç okut",
  calendar: "Hatırlatmalar",
  interactions: "Etkileşim kontrolü",
  pharmacies: "Yakındaki eczaneler",
};

function AppShell() {
  const {
    view,
    setView,
    chatOpen,
    setChatOpen,
    speaking,
    handleStopSpeaking,
    readMedicationsAloud,
    user,
    showAuth,
    setShowAuth,
    applySession,
    logout,
    largeMode,
    toggleLargeMode,
    demoMode,
    booting,
  } = useApp();

  // Görünüm değişiminde içerik en üste dönsün (kaydırma konumu korunmasın).
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [view]);

  // Mobil alt bardaki "Sesli" kısayolu: konuşuyorsa durdur, değilse listeyi oku.
  const handleVoiceShortcut = useCallback(() => {
    if (speaking) {
      handleStopSpeaking();
    } else {
      readMedicationsAloud();
    }
  }, [speaking, handleStopSpeaking, readMedicationsAloud]);

  // Oturum kontrolü sürerken sade bir açılış ekranı göster (giriş ekranı ile
  // uygulama arasında yanıp sönme olmasın).
  if (booting) {
    return (
      <div className="grid min-h-screen place-items-center bg-canvas">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className={`grid size-12 place-items-center rounded-xl ${ACCENT_SOLID}`}
          >
            <Pill className="size-6" />
          </span>
          <p className="text-base font-semibold text-body">PharmaCare yükleniyor…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <Sidebar view={view} onNavigate={setView} speaking={speaking} />
      <BottomBar
        view={view}
        onNavigate={setView}
        onVoiceShortcut={handleVoiceShortcut}
        speaking={speaking}
      />

      {/* Masaüstünde sol gezinme sütunu (248px); sohbet açıkken içerik sağ
          panel için yer açar */}
      <div className={`lg:pl-[248px] ${chatOpen ? "lg:pr-[400px]" : ""}`}>
        {/* Üst çubuk: sayfa başlığı (tek yer) + hesap + asistan + AA.
            Mobilde iki düzenli satır: başlık, altında düğme satırı (186 px'lik
            dağınık sarma yerine). sm üstünde tek satır. */}
        <header className="sticky top-0 z-30 border-b border-line bg-canvas">
          <div className="mx-auto flex max-w-[1320px] flex-col gap-2 px-4 py-3 sm:flex-row sm:flex-wrap
            sm:items-center sm:justify-between sm:gap-x-4 lg:h-16 lg:flex-nowrap lg:px-8 lg:py-0">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className={`grid size-9 shrink-0 place-items-center rounded-lg text-white lg:hidden ${ACCENT_SOLID}`}
              >
                <Pill className="size-5" />
              </span>
              <h1 className="truncate text-[1.5rem] font-bold leading-tight tracking-tight text-ink">
                {PAGE_TITLES[view]}
              </h1>
            </div>

            <div className="flex items-center justify-between gap-2 sm:justify-end sm:gap-x-3 lg:flex-nowrap">
              {/* Hesap: üst çubukta (kısayol). Dar ekranda yalnız "Çıkış";
                  ad aria-label'da korunur (ekran okuyucu tam adı duyurur). */}
              {user ? (
                <button
                  type="button"
                  onClick={logout}
                  title={`${user.name} — oturumu kapat`}
                  aria-label={`${user.name} — oturumu kapat`}
                  className="min-h-11 min-w-0 max-w-[12rem] truncate rounded-[10px] bg-card px-3 py-1.5 text-sm
                    font-semibold text-body ring-1 ring-line-strong transition-colors hover:bg-subtle"
                >
                  <span className="sm:hidden">Çıkış</span>
                  <span className="hidden sm:inline">{user.name} · Çıkış</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowAuth(true)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] bg-card px-3 py-1.5
                    text-sm font-semibold text-accent-strong ring-1 ring-accent/30
                    transition-colors hover:bg-accent-soft"
                >
                  <LogIn className="size-4" aria-hidden="true" />
                  Giriş yap
                </button>
              )}

              {/* Sohbet asistanı: her boyutta üst çubuk düğmesi — mobilde
                  panel tam ekran, masaüstünde sağa yaslanır (içerik yer açar) */}
              <PillButton
                onClick={() => setChatOpen(!chatOpen)}
                aria-expanded={chatOpen}
                aria-label={chatOpen ? "Sohbet asistanını kapat" : "Sohbet asistanını aç"}
                title="Sohbet asistanı"
                className={`${
                  chatOpen
                    ? ACCENT_SOLID
                    : "bg-card text-body ring-1 ring-line hover:bg-subtle"
                }`}
              >
                <MessageCircleText className="size-4" aria-hidden="true" />
                Asistan
              </PillButton>

              {/* Büyük yazı modu: "AA" düğmesi */}
              <PillButton
                onClick={toggleLargeMode}
                aria-pressed={largeMode}
                title="Büyük yazı modunu aç/kapat"
                className={`${
                  largeMode
                    ? ACCENT_SOLID
                    : "bg-card text-body ring-1 ring-line hover:bg-subtle"
                }`}
              >
                <Type className="size-4" aria-hidden="true" />
                AA
              </PillButton>

              {/* Demo düğmeleri yalnızca gizli demo modunda (?demo=1) görünür */}
              {demoMode && <DemoScenarios />}
            </div>
          </div>
        </header>

        {/* Sesli çubuk: üst çubuğun altında tam genişlikte ince şerit */}
        <VoiceBar />

        <div className="mx-auto max-w-[1320px] px-4 pb-28 pt-5 lg:px-8 lg:pb-10">
          {/* Sunucu bağlı değilse tüm sayfalarda üstte açıklayıcı bant */}
          <ServerBanner />

          <main className={view === "overview" ? "" : "space-y-6"}>
            {view === "overview" && <Dashboard />}

            {view === "scan" && <CameraScanner />}

            {view === "calendar" && <MedSchedule />}

            {view === "pharmacies" && <PharmacyFinder />}

            {view === "interactions" && <MedicationList />}
          </main>

          <footer className="mt-8 space-y-1 border-t border-line pt-5 text-center text-sm text-muted">
            <p>
              PharmaCare Bitirme Projesi — Bu uygulama bilgilendirme amaçlıdır; teşhis ve tedavi
              için doktorunuza veya eczacınıza danışın.
            </p>
          </footer>
        </div>
      </div>

      {/* Yüzen Sohbet Asistanı widget'ı — her sayfada sağ altta görünür;
          Dashboard'daki "Sor" düğmesi context üzerinden açar */}
      <ChatAssistant />

      {/* Üye Girişi ekranı — ilk açılışta, "Giriş Yap" ve çıkış sonrası overlay
          olarak gösterilir; misafir modu her zaman kullanılabilir */}
      {showAuth && (
        <AuthView
          onLogin={(authToken, account) => void applySession(authToken, account)}
          onGuest={() => setShowAuth(false)}
          showDemoNote={demoMode}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}
