// Sohbet Asistanı — Dashboard'daki "Sor" düğmesi, üst çubuktaki "Asistan"
// düğmesi (masaüstü) veya mobil tetikleyici buton açar (AppContext: chatOpen).
// Masaüstünde sağa yaslanmış tam yükseklikte panel (400px); mobilde tam
// ekran sayfa.
//   - Sesli okuma: "Yanıtları sesli oku" tercihi VARSAYILAN AÇIK; açıkken her
//     yeni yanıt otomatik seslendirilir, kapalıyken yalnız yanıtın altındaki
//     "Oku" düğmesiyle okutulur. Tercih localStorage'da saklanır.
//   - Gizlilik: ilk yapay zekâ yanıtından önce, sunucu dış kaynakları açıksa
//     (GET /chat/status -> consent_required) ve kullanıcı tercihi saklanmamışsa
//     tek seferlik onay gösterilir: "Sorularınız ve ilaç listeniz dış servise
//     gider." (Kabul et / Katalog yanıtıyla devam et). Tercih localStorage'da
//     tutulur; pencerede aç/kapat anahtarı vardır. Kapalıyken istek
//     allow_external: false ile gider.
//   - Her yanıtın altında kimlik satırı: kaynak/model ("Yanıt kaynağı:
//     <sağlayıcı> · <model>") + "Yapay zeka yanıtı — tıbbi tavsiye değildir";
//     yerel katalog yanıtında "Katalog yanıtı — internet gerekmez".
//   - Mesaj listesi canlı bölgedir (role="log" + aria-live); yeni mesajlar
//     ekran okuyucusuna anons edilir. Odak yönetimi useModalA11y ile yapılır:
//     açılınca pencereye odak, kapanınca tetikleyiciye geri, odak tuzağı,
//     arka plan kaydırması kilitli.

import { useEffect, useRef, useState } from "react";
import { LoaderCircle, MessageCircleText, Minus, ShieldCheck, Volume2, X } from "lucide-react";
import { ApiError, SERVER_UNREACHABLE_MESSAGE, fetchChatStatus, sendChatMessage } from "../api";
import { firstName } from "../date";
import { useApp } from "../context/AppContext";
import { useModalA11y } from "../hooks/a11y";
import { ACCENT_SOLID, INPUT } from "./ui";
import { sourceLine } from "./chat-utils";
import type { ChatMessage, ChatStatus } from "../types";

/** Dış servis tercihinin saklandığı localStorage anahtarı ("1" izin, "0" yasak). */
const EXTERNAL_PREF_KEY = "pharmacare-chat-external";
/** Yanıtları otomatik sesli okuma tercihi ("1" açık — varsayılan, "0" kapalı). */
const AUTO_READ_KEY = "pharmacare-chat-autoread";

function readAutoReadPref(): boolean {
  try {
    return localStorage.getItem(AUTO_READ_KEY) !== "0";
  } catch {
    return true;
  }
}

function writeAutoReadPref(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_READ_KEY, enabled ? "1" : "0");
  } catch {
    /* yoksay */
  }
}

/** Yanıt alınamadığında gösterilen yerel hata yanıtı. */
const FALLBACK_REPLY =
  "Yanıt alınamadı; veri sunucusuna ulaşılamıyor olabilir. Lütfen tekrar deneyin.\n\n" +
  "Bu asistan yalnızca bilgilendirme amaçlıdır; teşhis ve tedavi için " +
  "doktorunuza veya eczacınıza danışın.";

const QUICK_QUESTIONS = [
  "İlaçlarımda etkileşim var mı?",
  "Taranan ilacı nasıl kullanmalıyım?",
  "Taranan ilacı yemekle alsam sorun olur mu?",
  "Taranan ilacın yan etkileri neler?",
];

function readExternalPref(): boolean | null {
  try {
    const stored = localStorage.getItem(EXTERNAL_PREF_KEY);
    if (stored === "1") return true;
    if (stored === "0") return false;
  } catch {
    /* yoksay */
  }
  return null;
}

