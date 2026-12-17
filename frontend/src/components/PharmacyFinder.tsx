// Yakındaki eczaneler görünümü:
//   - Konum ya da semt seçilmeden liste GÖSTERİLMEZ (İstanbul'un rastgele
//     ilk 20 kaydı gerçek veri gibi sunulmaz). Açılışta tek birincil eylem:
//     "Konumumu kullan"; ikinci yol semt seçimi / ad araması.
//   - Liste KART YIGINI DEĞİL, tek kart içinde ince çizgiyle ayrılmış
//     SATIRLAR hâlinde: ad (600) -> durum satırı (renkli nokta + metin;
//     open_now null -> "Açılış saati bilinmiyor", asla tahmin yok) -> adres
//     -> mesafe rozeti (tablo rakamı) -> tel: bağlantısı -> Yol tarifi.
//     "Harita" ve "Sesli oku" çerçevesiz sessiz eylemlerdir; satırda TEK
//     çerçeveli ikincil eylem Yol tarifi'dir.
//   - Konum biliniyorsa sonuçlar mesafe bandına göre gruplanır
//     ("500 m içinde" / "1 km içinde" / "Daha uzak").
//   - "Şu anda açık" süzgeci yalnız açılış saati bilinen eczaneleri karar
//     vererek daraltır; bilgi yoksa eczane listelenmeye devam eder.
//   - Listenin üstünde dürüst işaret: "Günlük nöbetçi liste — İstanbul
//     Eczacı Odası" dış bağlantısı (duty_list_url); hiçbir eczane nöbetçi
//     diye etiketlenmez. Altta ZORUNLU atıf (attribution) ve 112 notu.
//   - Yükleniyor: iskelet satırlar. Hata: adı + çözümü olan bant.
//   - Ardışık aramalarda geç dönen eski yanıt yenisini EZMEZ (sıra numarası).
//   - Alınan konum localStorage'a yazılır; Dashboard önizlemesi aynı
//     konumu kullanır (kullanıcı izni olmadan konum istenmez).

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  ChevronDown,
  ExternalLink,
  Info,
  LocateFixed,
  MapPin,
  Navigation,
  Phone,
  RotateCw,
  Search,
  Volume2,
  X,
} from "lucide-react";
import { fetchNearbyPharmacies } from "../api";
import { useApp } from "../context/AppContext";
import { CARD, GHOST } from "./ui";
import type { Pharmacy } from "../types";

/** Son kullanılan konumun saklandığı anahtar (Dashboard önizlemesi de okur). */
export const LAST_LOCATION_KEY = "pharmacare-last-location";

/** "Daha fazla göster" ile istenen en büyük sayfa (sunucu üst sınırı 50). */
const PHARMACY_PAGE_MAX = 50;
/** İlçe çiplerinden açılışta gösterilen sayı; kalanı "Tüm ilçeler" ile açılır. */
const DISTRICT_PREVIEW = 12;

// Bu dosyaya özgü yerel ilkeller (ui.tsx'te karşılığı yok):
/** İkincil çerçeveli eylem: beyaz zemin + ince çerçeve + mürekkep metin + yeşil ikon. */
const BTN_SECONDARY =
  "inline-flex items-center justify-center gap-2 rounded-[10px] border border-[#d8d4cb] " +
  "bg-white text-[#15191c] transition-colors hover:bg-[#f1efea]";
/** Sessiz eylem: çerçevesiz, yeşil metin + yeşil ikon; hover'da açık yeşil ton. */
const BTN_QUIET =
  "inline-flex items-center gap-1.5 rounded-[10px] px-2 py-1.5 text-sm font-semibold " +
  "text-[#0b5540] transition-colors hover:bg-[#e6f1ec]";
/** Yeşil tonlu rozet (mesafe / açık durumu). */
const BADGE_GREEN = "bg-[#e6f1ec] text-[#0b5540]";

