// Uygulama geneli durum bağlamı (context): App.tsx'teki tüm paylaşılan state
// burada yaşar; bileşenler 14 ayrı prop yerine tek useApp() ile erişir.
//   - Görünümler (ViewId), ilaç listesi + gün planı, katalog, son tarama,
//     etkileşim sonucu + kontrol tetikleyicisi, sesli okuma durumu, İlaç Detay
//     Modalı, sohbet penceresi açıklığı.
//   - Sunucu durumu: açılışta GET /health ile denetlenir; başarısızsa
//     serverStatus "offline" olur ve tüm sayfalarda üst bant gösterilir.
//   - Üyelik: token localStorage'da; giriş/çıkış/misafir akışları buradan.
//   - Büyük yazı modu + demo modu (?demo=1) tercihleri.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { fetchDrugs, fetchHealth, fetchMe, fetchUserState, saveUserState } from "../api";
import type { HealthResponse } from "../types";
import DrugDetailModal from "../components/DrugDetailModal";
import { countWarnings } from "../components/ui-meta";
import { speak, stopSpeaking } from "../speech";
import { todayKey } from "../date";
import { EXPIRY_NOTES, expiryStatus, formatExpiryTr } from "../expiry";
import { readStoredCheck, writeStoredCheck } from "../last-check";
import type {
  ActivityEntry,
  AuthUser,
  Drug,
  InteractionsResponse,
  MedicationItem,
  ScanResponse,
  ViewId,
} from "../types";

/** "Son işlemler" listesinde tutulan en fazla kayıt sayısı. */
const MAX_ACTIVITY = 8;

/** İşlem geçmişi saat damgası — "14:50" biçimi. */
function nowTime(): string {
  return new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
}

/** Sunucu bağlantı durumu; "checking" yalnız açılış anında. */
export type ServerStatus = "checking" | "online" | "offline";

/** Oturum token'ının saklandığı localStorage anahtarı. */
const TOKEN_KEY = "pharmacare-token";
/** Büyük yazı modu tercihi. */
const LARGE_MODE_KEY = "pharmacare-large-mode";

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // localStorage kullanılamıyor — yoksay
  }
}

function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* yoksay */
  }
}

/** ?demo=1 ile açıldıysa gizli demo modu aktiftir (fuar sunumu için). */
function detectDemoMode(): boolean {
  try {
    return new URLSearchParams(window.location.search).has("demo");
  } catch {
    return false;
  }
}

export interface AppContextValue {
  // Gezinme
  view: ViewId;
  setView: (view: ViewId) => void;
  // Sunucu durumu + katalog
  serverStatus: ServerStatus;
  refreshServer: () => void;
  knownDrugs: Drug[];
  reloadCatalog: () => void;
  /** GET /health'den gelen katalog sayıları (bağlı değilken null). */
  catalogCounts: { rich: number; basic: number } | null;
  // İlaç listesi ve günlük plan
  medications: MedicationItem[];
  addMedication: (name: string) => void;
  addMedicationAt: (name: string, time: MedicationItem["timeOfDay"]) => void;
  removeMedication: (name: string) => void;
  toggleTaken: (name: string) => void;
  toggleTakenDate: (name: string, date: string) => void;
  changeTime: (name: string, time: MedicationItem["timeOfDay"]) => void;
  // Etkileşim kontrolü
  interactions: InteractionsResponse | null;
  handleInteractionsResult: (result: InteractionsResponse | null) => void;
  checkTrigger: number;
  triggerInteractionCheck: () => void;
  sendToInteractionCheck: (name: string) => void;
  // Tarama
  lastScan: ScanResponse | null;
  handleScanResult: (result: ScanResponse) => void;
  setScanExpiry: (isoDate: string) => void;
  // İlaç Detay Modalı
  openDrugDetail: (drug: Drug) => void;
  // Sohbet penceresi ("Sor" düğmesi açar)
  chatOpen: boolean;
  setChatOpen: (open: boolean) => void;
  // Sesli okuma
  speaking: boolean;
  handleSpeak: (text: string) => boolean;
  handleStopSpeaking: () => void;
  readMedicationsAloud: () => void;
  /** Sesli komut: "ilaçlarımı oku" / "etkileşim kontrol et". */
  handleVoiceCommand: (command: "read-medications" | "check-interactions") => void;
  /** En son sesli okunan metin ("Tekrar" için). */
  lastSpoken: string;
  /** Son işlemler geçmişi (en yeni kayıt üstte, oturumluk). */
  activity: ActivityEntry[];
  logActivity: (text: string) => void;
  clearActivity: () => void;
  // Üyelik
  user: AuthUser | null;
  showAuth: boolean;
  setShowAuth: (show: boolean) => void;
  applySession: (token: string, user: AuthUser) => Promise<void>;
  logout: () => void;
  // Tercihler
  largeMode: boolean;
  toggleLargeMode: () => void;
  demoMode: boolean;
  booting: boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

/** Uygulama geneli durumuna erişim; AppProvider dışında kullanılamaz. */
// oxlint-disable-next-line react/only-export-components -- bağlam dosyası: sağlayıcı ve kanca birlikte dışa aktarılır
export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) {
    throw new Error("useApp yalnız AppProvider içinde kullanılabilir.");
  }
  return value;
}