function writeExternalPref(allowed: boolean): void {
  try {
    localStorage.setItem(EXTERNAL_PREF_KEY, allowed ? "1" : "0");
  } catch {
    /* yoksay */
  }
}

export default function ChatAssistant() {
  const {
    chatOpen,
    setChatOpen,
    speaking,
    handleSpeak,
    handleStopSpeaking,
    medications,
    lastScan,
    user,
    logActivity,
  } = useApp();
  // Bağlam: kullanıcının güncel ilaç listesi (isimler) + son taranan ilaç.
  // Gönderim sırasında güncel değerler gerekir; hem başlık hem send bu render
  // değerlerini doğrudan okur (ref üzerinden okumak render'ı bayatlatırdı).
  const currentDrugs = medications.map((m) => m.name);
  const scannedDrug = lastScan?.drug ?? null;

  const [minimized, setMinimized] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [chatStatus, setChatStatus] = useState<ChatStatus | null>(null);
  const [externalAllowed, setExternalAllowed] = useState<boolean>(readExternalPref() ?? false);
  const [consentPending, setConsentPending] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  /** Yanıtları otomatik sesli okuma (varsayılan açık; localStorage'da). */
  const [autoRead, setAutoRead] = useState<boolean>(readAutoReadPref);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const messageIdRef = useRef(0);
  /** /chat/status yalnızca bir kez çekilir. */
  const statusFetchedRef = useRef(false);

  // Odak tuzağı + Escape + kapanınca tetikleyiciye odak geri + kaydırma kilidi.
  useModalA11y(chatOpen, panelRef, () => setChatOpen(false));

  const closePanel = () => {
    setChatOpen(false);
    setMinimized(false);
    setConsentPending(false);
  };

  // İlk açılışta /chat/status bir kez çekilir (onay gerekli mi bilgisi).
  useEffect(() => {
    if (!chatOpen || statusFetchedRef.current) return;
    statusFetchedRef.current = true;
    fetchChatStatus()
      .then((status) => setChatStatus(status))
      .catch(() => setChatStatus(null)); // sunucu yok — onay istenemez, katalog yanıtıyla sınırlanır
  }, [chatOpen]);

  // Yeni mesaj / yükleniyor durumu geldiğinde sohbet kutusunu en alta kaydır.
  useEffect(() => {
    const box = scrollRef.current;
    if (chatOpen && !minimized && box && typeof box.scrollTo === "function") {
      box.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
    }
  }, [messages, loading, chatOpen, minimized]);

  /**
   * Mesajı sunucuya gönderir. Dış servis onayı gerekliyse ve tercih
   * saklanmamışsa önce onay kartı gösterilir; gönderim onaydan sonra sürer.
   */
  const send = async (raw: string, allowExternal?: boolean) => {
    const message = raw.trim();
    if (!message || loading) return;

    // Soru, Son işlemler geçmişine kısaltılmış olarak yazılır.
    const short = message.length > 40 ? `${message.slice(0, 40)}…` : message;
    logActivity(`Asistan sorusu: "${short}"`);

    // Onay gerekli mi? (durum çekilemediyse katalog yanıtıyla sınırla)
    const consentRequired = chatStatus?.consent_required ?? false;
    const storedPref = readExternalPref();
    if (allowExternal === undefined && consentRequired && storedPref === null) {
      setConsentPending(true);
      setPendingQuestion(message);
      return;
    }

    const useExternal = allowExternal ?? storedPref ?? false;
    setExternalAllowed(useExternal);
    setConsentPending(false);
    setPendingQuestion(null);

    setMessages((prev) => [
      ...prev,
      { id: ++messageIdRef.current, role: "user", text: message },
    ]);
    setInput("");
    setLoading(true);
    try {
      const response = await sendChatMessage(
        message,
        currentDrugs,
        scannedDrug,
        useExternal,
      );
      const reply = typeof response.reply === "string" ? response.reply.trim() : "";
      if (reply) {
        setMessages((prev) => [
          ...prev,
          {
            id: ++messageIdRef.current,
            role: "assistant",
            text: reply,
            source: response.source,
            model: response.model ?? null,
          },
        ]);
        // Otomatik okuma tercihi açıksa yanıt seslendirilir; kapalıysa yalnız
        // mesajın altındaki "Oku" düğmesiyle okutulur.
        if (readAutoReadPref()) {
          handleSpeak(reply);
        }
      } else {
        setMessages((prev) => [
          ...prev,
          { id: ++messageIdRef.current, role: "assistant", text: FALLBACK_REPLY, error: true },
        ]);
      }
    } catch (err) {
      const text =
        err instanceof ApiError && err.network
          ? `${SERVER_UNREACHABLE_MESSAGE}\n\nBu asistan yalnızca bilgilendirme amaçlıdır; teşhis ve tedavi için doktorunuza veya eczacınıza danışın.`
          : FALLBACK_REPLY;
      setMessages((prev) => [
        ...prev,
        { id: ++messageIdRef.current, role: "assistant", text, error: true },
      ]);
    } finally {
      setLoading(false);
    }
  };

  /** Onay kartındaki düğmeler: tercih kaydedilir ve bekleyen soru gönderilir. */
  const answerConsent = (allowed: boolean) => {
    writeExternalPref(allowed);
    setExternalAllowed(allowed);
    void send(pendingQuestion ?? "", allowed);
  };

  /** Penceredeki aç/kapat anahtarı: tercihi değiştirir, yeni yanıtlara uygulanır. */
  const toggleExternal = () => {
    const next = !externalAllowed;
    writeExternalPref(next);
    setExternalAllowed(next);
  };

  const canToggleExternal = chatStatus ? chatStatus.external_enabled : false;

  return (
    // Sohbet girişi her boyutta üst çubuktaki "Asistan" düğmesidir (App.tsx);
    // panel açıkken mobilde tam ekran sayfa, masaüstünde sağa yaslanmış
    // 400px panel — içerik App.tsx'te yer açar. Kapatma: başlıktaki X / Esc.
    <>
      {chatOpen && (
        <section
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label="Sohbet Asistanı"
          tabIndex={-1}
          className="fixed inset-x-0 inset-y-0 z-50 flex flex-col overflow-hidden bg-card
            focus:outline-none lg:inset-y-0 lg:left-auto lg:right-0 lg:w-[400px]
            lg:border-l lg:border-line lg:shadow-[-24px_0_60px_-18px_rgba(21,25,28,0.25)]"
        >
          {/* Koyu yeşil başlık çubuğu: bağlam özeti + küçült/kapat */}
          <header className="flex items-center gap-2.5 bg-accent-strong p-3.5 text-white">
            <span
              aria-hidden="true"
              className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/15"
            >
              <MessageCircleText className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">Sohbet Asistanı</p>
              <p className="pc-num truncate text-xs text-white/85">
                {currentDrugs.length} ilaç
                {scannedDrug ? ` · son tarama: ${scannedDrug.brand}` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMinimized((value) => !value)}
              aria-label={minimized ? "Sohbet penceresini genişlet" : "Sohbet penceresini küçült"}
              aria-pressed={minimized}
              className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/15 transition-colors hover:bg-white/25"
            >
              <Minus className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={closePanel}
              aria-label="Sohbet penceresini kapat"
              className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/15 transition-colors hover:bg-white/25"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </header>

          {!minimized && (
            <>
              {/* Mesaj geçmişi — canlı bölge: yeni yanıtlar ekran okuyucusuna
                  anons edilir */}
              <div
                ref={scrollRef}
                role="log"
                aria-live="polite"
                aria-label="Sohbet geçmişi"
                className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-subtle/60 p-4"
              >
                {messages.length === 0 && !consentPending && (
                  <div className="rounded-xl border border-line bg-card p-4 text-sm text-body">
                    <p className="font-bold text-ink">
                      {user ? `Merhaba, ${firstName(user.name)}!` : "Merhaba!"}
                    </p>
                    <p className="mt-1">
                      İlaçlarınız hakkında bilgi verebilir, etkileşim risklerini kontrol
                      edebilirim. Aşağıdaki hazır sorulardan birini seçebilir veya kendi
                      sorunuzu yazabilirsiniz.
                    </p>
                    <p className="mt-2 text-xs text-muted">
                      Yanıtlar bilgilendirme amaçlıdır; teşhis ve tedavi için doktorunuza
                      veya eczacınıza danışın.
                    </p>
                  </div>
                )}

                {/* Tek seferlik gizlilik onayı (dış servis açıksa ve tercih yoksa) */}
                {consentPending && (
                  <div className="rounded-xl bg-accent-soft p-4 text-sm text-ink">
                    <p className="flex items-start gap-2 font-bold text-accent-strong">
                      <ShieldCheck className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                      Sorularınız ve ilaç listeniz dış servise gider.
                    </p>
                    <p className="mt-1.5 text-xs text-body">
                      Yanıtınızı yapay zekâ sağlayıcıları üretebilir; bu ayarı daha sonra
                      penceredeki anahtarla değiştirebilirsiniz.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => answerConsent(true)}
                        className="min-h-11 rounded-[10px] bg-accent px-4 text-sm font-bold text-white transition-colors hover:bg-accent-strong"
                      >
                        Kabul et
                      </button>
                      <button
                        type="button"
                        onClick={() => answerConsent(false)}
                        className="min-h-11 rounded-[10px] bg-card px-4 text-sm font-bold text-body ring-1 ring-line-strong transition-colors hover:bg-subtle"
                      >
                        Katalog yanıtıyla devam et
                      </button>
                    </div>
                  </div>
                )}

                {messages.map((message) => (
                  <div
                    key={message.id}
                    className={message.role === "user" ? "flex justify-end" : "flex justify-start"}
                  >
                    {message.role === "user" ? (
                      <p className="max-w-[85%] rounded-xl rounded-br-sm bg-accent-soft p-3.5 text-base
                        font-semibold text-ink">
                        {message.text}
                      </p>
                    ) : (
                      <div
                        className={`max-w-[92%] space-y-2 rounded-xl rounded-bl-sm border p-4 text-base leading-relaxed ${
                          message.error
                            ? "border-danger/30 bg-danger-soft text-danger"
                            : "border-line bg-card text-body"
                        }`}
                      >
                        <p className="whitespace-pre-line">{message.text}</p>
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                          <button
                            type="button"
                            onClick={() => handleSpeak(message.text)}
                            aria-label="Bu yanıtı sesli oku"
                            className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent-strong transition-colors hover:ring-1 hover:ring-accent/40"
                          >
                            <Volume2 className="size-3.5" aria-hidden="true" />
                            Oku
                          </button>
                          {message.source && (
                            <span
                              className={`flex flex-wrap items-center gap-x-1.5 text-[11px] font-semibold ${
                                message.source === "local" ? "text-accent-strong" : "text-muted"
                              }`}
                            >
                              <span>{sourceLine(message.source, message.model)}</span>
                              {message.source !== "local" && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>Yapay zeka yanıtı — tıbbi tavsiye değildir</span>
                                </>
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}

                {loading && (
                  <div className="flex justify-start">
                    <p
                      role="status"
                      className="inline-flex items-center gap-2 rounded-xl border border-line bg-card p-4 text-sm font-semibold text-muted"
                    >
                      <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                      Yanıt hazırlanıyor…
                    </p>
                  </div>
                )}
              </div>

              {/* Alt bölüm: sesli okuma + dış servis anahtarı + hızlı sorular +
                  giriş kutusu */}
              <div className="border-t border-line bg-card p-3">
                {/* Yanıtları otomatik sesli okuma anahtarı (varsayılan açık) */}
                <div className="mb-2 flex items-center justify-between gap-2 rounded-xl bg-subtle px-3 py-2">
                  <label htmlFor="chat-autoread" className="text-xs font-bold text-body">
                    Yanıtları sesli oku
                  </label>
                  <button
                    id="chat-autoread"
                    type="button"
                    role="switch"
                    aria-checked={autoRead}
                    onClick={() => {
                      const next = !autoRead;
                      writeAutoReadPref(next);
                      setAutoRead(next);
                    }}
                    className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                      autoRead ? "bg-accent" : "bg-line-strong"
                    }`}
                  >
                    <span className="sr-only">
                      Yanıtları sesli okumayı {autoRead ? "kapat" : "aç"}
                    </span>
                    <span
                      aria-hidden="true"
                      className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${
                        autoRead ? "left-[22px]" : "left-0.5"
                      }`}
                    />
                  </button>
                </div>

                {/* Dış yapay zekâ aç/kapat anahtarı (onaydan sonra her zaman görünür) */}
                {chatStatus?.consent_required && (
                  /* key: koşullu kardeş eklendiğinde form/input'un yeniden kurulmasını engeller */
                  <div
                    key="chat-external-toggle"
                    className="mb-2 flex items-center justify-between gap-2 rounded-xl bg-subtle px-3 py-2"
                  >
                    <label htmlFor="chat-external" className="text-xs font-bold text-body">
                      Dış yapay zekâ {externalAllowed ? "açık" : "kapalı"}
                      {!canToggleExternal && " (sunucuda kapalı)"}
                    </label>
                    <button
                      id="chat-external"
                      type="button"
                      role="switch"
                      aria-checked={externalAllowed}
                      disabled={!canToggleExternal}
                      onClick={toggleExternal}
                      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                        externalAllowed ? "bg-accent" : "bg-line-strong"
                      }`}
                    >
                      <span className="sr-only">
                        Dış yapay zekâyı {externalAllowed ? "kapat" : "aç"}
                      </span>
                      <span
                        aria-hidden="true"
                        className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${
                          externalAllowed ? "left-[22px]" : "left-0.5"
                        }`}
                      />
                    </button>
                  </div>
                )}

                <div className="mb-2 flex flex-wrap gap-1.5">
                  {QUICK_QUESTIONS.map((question) => (
                    <button
                      key={question}
                      type="button"
                      onClick={() => void send(question)}
                      disabled={loading}
                      className="rounded-full border border-line bg-card px-3 py-1 text-xs font-semibold
                        text-body transition-colors hover:bg-accent-soft hover:text-accent-strong
                        disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {question}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void send(input);
                  }}
                  className="flex items-center gap-2"
                >
                  <label htmlFor="chat-input" className="sr-only">
                    Sorunuzu yazın
                  </label>
                  <input
                    id="chat-input"
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    placeholder="Sorunuzu yazın…"
                    className={`${INPUT} flex-1`}
                  />
                  <button
                    type="submit"
                    disabled={loading || !input.trim()}
                    className={`min-h-11 shrink-0 rounded-[10px] px-4 text-sm font-bold transition-colors
                      disabled:cursor-not-allowed disabled:opacity-40 ${ACCENT_SOLID}`}
                  >
                    {loading ? "…" : "Gönder"}
                  </button>
                  {speaking && (
                    <button
                      type="button"
                      onClick={handleStopSpeaking}
                      aria-label="Sesli okumayı durdur"
                      className="min-h-11 shrink-0 rounded-[10px] bg-card px-3 text-sm font-bold text-muted
                        ring-1 ring-line transition-colors hover:bg-subtle"
                    >
                      <Volume2 className="size-4" aria-hidden="true" />
                    </button>
                  )}
                </form>
              </div>
            </>
          )}
        </section>
      )}
    </>
  );
}