/** İstanbul'un ilçeleri — katalog yalnız İstanbul eczanelerini içerir. */
const ISTANBUL_DISTRICTS = [
  "Adalar", "Arnavutköy", "Ataşehir", "Avcılar", "Bağcılar", "Bahçelievler",
  "Bakırköy", "Başakşehir", "Bayrampaşa", "Beşiktaş", "Beykoz", "Beylikdüzü",
  "Beyoğlu", "Büyükçekmece", "Çatalca", "Çekmeköy", "Esenler", "Esenyurt",
  "Eyüpsultan", "Fatih", "Gaziosmanpaşa", "Güngören", "Kadıköy", "Kağıthane",
  "Kartal", "Küçükçekmece", "Maltepe", "Pendik", "Sancaktepe", "Sarıyer",
  "Silivri", "Sultanbeyli", "Sultangazi", "Şile", "Şişli", "Tuzla", "Ümraniye",
  "Üsküdar", "Zeytinburnu",
] as const;

/** Mesafe bantları: konum biliniyorsa sonuçlar bu başlıklarla gruplanır. */
const DISTANCE_BANDS = ["500 m içinde", "1 km içinde", "Daha uzak"] as const;

/** Mesafeyi Türkçe biçimde gösterir: "850 m" / "1,4 km" / "12 km". */
function formatDistance(km: number): string {
  if (km < 1) {
    return `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m`;
  }
  if (km < 10) return `${km.toFixed(1).replace(".", ",")} km`;
  return `${km.toFixed(0)} km`;
}

/** Mesafe bandı indeksi: 0 = 500 m içi, 1 = 1 km içi, 2 = daha uzak. */
function distanceBand(km: number): number {
  if (km <= 0.5) return 0;
  if (km <= 1) return 1;
  return 2;
}

/** Bir eczane satırı için sesli okunacak Türkçe özet metni. */
function speakText(p: Pharmacy): string {
  const distance =
    p.distance_km != null ? ` Tahmini mesafe ${formatDistance(p.distance_km)}.` : "";
  return `${p.name}. ${p.address}. Durum: ${p.status_note}. Telefon: ${p.phone}.${distance}`;
}

/**
 * Durum satırı: nokta rengi + tek metin. open_now null ise saat TAHMİN
 * EDİLMEZ: "Açılış saati bilinmiyor" denir.
 */
function statusLine(p: Pharmacy): { dot: string; label: string } {
  if (p.is_24h) {
    return { dot: "bg-[#0f6b4f]", label: "Açık · 7/24" };
  }
  if (p.open_now === true) {
    return { dot: "bg-[#0f6b4f]", label: p.hours ? `Açık · Bugün ${p.hours}` : "Açık" };
  }
  if (p.open_now === false) {
    // Açılış saati yalnız OSM açılış aralığından okunur; ayrıştırılamıyorsa bilinmez.
    const start = p.hours.split(/[–—-]/)[0]?.trim();
    return {
      dot: "bg-[#646b73]",
      label: start ? `Kapalı · ${start}'da açılır` : "Kapalı · Açılış saati bilinmiyor",
    };
  }
  return { dot: "bg-[#9aa1a8]", label: "Açılış saati bilinmiyor" };
}

type Coordinates = { lat: number; lon: number };