export default function AppProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<ViewId>("overview");
  const [medications, setMedications] = useState<MedicationItem[]>([]);
  const [knownDrugs, setKnownDrugs] = useState<Drug[]>([]);
  const [serverStatus, setServerStatus] = useState<ServerStatus>("checking");
  const [catalogCounts, setCatalogCounts] = useState<{ rich: number; basic: number } | null>(null);
  const [lastScan, setLastScan] = useState<ScanResponse | null>(null);
  const [interactions, setInteractions] = useState<InteractionsResponse | null>(null);
  const [checkTrigger, setCheckTrigger] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const [detailDrug, setDetailDrug] = useState<Drug | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  // Son İşlemler: tarama, ekleme/çıkarma, etkileşim kontrolü ve SKT girişi
  // saat damgasıyla burada tutulur (oturumluk, kalıcı değil). Günlük hesaba
  // aittir: çıkışta ve başka bir hesapla girişte temizlenir — ortak bilgisayarda
  // sonraki kullanıcı öncekinin sağlık işlemlerini görmez.
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const activityIdRef = useRef(0);
  const [lastSpoken, setLastSpoken] = useState("");

  // ------------------------------------------------------------------
  // Üyelik: token localStorage'da; "Misafir" modunda token yoktur.
  // ------------------------------------------------------------------
  const [token, setToken] = useState<string | null>(() => readStored(TOKEN_KEY));
  const [user, setUser] = useState<AuthUser | null>(null);
  const [showAuth, setShowAuth] = useState(true);
  const [booting, setBooting] = useState(true);
  // Hesaptaki ilaç listesi yüklenmeden backend'e yazma yapma (yarış durumu).
  const stateLoadedRef = useRef(false);

  const [largeMode, setLargeMode] = useState<boolean>(() => readStored(LARGE_MODE_KEY) === "1");
  const [demoMode] = useState<boolean>(detectDemoMode);

  // ------------------------------------------------------------------
  // Sesli okuma: tüm bileşenler bu iki handler'ı kullanır.
  // ------------------------------------------------------------------
  const logActivity = useCallback((text: string) => {
    activityIdRef.current += 1;
    setActivity((prev) =>
      [{ id: activityIdRef.current, time: nowTime(), text }, ...prev].slice(0, MAX_ACTIVITY),
    );
  }, []);

  const clearActivity = useCallback(() => setActivity([]), []);

  const handleSpeak = useCallback((text: string): boolean => {
    const started = speak(text, () => setSpeaking(false));
    if (started) setLastSpoken(text);
    setSpeaking(started);
    return started;
  }, []);

  const handleStopSpeaking = useCallback(() => {
    stopSpeaking();
    setSpeaking(false);
  }, []);

  const readMedicationsAloud = useCallback(() => {
    const text =
      medications.length > 0
        ? `Kullandığınız ilaçlar: ${medications
            .map((m) => `${m.name}, ${m.timeOfDay}`)
            .join(", ")}.`
        : "İlaç listeniz şu anda boş.";
    handleSpeak(text);
    logActivity("İlaç listesi sesli okundu");
  }, [medications, handleSpeak, logActivity]);

  // ------------------------------------------------------------------
  // Etkileim kontrolü tetikleyicisi
  // ------------------------------------------------------------------
  const triggerInteractionCheck = useCallback(() => {
    setCheckTrigger((count) => count + 1);
  }, []);

  /** Sesli komut: "ilaçlarımı oku" / "etkileşim kontrol et". */
  const handleVoiceCommand = useCallback(
    (command: "read-medications" | "check-interactions") => {
      if (command === "read-medications") {
        readMedicationsAloud();
      } else {
        triggerInteractionCheck();
        setView("interactions");
      }
    },
    [readMedicationsAloud, triggerInteractionCheck],
  );

  // ------------------------------------------------------------------
  // Sunucu durumu + katalog: açılışta GET /health + GET /drugs.
  // ------------------------------------------------------------------
  const reloadCatalog = useCallback(() => {
    fetchDrugs()
      .then((drugs) => setKnownDrugs(drugs))
      .catch(() => setKnownDrugs([]));
  }, []);

  const refreshServer = useCallback(() => {
    setServerStatus("checking");
    fetchHealth()
      .then((health: HealthResponse) => {
        setServerStatus("online");
        setCatalogCounts({
          rich: health.catalog?.rich ?? 0,
          basic: health.catalog?.basic ?? 0,
        });
      })
      .catch(() => setServerStatus("offline"));
    reloadCatalog();
  }, [reloadCatalog]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- açılışta GET /health + GET /drugs ağ isteğiyle dış sistem senkronu; "checking" durumu isteğin sonucudur
    refreshServer();
  }, [refreshServer]);

  // ------------------------------------------------------------------
  // Açılışta kayıtlı token varsa doğrula (GET /auth/me); geçerliyse kullanıcı
  // profilini ve hesaptaki ilaç listesini yükle, oturum ekranını atla.
  // ------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    const restore = async () => {
      if (!token) {
        setBooting(false);
        return;
      }
      try {
        const me = await fetchMe(token);
        if (cancelled) return;
        setUser(me.user);
        const meds = await fetchUserState(token);
        if (cancelled) return;
        setMedications(meds);
        // Sayfa yenilendi: ilaç listesi aynı kalan son kontrol sonucu geri gelir.
        setInteractions(readStoredCheck(me.user.name, meds));
        stateLoadedRef.current = true;
        setShowAuth(false);
      } catch {
        if (!cancelled) {
          try {
            localStorage.removeItem(TOKEN_KEY);
          } catch {
            /* yoksay */
          }
          setToken(null);
        }
      } finally {
        if (!cancelled) setBooting(false);
      }
    };
    void restore();
    return () => {
      cancelled = true;
    };
    // Yalnızca açılışta çalışır.
  }, [token]);

  // Giriş yapılmışken ilaç listesi değişince backend'e kaydet (kısa beklemeyle
  // ardışık değişiklikler birleşir). Misafir modunda hiçbir şey gönderilmez.
  useEffect(() => {
    if (!token || !stateLoadedRef.current) return;
    const handle = window.setTimeout(() => {
      saveUserState(token, medications).catch(() => {
        /* senkron başarısız — yerel kullanım kesintisiz sürer */
      });
    }, 700);
    return () => window.clearTimeout(handle);
  }, [medications, token]);

  // Büyük yazı modunu <html>'e uygula ve tercihi sakla
  useEffect(() => {
    document.documentElement.classList.toggle("a11y-large", largeMode);
    writeStored(LARGE_MODE_KEY, largeMode ? "1" : "0");
  }, [largeMode]);

  const toggleLargeMode = useCallback(() => setLargeMode((value) => !value), []);

  // ------------------------------------------------------------------
  // İlaç listesi işlemleri (takenDates: "YYYY-MM-DD" anahtar dizisi)
  // ------------------------------------------------------------------
  const addMedication = useCallback(
    (name: string) => {
      setMedications((prev) =>
        prev.some((m) => m.name === name)
          ? prev
          : [...prev, { name, timeOfDay: "Sabah", takenDates: [] }],
      );
      logActivity(`${name} ilaç listesine eklendi`);
    },
    [logActivity],
  );

  /** İlacı doğrudan belirtilen saat dilimine ekler; listedeyse saatini günceller. */
  const addMedicationAt = useCallback(
    (name: string, time: MedicationItem["timeOfDay"]) => {
      setMedications((prev) => {
        const found = prev.find((m) => m.name === name);
        if (found) {
          return prev.map((m) => (m.name === name ? { ...m, timeOfDay: time } : m));
        }
        return [...prev, { name, timeOfDay: time, takenDates: [] }];
      });
      logActivity(`${name} → ${time} saat dilimine eklendi`);
    },
    [logActivity],
  );

  const removeMedication = useCallback(
    (name: string) => {
      setMedications((prev) => prev.filter((m) => m.name !== name));
      logActivity(`${name} ilaç listesinden çıkarıldı`);
    },
    [logActivity],
  );

  const toggleTakenDate = useCallback((name: string, date: string) => {
    setMedications((prev) =>
      prev.map((m) =>
        m.name === name
          ? {
              ...m,
              takenDates: m.takenDates.includes(date)
                ? m.takenDates.filter((d) => d !== date)
                : [...m.takenDates, date],
            }
          : m,
      ),
    );
  }, []);

  const toggleTaken = useCallback(
    (name: string) => {
      toggleTakenDate(name, todayKey());
    },
    [toggleTakenDate],
  );

  const changeTime = useCallback((name: string, time: MedicationItem["timeOfDay"]) => {
    setMedications((prev) => prev.map((m) => (m.name === name ? { ...m, timeOfDay: time } : m)));
  }, []);

  const sendToInteractionCheck = useCallback(
    (name: string) => {
      addMedication(name);
      setCheckTrigger((count) => count + 1);
      setView("interactions");
    },
    [addMedication],
  );

  const handleInteractionsResult = useCallback(
    (result: InteractionsResponse | null) => {
      setInteractions(result);
      // Hesaba özgü kayıt: liste değişmediği sürece yenilenince de görünür.
      writeStoredCheck(user?.name ?? null, result);
      if (result) {
        // Uyarı sayımı tek tanımdan: yalnız Ciddi / Önemli uyarıdır.
        const warnings = countWarnings(result.interactions).total;
        logActivity(
          `Etkileşim kontrolü: ${result.checked_count} ilaç, ${warnings} uyarı`,
        );
      }
    },
    [logActivity, user],
  );

  // ------------------------------------------------------------------
  // Tarama sonucu (gerçek tarama, manuel seçim ve demo senaryoları dahil)
  // ------------------------------------------------------------------
  const handleScanResult = useCallback(
    (result: ScanResponse) => {
      setLastScan(result);
      setView("scan");
      if (result.drug) {
        const methodLabels: Record<string, string> = {
          ocr: "OCR",
          filename: "dosya adı",
          manual: "manuel seçim",
          demo: "demo",
        };
        logActivity(
          `${result.drug.brand} tarandı (${methodLabels[result.method] ?? result.method}, %${result.confidence} güven)`,
        );
      } else {
        logActivity("Tarama yapıldı — eşleşme bulunamadı");
      }
    },
    [logActivity],
  );

  /** Manuel SKT girişi: son taranan ilacın SKT'sini lastScan'e işler. */
  const setScanExpiry = useCallback(
    (isoDate: string) => {
      const status = expiryStatus(isoDate);
      setLastScan((prev) =>
        prev
          ? {
              ...prev,
              expiry_date: isoDate,
              expiry_status: status,
              expiry_note: EXPIRY_NOTES[status],
            }
          : prev,
      );
      logActivity(`SKT girildi: ${formatExpiryTr(isoDate)}`);
    },
    [logActivity],
  );

  // ------------------------------------------------------------------
  // İlaç Detay Modalı + sohbet penceresi
  // ------------------------------------------------------------------
  const openDrugDetail = useCallback((drug: Drug) => {
    setDetailDrug(drug);
  }, []);

  // ------------------------------------------------------------------
  // Üye oturumu: giriş / çıkış / misafir akışları
  // ------------------------------------------------------------------
  const applySession = useCallback(
    async (authToken: string, account: AuthUser) => {
      // Yeni hesap: önceki kullanıcının günlüğü ve sonucu taşınmaz.
      setActivity([]);
      setInteractions(null);
      logActivity(`${account.name} hesabına giriş yapıldı`);
    setToken(authToken);
    setUser(account);
    setShowAuth(false);
    // Hesap verisi yüklenene kadar backend'e yazma (misafir/boş listeyi
    // hesabın üzerine yazma yarışını engeller).
    stateLoadedRef.current = false;
    writeStored(TOKEN_KEY, authToken);
    try {
      const meds = await fetchUserState(authToken);
      setMedications(meds);
      // Bu hesabın son kontrolü, ilaç listesi değişmediyse geri gelir.
      setInteractions(readStoredCheck(account.name, meds));
    } catch {
      /* liste alınamadı — boş listeyle devam eder, hata gösterilmez */
    } finally {
      stateLoadedRef.current = true;
    }
  }, [logActivity]);

  const logout = useCallback(() => {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* yoksay */
    }
    stateLoadedRef.current = false;
    setToken(null);
    setUser(null);
    setMedications([]);
    setInteractions(null);
    // Oturuma ait kişisel izler: işlem günlüğü, son okutulan ilaç ve okunan metin.
    setActivity([]);
    setLastScan(null);
    setLastSpoken("");
    setShowAuth(true);
    setView("overview");
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      view,
      setView,
      serverStatus,
      refreshServer,
      knownDrugs,
      reloadCatalog,
      catalogCounts,
      medications,
      addMedication,
      addMedicationAt,
      removeMedication,
      toggleTaken,
      toggleTakenDate,
      changeTime,
      interactions,
      handleInteractionsResult,
      checkTrigger,
      triggerInteractionCheck,
      sendToInteractionCheck,
      lastScan,
      handleScanResult,
      setScanExpiry,
      openDrugDetail,
      chatOpen,
      setChatOpen,
      speaking,
      handleSpeak,
      handleStopSpeaking,
      readMedicationsAloud,
      handleVoiceCommand,
      lastSpoken,
      activity,
      logActivity,
      clearActivity,
      user,
      showAuth,
      setShowAuth,
      applySession,
      logout,
      largeMode,
      toggleLargeMode,
      demoMode,
      booting,
    }),
    [
      view,
      serverStatus,
      refreshServer,
      knownDrugs,
      reloadCatalog,
      catalogCounts,
      medications,
      addMedication,
      addMedicationAt,
      removeMedication,
      toggleTaken,
      toggleTakenDate,
      changeTime,
      interactions,
      handleInteractionsResult,
      checkTrigger,
      triggerInteractionCheck,
      sendToInteractionCheck,
      lastScan,
      handleScanResult,
      setScanExpiry,
      openDrugDetail,
      chatOpen,
      speaking,
      handleSpeak,
      handleStopSpeaking,
      readMedicationsAloud,
      handleVoiceCommand,
      lastSpoken,
      activity,
      logActivity,
      clearActivity,
      user,
      showAuth,
      applySession,
      logout,
      largeMode,
      toggleLargeMode,
      demoMode,
      booting,
    ],
  );

  // DrugDetailModal'a detay ilacı prop olarak değil, ayrı küçük bir kanalla
  // veriyoruz: modal kendi penceresini kapatır.
  return (
    <AppContext.Provider value={value}>
      {children}
      <DrugDetailBridge drug={detailDrug} onClose={() => setDetailDrug(null)} />
    </AppContext.Provider>
  );
}

// İlaç Detay Modalı AppProvider içinde tek instance olarak yaşar; böylece her
// sayfadan useApp().openDrugDetail ile açılabilir.
function DrugDetailBridge({ drug, onClose }: { drug: Drug | null; onClose: () => void }) {
  const { medications, knownDrugs, speaking, handleSpeak, handleStopSpeaking, addMedication } =
    useApp();
  return (
    <DrugDetailModal
      drug={drug}
      medications={medications}
      knownDrugs={knownDrugs}
      speaking={speaking}
      onSpeak={handleSpeak}
      onStop={handleStopSpeaking}
      onAdd={addMedication}
      onClose={onClose}
    />
  );
}