function readLastLocation(): Coordinates | null {
  try {
    const raw = localStorage.getItem(LAST_LOCATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Coordinates>;
    if (typeof parsed.lat === "number" && typeof parsed.lon === "number") {
      return { lat: parsed.lat, lon: parsed.lon };
    }
  } catch {
    /* yoksay */
  }
  return null;
}

/** Eczane anahtarı: ad + koordinat (aynı adlı şubeler ayrılır). */
function pharmacyKey(p: Pharmacy): string {
  return `${p.name}-${p.lat}-${p.lon}`;
}

/** Adres satırı: adres zaten ilçe adını içeriyorsa ilçe yinelenmez
 *  ("… Kadıköy · Kadıköy" yerine tek kez). */
function addressLine(p: Pharmacy): string {
  if (!p.address) return p.district;
  const norm = (value: string) => value.toLocaleLowerCase("tr-TR");
  return p.district && !norm(p.address).includes(norm(p.district))
    ? `${p.address} · ${p.district}`
    : p.address;
}

/** Tek eczane satırı (liste kartının içinde ince çizgiyle ayrılır).
 *  Masaüstünde satır SEÇİLİR ve eylemler sağdaki ayrıntı panelinde yaşar;
 *  mobilde satır içi eylemler korunur. */
function PharmacyRow({
  p,
  selected,
  onSelect,
  onSpeak,
}: {
  p: Pharmacy;
  selected: boolean;
  onSelect: () => void;
  onSpeak: (text: string) => boolean;
}) {
  const status = statusLine(p);
  const googleUrl = `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;
  const osmUrl = `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=17/${p.lat}/${p.lon}`;
  return (
    <li
      className={`p-4 transition-colors sm:px-5 ${selected ? "bg-[#eef6f2]" : "hover:bg-[#f4f9f6]"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          {/* Ad: satırı seçer (klavyeyle de erişilebilir) */}
          <button
            type="button"
            onClick={onSelect}
            aria-pressed={selected}
            className="block max-w-full truncate rounded text-left text-base font-semibold text-[#15191c] transition-colors hover:text-[#0b5540]"
            title={`${p.name} — ayrıntıyı göster`}
          >
            {p.name}
          </button>
          {/* Durum satırı: renkli nokta + metin (renk tek başına bilgi taşımaz) */}
          <p className="mt-0.5 flex items-center gap-2 text-sm font-medium text-[#3b4148]">
            <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${status.dot}`} />
            {status.label}
          </p>
          {addressLine(p) && (
            <p className="mt-0.5 text-base text-[#3b4148]">{addressLine(p)}</p>
          )}
        </div>
        {p.distance_km != null && (
          <span
            className={`pc-num shrink-0 rounded-full px-2.5 py-1 text-sm font-bold ring-1 ring-[#d7e5df] ${BADGE_GREEN}`}
          >
            {formatDistance(p.distance_km)}
          </span>
        )}
      </div>

      {/* Satır içi eylemler: yalnız dar ekranda (masaüstünde ayrıntı panelinde) */}
      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 lg:hidden">
        {p.phone && (
          <a
            href={`tel:${p.phone.replace(/\s/g, "")}`}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0b5540] underline decoration-[#a9c9bc] underline-offset-2 transition-colors hover:text-[#0f6b4f]"
          >
            <Phone className="size-4" aria-hidden="true" />
            {p.phone}
          </a>
        )}
        {/* Satırın tek çerçeveli ikincil eylemi: Yol tarifi */}
        <a href={googleUrl} target="_blank" rel="noopener noreferrer" className={`${BTN_SECONDARY} px-3.5 py-2 text-sm font-semibold`}>
          <Navigation className="size-4 text-[#0f6b4f]" aria-hidden="true" />
          Yol tarifi
        </a>
        {/* Sessiz eylemler: çerçevesiz yeşil */}
        <a href={osmUrl} target="_blank" rel="noopener noreferrer" className={BTN_QUIET}>
          <MapPin className="size-4" aria-hidden="true" />
          Harita
        </a>
        <button
          type="button"
          onClick={() => onSpeak(speakText(p))}
          aria-label={`${p.name} bilgilerini sesli oku`}
          className={BTN_QUIET}
        >
          <Volume2 className="size-4" aria-hidden="true" />
          Sesli oku
        </button>
      </div>
    </li>
  );
}

/** Seçili eczane ayrıntısı (masaüstünde sağ kolon; mobilde satır içi eylemler var). */
function PharmacyDetail({
  p,
  onSpeak,
}: {
  p: Pharmacy;
  onSpeak: (text: string) => boolean;
}) {
  const status = statusLine(p);
  const googleUrl = `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;
  const osmUrl = `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=17/${p.lat}/${p.lon}`;
  return (
    <div className={`${CARD} p-5`}>
      <h2 className="text-lg font-bold text-[#15191c]">{p.name}</h2>
      <p className="mt-1 flex items-center gap-2 text-sm font-semibold text-[#3b4148]">
        <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${status.dot}`} />
        {status.label}
      </p>
      {addressLine(p) && (
        <p className="mt-1.5 text-base leading-relaxed text-[#3b4148]">{addressLine(p)}</p>
      )}
      {/* Tam saat aralığı: yalnız durum satırında yazmıyorsa (kapalı eczane)
          tamamlayıcı olarak gösterilir; saat bilinmiyorsa ikinci bir "bilinmiyor"
          satırına gerek yok — durum satırı bunu zaten söyler. */}
      {p.hours && !status.label.includes(p.hours) && (
        <p className="pc-num mt-1 text-sm text-[#646b73]">Açılış saatleri: {p.hours}</p>
      )}

      <div className="mt-4 space-y-2.5 border-t border-[#eeece7] pt-4">
        {p.phone && (
          <a
            href={`tel:${p.phone.replace(/\s/g, "")}`}
            className="flex items-center gap-2 text-base font-semibold text-[#0b5540] underline decoration-[#a9c9bc] underline-offset-2 transition-colors hover:text-[#0f6b4f]"
          >
            <Phone className="size-4" aria-hidden="true" />
            {p.phone}
          </a>
        )}
        {/* Panelin tek çerçeveli ikincil eylemi: Yol tarifi */}
        <a
          href={googleUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={`${BTN_SECONDARY} px-4 py-2.5 text-sm font-semibold`}
        >
          <Navigation className="size-4 text-[#0f6b4f]" aria-hidden="true" />
          Yol tarifi
        </a>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <a href={osmUrl} target="_blank" rel="noopener noreferrer" className={BTN_QUIET}>
            <MapPin className="size-4" aria-hidden="true" />
            Harita
          </a>
          <button
            type="button"
            onClick={() => onSpeak(speakText(p))}
            aria-label={`${p.name} bilgilerini sesli oku`}
            className={BTN_QUIET}
          >
            <Volume2 className="size-4" aria-hidden="true" />
            Sesli oku
          </button>
        </div>
      </div>
    </div>
  );
}

export default function PharmacyFinder() {
  const { speaking, handleSpeak, handleStopSpeaking, serverStatus } = useApp();

  const [pharmacies, setPharmacies] = useState<Pharmacy[]>([]);
  const [attribution, setAttribution] = useState("");
  const [dutyListUrl, setDutyListUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [coords, setCoords] = useState<Coordinates | null>(() => readLastLocation());
  const [hasSearched, setHasSearched] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoNote, setGeoNote] = useState<string | null>(null);
  const [openOnly, setOpenOnly] = useState(false);
  /** İlçe çiplerinin tümü mü gösteriliyor (ilk 12 + "Tüm ilçeler"). */
  const [showAllDistricts, setShowAllDistricts] = useState(false);
  /** Sunucunun eşleşen toplam kaydı (liste tamamsa satır sayısına eşittir). */
  const [total, setTotal] = useState(0);
  /** Son aramanın seçenekleri: "Daha fazla göster" aynı aramayı 50 kayıtla yineler. */
  const lastOptionsRef = useRef<{ lat?: number; lon?: number; query?: string } | undefined>(
    undefined,
  );

  /** Ardışık isteklerin sıra numarası: geç dönen eski yanıt yenisini ezmez. */
  const seqRef = useRef(0);

  const load = async (
    options?: { lat?: number; lon?: number; query?: string },
    limit?: number,
  ) => {
    if (serverStatus !== "online") {
      setError(
        serverStatus === "offline"
          ? "Veri sunucusu bağlı değil — eczane listesi alınamıyor. Sunucuyu açıp yeniden deneyin."
          : "Sunucu bağlantısı denetleniyor…",
      );
      return;
    }
    const seq = ++seqRef.current;
    // Yeni bir arama her zaman varsayılan (20) kayıtla başlar.
    if (!limit) lastOptionsRef.current = options;
    setLoading(true);
    setError(null);
    try {
      const response = await fetchNearbyPharmacies(limit ? { ...options, limit } : options);
      if (seqRef.current !== seq) return; // eski yanıt — yoksay
      setPharmacies(response.pharmacies);
      setTotal(response.total ?? response.pharmacies.length);
      setAttribution(response.attribution ?? "");
      setDutyListUrl(response.duty_list_url ?? "");
    } catch {
      if (seqRef.current !== seq) return;
      setError(
        "Eczane listesi alınamadı — veri sunucusuna ulaşılamıyor olabilir. Tekrar deneyin.",
      );
    } finally {
      if (seqRef.current === seq) setLoading(false);
    }
  };

  // Kayıtlı konum varsa açılışta sessizce listele (iznini önceden vermiş kullanıcı)
  useEffect(() => {
    const saved = readLastLocation();
    if (saved) {
      // oxlint-disable-next-line react/set-state-in-effect -- açılışta localStorage (readLastLocation) okunup ağ isteği (fetchNearbyPharmacies) başlar; "arama yapıldı" durumu bu dış okumanın sonucudur
      setHasSearched(true);
      void load(saved);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Konum alma -----------------------------------------------------------
  const handleUseLocation = () => {
    if (!navigator.geolocation) {
      setGeoNote(
        "Tarayıcınız konum almayı desteklemiyor — aşağıdaki semt seçimini kullanabilirsiniz.",
      );
      return;
    }
    setGeoBusy(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const next = { lat: position.coords.latitude, lon: position.coords.longitude };
        setCoords(next);
        setHasSearched(true);
        setGeoBusy(false);
        setGeoNote("Konum alındı; eczaneler mesafeye göre sıralandı.");
        try {
          localStorage.setItem(LAST_LOCATION_KEY, JSON.stringify(next));
        } catch {
          /* yoksay */
        }
        void load({ ...next, query: search.trim() || undefined });
      },
      () => {
        setGeoBusy(false);
        setGeoNote("Konum bulunamadı. Tarayıcı iznini açın ya da bir ilçe seçin.");
      },
      { timeout: 10000, maximumAge: 60000 },
    );
  };

  // --- Semt / ad araması ------------------------------------------------------
  const handleSearch = (event: FormEvent) => {
    event.preventDefault();
    const query = search.trim();
    if (!query && !coords) {
      setGeoNote("Listelemek için önce konumunuzu kullanın ya da bir ilçe seçin.");
      return;
    }
    setHasSearched(true);
    void load({ ...(coords ?? {}), query: query || undefined });
  };

  const handleDistrict = (district: string) => {
    setSearch(district);
    setHasSearched(true);
    void load({ ...(coords ?? {}), query: district });
  };

  const handleReset = () => {
    setSearch("");
    setHasSearched(false);
    setPharmacies([]);
    setTotal(0);
    setOpenOnly(false);
    setGeoNote(null);
    setError(null);
  };

  const retry = () => {
    if (!coords && !search.trim()) return;
    const options = coords ? { ...coords, query: search.trim() || undefined } : { query: search.trim() };
    setHasSearched(true);
    void load(options);
  };

  const listShown = hasSearched || pharmacies.length > 0;

  // "Şu anda açık": yalnız açılış saati bilinen ve açık olanlar; bilgi yoksa
  // eczane süzgeçte kaybolmaz (bilinmeyen, kapı zili gibi varsayılmaz).
  const visible = openOnly
    ? pharmacies.filter((p) => p.open_now === true || p.is_24h)
    : pharmacies;

  // Mesafe bantları yalnız konum biliniyorken ve tüm mesafeler geldiyse kurulur.
  const bands = buildBands(coords, visible);

  // Sağdaki ayrıntı paneli: hiçbiri seçili değilken ilk sonuç seçili gelir;
  // seçim render sırasında türetilir — listede kalmıyorsa (liste boşsa ya da
  // süzgece takıldıysa) yine ilk sonuca döner.
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const effectiveSelectedKey =
    selectedKey !== null && visible.some((p) => pharmacyKey(p) === selectedKey)
      ? selectedKey
      : visible.length > 0
        ? pharmacyKey(visible[0])
        : null;
  const selectedPharmacy =
    visible.find((p) => pharmacyKey(p) === effectiveSelectedKey) ?? null;

  return (
    <div className="space-y-5">
      {/* Seçim kartı: birincil konum eylemi + arama — üst çubukta sayfa başlığı var */}
      <div className={`${CARD} p-5`}>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <button
            type="button"
            onClick={handleUseLocation}
            disabled={geoBusy}
            className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-[10px] bg-[#0f6b4f]
              px-5 text-base font-semibold text-white transition-colors hover:bg-[#0b5540]
              disabled:cursor-not-allowed disabled:opacity-40"
          >
            <LocateFixed className="size-5" aria-hidden="true" />
            {geoBusy ? "Konum alınıyor…" : "Konumumu kullan"}
          </button>
          {speaking && (
            <button type="button" onClick={handleStopSpeaking} className={`${GHOST} h-12 shrink-0 px-4 text-base font-semibold`}>
              <X className="size-5" aria-hidden="true" />
              Durdur
            </button>
          )}
          <form onSubmit={handleSearch} className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row">
            <div className="relative min-w-0 flex-1">
              <label htmlFor="pharmacy-search" className="sr-only">
                Semt veya eczane adı ara
              </label>
              <input
                id="pharmacy-search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Eczane adı ara (ör. Örnek Eczanesi)"
                className="h-12 w-full rounded-[10px] border border-[#d8d4cb] bg-white pl-4 pr-10 text-base
                  text-[#15191c] placeholder:text-[#646b73] focus:outline-none focus:ring-2 focus:ring-[#0f6b4f]"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Yazdığını sil"
                  className="absolute inset-y-0 right-2 grid w-8 place-items-center rounded-[10px] text-[#646b73] transition-colors hover:bg-[#f1efea] hover:text-[#15191c]"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <button type="submit" className={`${BTN_SECONDARY} h-12 flex-1 px-5 text-base font-semibold sm:flex-none`}>
                <Search className="size-5 text-[#0f6b4f]" aria-hidden="true" />
                Ara
              </button>
              {listShown && (
                <button type="button" onClick={handleReset} className={`${BTN_SECONDARY} h-12 flex-1 px-4 text-base font-semibold sm:flex-none`}>
                  Temizle
                </button>
              )}
            </div>
          </form>
        </div>

        {/* İlçe seçimi: seçim yapılmadan liste çıkmaz. 39 ilçe tek blokta
            ezici olduğundan ilk 12 gösterilir; "Tüm ilçeler" ile açılır.
            Seçili ilçe ilk 12'de olmasa da görünür kalır. */}
        <div className="mt-4">
          <p className="mb-2 text-xs font-semibold text-[#646b73]">İlçe</p>
          <div className="flex flex-wrap gap-2">
            {ISTANBUL_DISTRICTS.filter(
              (district, index) =>
                showAllDistricts || index < DISTRICT_PREVIEW || search === district,
            ).map((district) => (
              <button
                key={district}
                type="button"
                onClick={() => handleDistrict(district)}
                aria-pressed={search === district}
                className={`min-h-11 rounded-[10px] px-3.5 py-1.5 text-sm font-semibold transition-colors ${
                  search === district
                    ? "bg-[#0f6b4f] text-white"
                    : "border border-[#d8d4cb] bg-white text-[#3b4148] hover:bg-[#e6f1ec] hover:text-[#0b5540]"
                }`}
              >
                {district}
              </button>
            ))}
            {!showAllDistricts && (
              <button
                type="button"
                onClick={() => setShowAllDistricts(true)}
                className="inline-flex min-h-11 items-center gap-1 rounded-[10px] px-3.5 py-1.5 text-sm font-semibold text-[#0b5540] transition-colors hover:bg-[#e6f1ec]"
              >
                <ChevronDown className="size-4" aria-hidden="true" />
                Tüm ilçeler ({ISTANBUL_DISTRICTS.length})
              </button>
            )}
          </div>
        </div>

        {/* "Şu anda açık" süzgeci */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOpenOnly((value) => !value)}
            aria-pressed={openOnly}
            className={`inline-flex min-h-11 items-center gap-2 rounded-[10px] px-3.5 py-2 text-sm font-semibold transition-colors ${
              openOnly
                ? "bg-[#0f6b4f] text-white"
                : "border border-[#d8d4cb] bg-white text-[#3b4148] hover:bg-[#e6f1ec] hover:text-[#0b5540]"
            }`}
          >
            <span
              aria-hidden="true"
              className={`size-2 rounded-full ${openOnly ? "bg-white" : "bg-[#0f6b4f]"}`}
            />
            Şu anda açık
          </button>
          {openOnly && (
            <p className="text-xs text-[#646b73]">
              Yalnız açılış saati bilinen ve şu an açık olan eczaneler gösteriliyor.
            </p>
          )}
        </div>

        {geoNote && (
          <p
            role="status"
            aria-live="polite"
            className="mt-3 flex items-start gap-2 rounded-[10px] bg-[#f1efea] p-3 text-sm font-semibold text-[#3b4148]"
          >
            <Info className="mt-0.5 size-4 shrink-0 text-[#0f6b4f]" aria-hidden="true" />
            {geoNote}
          </p>
        )}
      </div>

      {/* Yükleme: iskelet satırlar */}
      {loading && (
        <div className={`${CARD} divide-y divide-[#eeece7]`} aria-label="Eczaneler yükleniyor">
          {[0, 1, 2].map((i) => (
            <div key={i} className="animate-pulse p-4 sm:px-5">
              <div className="h-5 w-2/5 rounded bg-[#e4e1da]" />
              <div className="mt-2 h-4 w-3/5 rounded bg-[#f1efea]" />
              <div className="mt-2 h-4 w-1/4 rounded bg-[#f1efea]" />
            </div>
          ))}
        </div>
      )}

      {/* Hata: adı + çözümü olan bant */}
      {error && !loading && (
        <div className="rounded-xl border border-[#ebd5ac] bg-[#fbf0dc] p-4 text-[#6e4000]">
          <p className="flex items-start gap-2 text-sm font-semibold">
            <RotateCw className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {error}
          </p>
          <button
            type="button"
            onClick={retry}
            className={`${BTN_SECONDARY} mt-3 px-4 py-2 text-sm font-semibold`}
          >
            <RotateCw className="size-4 text-[#0f6b4f]" aria-hidden="true" />
            Tekrar dene
          </button>
        </div>
      )}

      {/* Seçim yapılmadı: tek cümle + tek eylem (konum düğmesi yukarıda) */}
      {!loading && !error && !listShown && (
        <div className={`${CARD} flex flex-col items-center gap-3 p-8 text-center`}>
          <span
            aria-hidden="true"
            className="grid size-10 place-items-center rounded-full bg-[#e6f1ec]"
          >
            <MapPin className="size-5 text-[#0b5540]" />
          </span>
          <p className="text-base text-[#3b4148]">
            Eczaneleri görmek için yukarıdaki "Konumumu kullan" düğmesini kullanın ya da bir
            ilçe seçin.
          </p>
        </div>
      )}

      {/* Boş sonuç */}
      {!loading && !error && listShown && pharmacies.length === 0 && (
        <div className={`${CARD} flex flex-col items-center gap-3 p-8 text-center`}>
          <span
            aria-hidden="true"
            className="grid size-10 place-items-center rounded-full bg-[#e6f1ec]"
          >
            <Search className="size-5 text-[#0b5540]" />
          </span>
          <p className="text-base text-[#3b4148]">
            "{search.trim()}" ile eşleşen eczane bulunamadı. Semt adını farklı yazmayı deneyin.
          </p>
        </div>
      )}

      {/* Süzgeç sonucu boş: açık eczane yok */}
      {!loading && !error && openOnly && pharmacies.length > 0 && visible.length === 0 && (
        <div className={`${CARD} flex flex-col items-center gap-3 p-8 text-center`}>
          <span
            aria-hidden="true"
            className="grid size-10 place-items-center rounded-full bg-[#edeeef]"
          >
            <Info className="size-5 text-[#3b4148]" />
          </span>
          <p className="text-base text-[#3b4148]">
            Şu anda açık olduğu bilinen eczane yok. Süzgeci kapatın; açılış saati bilinmeyen
            eczaneler listede kalır.
          </p>
        </div>
      )}

      {/* Sonuçlar: solda dürüst nöbetçi işareti + satır listesi, sağda seçili
          eczane ayrıntısı (masaüstünde iki bölme; mobilde satır içi eylemler) */}
      {!loading && visible.length > 0 && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,58fr)_minmax(0,42fr)] lg:items-start">
          <div className="space-y-3 lg:col-start-1 lg:row-start-1">
            {dutyListUrl && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#cfe2d9] bg-[#e6f1ec] px-4 py-2.5">
                <p className="text-sm text-[#0b5540]">
                  Hiçbir eczane burada "nöbetçi" olarak gösterilmez; güncel liste orada:
                </p>
                <a
                  href={dutyListUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0b5540] underline decoration-[#a9c9bc] underline-offset-2 transition-colors hover:text-[#0f6b4f]"
                >
                  Günlük nöbetçi liste — İstanbul Eczacı Odası
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
              </div>
            )}

            {bands ? (
              bands.map((band) =>
                band.items.length === 0 ? null : (
                  <section key={band.title} aria-label={band.title} className="space-y-2">
                    <h2 className="px-1 text-xs font-bold uppercase tracking-wide text-[#646b73]">
                      {band.title}
                    </h2>
                    <ul className={`${CARD} divide-y divide-[#eeece7]`}>
                      {band.items.map((p) => (
                        <PharmacyRow
                          key={pharmacyKey(p)}
                          p={p}
                          selected={pharmacyKey(p) === effectiveSelectedKey}
                          onSelect={() => setSelectedKey(pharmacyKey(p))}
                          onSpeak={handleSpeak}
                        />
                      ))}
                    </ul>
                  </section>
                ),
              )
            ) : (
              <ul className={`${CARD} divide-y divide-[#eeece7]`}>
                {visible.map((p) => (
                  <PharmacyRow
                    key={pharmacyKey(p)}
                    p={p}
                    selected={pharmacyKey(p) === effectiveSelectedKey}
                    onSelect={() => setSelectedKey(pharmacyKey(p))}
                    onSpeak={handleSpeak}
                  />
                ))}
              </ul>
            )}

            {/* Liste sessizce bitmez: kaç kayıt gösterildiği ve devamı olup
                olmadığı açıkça yazılır (en çok 50 kayıt; sonrası için arama
                daraltılmalı). */}
            {total > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-[#f1efea] px-4 py-2.5">
                <p className="pc-num text-sm font-semibold text-[#3b4148]">
                  {total > pharmacies.length
                    ? `İlk ${pharmacies.length} / ${total} eczane gösteriliyor`
                    : `${total} eczane`}
                </p>
                {total > pharmacies.length && pharmacies.length < PHARMACY_PAGE_MAX && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void load(lastOptionsRef.current, PHARMACY_PAGE_MAX)}
                    className={`${BTN_QUIET} min-h-11 disabled:cursor-not-allowed disabled:opacity-40`}
                  >
                    <ChevronDown className="size-4" aria-hidden="true" />
                    Daha fazla göster
                  </button>
                )}
                {total > pharmacies.length && pharmacies.length >= PHARMACY_PAGE_MAX && (
                  <p className="text-xs text-[#646b73]">
                    Aramayı daraltmak için ilçe ya da semt adı yazın.
                  </p>
                )}
              </div>
            )}

            {/* Zorunlu veri atfı + acil durum notu (OpenStreetMap ODbL) */}
            <div className="space-y-1 px-1 pt-1 text-xs text-[#646b73]">
              {attribution && (
                <p>
                  {attribution}{" "}
                  <a
                    href="https://www.openstreetmap.org/copyright"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-2 hover:text-[#0b5540]"
                  >
                    (telif ve lisans)
                  </a>
                </p>
              )}
              <p>Acil durumda 112'yi arayın; nöbetçi eczane için 182 hizmeti de kullanılabilir.</p>
            </div>
          </div>

          {/* Sağ kolon: seçili eczane ayrıntısı — mobilde satır içi eylemler var */}
          {selectedPharmacy && (
            <div className="hidden lg:col-start-2 lg:row-start-1 lg:sticky lg:top-24 lg:block">
              <PharmacyDetail p={selectedPharmacy} onSpeak={handleSpeak} />
            </div>
          )}
        </div>
      )}

      {/* Süzgeç her şeyi elediğinde de atıf görünür kalmalı (veri OSM'den geldi) */}
      {!loading && pharmacies.length > 0 && visible.length === 0 && attribution && (
        <p className="px-1 text-xs text-[#646b73]">{attribution}</p>
      )}

    </div>
  );
}

/**
 * Konum biliniyorsa ve tüm mesafeler geldiyse sonuçları mesafe bantlarına
 * böler; değilse null döner (düz liste).
 */
function buildBands(
  coords: Coordinates | null,
  items: Pharmacy[],
): { title: string; items: Pharmacy[] }[] | null {
  if (!coords || items.length === 0) return null;
  if (!items.every((p) => typeof p.distance_km === "number")) return null;
  return DISTANCE_BANDS.map((title, index) => ({
    title,
    items: items.filter((p) => distanceBand(p.distance_km as number) === index),
  }));
}
