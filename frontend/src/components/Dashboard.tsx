// Genel Bakış (Dashboard) — onaylı ana ekran çizimi + eski sürümün çalışan
// davranışları:
//   - Selamlama satırı (kart yok): "Merhaba, {ad}" (misafire saate göre),
//     tarih altında, üç kompakt istatistik kutusu (StatChip).
//   - Tek eylem satırı: "İlaç kutusu okut" (birincil, 48px) + "Sor" ve
//     "Eczane" (çerçeveli ikincil). Mobilde birincil tam genişlik, diğer
//     ikisi yan yana.
//   - Gövde masaüstünde 2/3 + 1/3: solda "Bugünün dozları" — koyu yeşil
//     dolgu "Sıradaki doz" panosu + dikey zaman çizgisi (ray 2px yeşil;
//     her doz çizgiye asılı 44px yuvarlak alındı düğmesi; geçen dilimin
//     alınmamış dozu kehribar). Sağda "Son okutulan", "Yakın eczaneler"
//     ve tek satırlık etkileşim özeti.
//   - Zaman çizgisinin altında "Katalogdan hızlı ekleme" ve "Son işlemler".
//   - Mobil onaylı sıra: selamlama → okut → Sor/Eczane → bugünün dozları →
//     son okutulan → yakın eczaneler → son işlemler → hızlı ekleme.

import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import {
  Check,
  ChevronRight,
  CircleCheck,
  Clock,
  History,
  ListChecks,
  MapPin,
  MessageCircleText,
  Plus,
  ScanLine,
  Search,
  Siren,
  TriangleAlert,
} from "lucide-react";
import { fetchDrugs, fetchNearbyPharmacies, makeManualScan } from "../api";
import { dateKey, firstName, formatDayLong, greetingTr, isSlotPast } from "../date";
import { useApp } from "../context/AppContext";
import {
  CARD,
  CARD_FILL,
  EmptyState,
  GhostButton,
  MethodBadge,
  SectionHeader,
  Skeleton,
  StatChip,
  StatusBadge,
  INPUT,
} from "./ui";
import { countWarnings, TIME_SLOT_META } from "./ui-meta";
import QuickAdd from "./QuickAdd";
import { resolveDrugRecordAsync } from "./drug-records";
import { LAST_LOCATION_KEY } from "./PharmacyFinder";
import { TIMES_OF_DAY } from "../types";
import type { Drug, Pharmacy, ScanResponse } from "../types";

/** Ana ekranda gösterilecek en fazla yakın eczane sayısı. */
const DASHBOARD_PHARMACY_COUNT = 2;
/** Slot içi hatırlatıcı eklerken gösterilecek en fazla arama sonucu. */
const SLOT_ADD_LIMIT = 5;
/** Arama gecikmesi (ms). */
const SEARCH_DEBOUNCE_MS = 300;

/** Bulunduğumuz saat diliminin indeksi (Gece gündüzü de kapsar). */
function currentSlotIndex(hour: number): number {
  if (hour >= 6 && hour < 12) return 0;
  if (hour >= 12 && hour < 17) return 1;
  if (hour >= 17 && hour < 22) return 2;
  return 3;
}

export default function Dashboard() {
  const {
    user,
    medications,
    lastScan,
    interactions,
    serverStatus,
    setView,
    setChatOpen,
    toggleTaken,
    changeTime,
    openDrugDetail,
    addMedication,
    activity,
    clearActivity,
  } = useApp();

  // Saat/tarih bileşen monte edilirken bir kez okunur: render sırasında
  // new Date() üretimi saf değil (react/purity); "bugün" ve saat bilgisi
  // bu örnekten türetilir, tüm satırlar aynı anda tutarlı kalır.
  const [now] = useState(() => new Date());
  const today = dateKey(now);
  const hour = now.getHours();
  const takenToday = medications.filter((m) => m.takenDates.includes(today)).length;
  const delayed = medications.some(
    (m) => !m.takenDates.includes(today) && isSlotPast(m.timeOfDay, hour),
  );
  // Uyarı sayısı TEK tanımdan gelir (summary.ts): yalnız "Ciddi" ve "Önemli"
  // düzeyindeki çiftler uyarıdır; "Bilgi" düzeyi (bilinen önemli etkileşim
  // yok) uyarı sayılmaz — ana ekran, kontrol ekranı ve özet aynı sonucu verir.
  const { major: dangerousCount, moderate: moderateCount } = countWarnings(
    interactions?.interactions ?? [],
  );
  const warningCount = dangerousCount + moderateCount;

  const interactionTone =
    dangerousCount > 0 ? "danger" : warningCount > 0 ? "warning" : "neutral";
  // Kontrol hiç yapılmadıysa "Yok" denmez: uyarı olup olmadığı bilinmiyor.
  const interactionValue = interactions
    ? String(warningCount)
    : "Henüz kontrol edilmedi";

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-6">
      {/* Tam genişlik: selamlama + istatistik kutuları */}
      <section aria-label="Karşılama" className="order-1 lg:col-span-2">
        <h1 className="text-[1.9rem] font-bold leading-tight tracking-tight text-ink">
          {user ? `Merhaba, ${firstName(user.name)}` : greetingTr()}
        </h1>
        <p className="pc-num mt-1 text-sm text-muted">{formatDayLong(now)}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <StatChip label="İlaçlarım" value={String(medications.length)} tone="accent" />
          <StatChip
            label="Bugün alındı"
            value={medications.length === 0 ? "—" : `${takenToday}/${medications.length}`}
            tone={delayed ? "warning" : "accent"}
          />
          <StatChip
            label="Etkileşim uyarısı"
            value={interactionValue}
            tone={interactionTone}
          />
        </div>
      </section>

      {/* Sol sütun (masaüstü) — mobilde onaylı sırayla dağılır.
          Eylem satırı sol sütunun içinde, doz panelinin üstünde:
          birincil düğme doğal genişliğinde (en çok ~300px), yanında Sor ve Eczane. */}
      <div className="contents lg:col-start-1 lg:row-start-2 lg:block lg:space-y-5">
        <div className="order-2 grid grid-cols-2 gap-3 lg:flex lg:flex-wrap lg:items-center">
          <button
            type="button"
            onClick={() => setView("scan")}
            className="col-span-2 flex min-h-12 items-center justify-center gap-2.5 self-start
              rounded-[10px] bg-accent px-6 text-[1.05rem] font-bold text-white transition-colors
              hover:bg-accent-strong lg:col-span-1 lg:max-w-[300px]"
          >
            <ScanLine className="size-5" aria-hidden="true" />
            İlaç kutusu okut
          </button>
          <button
            type="button"
            onClick={() => setChatOpen(true)}
            className="flex min-h-12 items-center justify-center gap-2 self-start rounded-[10px] border
              border-line-strong bg-card px-5 text-base font-bold text-ink transition-colors
              hover:bg-subtle"
          >
            <MessageCircleText className="size-5 text-accent-strong" aria-hidden="true" />
            Sor
          </button>
          <button
            type="button"
            onClick={() => setView("pharmacies")}
            className="flex min-h-12 items-center justify-center gap-2 self-start rounded-[10px] border
              border-line-strong bg-card px-5 text-base font-bold text-ink transition-colors
              hover:bg-subtle"
          >
            <MapPin className="size-5 text-accent-strong" aria-hidden="true" />
            Eczane
          </button>
        </div>

        <TodayDoses
          medications={medications}
          today={today}
          hour={hour}
          onToggleTaken={toggleTaken}
          onTimeChange={changeTime}
          onOpenDetail={openDrugDetail}
          className="order-3"
        />

        {/* Katalogdan hızlı ekleme: arama + en fazla 8 sonuç (masaüstünde
            çizgisinin altında; mobilde en sona düşer) */}
        <section
          aria-label="Katalogdan hızlı ekleme"
          className={`${CARD} order-7 p-5`}
        >
          <h2 className="text-base font-bold text-ink">Katalogdan hızlı ekleme</h2>
          <p className="mt-1 text-sm text-muted">
            Zengin katalog ve temel katalogda arar; sonuçlarla sınırlıdır, kalanı aramayla daraltın.
          </p>
          <QuickAdd medications={medications} onAdd={addMedication} listedStyle="badge" className="mt-3" />
        </section>

        <ActivitySection activity={activity} onClear={clearActivity} className="order-6" />
      </div>

      {/* Sağ sütun (masaüstü) — en üstten "Son okutulan" ile başlar;
          mobilde dozlardan sonra akar */}
      <div className="contents lg:col-start-2 lg:row-start-2 lg:block lg:space-y-5">
        <LastScannedCard
          lastScan={lastScan}
          onOpenDetail={openDrugDetail}
          className="order-4"
        />

        <NearbyPreview
          enabled={serverStatus === "online"}
          onOpen={() => setView("pharmacies")}
          className="order-5"
        />

        {/* Tek satırlık etkileşim özeti — masaüstünde sağ sütunda; mobilde
            karşılığı selamlama satırındaki istatistik kutusudur. Karar tek
            tanımdan gelir: yalnız Ciddi / Önemli uyarıdır. */}
        <section aria-label="Etkileşim özeti" className="hidden lg:block">
          <div className={`${CARD} flex items-center justify-between gap-3 p-4`}>
            <StatusBadge tone={interactionTone === "neutral" && interactions ? "success" : interactionTone}>
              {interactions
                ? warningCount > 0
                  ? `${dangerousCount > 0 ? `${dangerousCount} ciddi` : `${moderateCount} önemli`} etkileşim`
                  : "Etkileşim bulunamadı"
                : "Etkileşim kontrolü yapılmadı"}
            </StatusBadge>
            <button
              type="button"
              onClick={() => setView("interactions")}
              className="inline-flex items-center gap-1 text-sm font-semibold text-accent-strong hover:underline"
            >
              Detay
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

/** Kullanım talimatının ilk cümlesi — kart için kısa özet. */
function shortUsage(usage: string): string {
  const idx = usage.indexOf(". ");
  return idx > 0 ? usage.slice(0, idx + 1) : usage;
}


// ---------------------------------------------------------------------------
// Bugünün dozları: sıradaki doz panosu + dikey zaman çizgisi
// ---------------------------------------------------------------------------

function TodayDoses({
  medications,
  today,
  hour,
  onToggleTaken,
  onTimeChange,
  onOpenDetail,
  className,
}: {
  medications: ReturnType<typeof useApp>["medications"];
  today: string;
  hour: number;
  onToggleTaken: (name: string) => void;
  onTimeChange: (name: string, time: (typeof TIMES_OF_DAY)[number]) => void;
  /** İlaç adına basınca ayrıntı penceresi (Haftalık planla aynı yol). */
  onOpenDetail: (drug: Drug) => void;
  className?: string;
}) {
  const { knownDrugs } = useApp();
  // Sıradaki doz: bulunduğumuz dilimden başlayarak döngüsel sırada ilk
  // alınmamış doz (kaçan doz en sona düşer); hepsi alındıysa pano
  // "tüm dozlar alındı" durumuna geçer.
  const currentIndex = currentSlotIndex(hour);
  const cyclicSlots = [
    ...TIME_SLOT_META.slice(currentIndex),
    ...TIME_SLOT_META.slice(0, currentIndex),
  ];
  const nextEntry = cyclicSlots
    .map((slot) => ({
      slot,
      med: medications.find((m) => m.timeOfDay === slot.time && !m.takenDates.includes(today)),
    }))
    .find((entry) => entry.med);

  return (
    <section aria-label="Bugünün dozları" className={`${CARD} p-5 ${className ?? ""}`}>
      <SectionHeader title="Bugünün dozları" icon={ListChecks} />

      {medications.length === 0 ? (
        <div className="mt-3">
          <EmptyState icon={ListChecks}>
            Bugün için planlı ilaç yok. Bir ilaç aratıp bulunduğunuz saat dilimine ekleyin.
          </EmptyState>
        </div>
      ) : (
        <>
          {nextEntry?.med && (
            <div className={`${CARD_FILL} mb-5 mt-4 flex items-center gap-4 p-4`}>
              <div className="min-w-0 flex-1">
                <p className="pc-num text-xs font-semibold text-white/80">
                  Sıradaki · {nextEntry.slot.time} {nextEntry.slot.range}
                </p>
                <p className="mt-0.5 truncate text-[1.35rem] font-bold leading-tight text-white">
                  {nextEntry.med.name}
                </p>
              </div>
              <label
                className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-white
                  transition-colors hover:bg-accent-soft"
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={false}
                  onChange={() => onToggleTaken(nextEntry.med!.name)}
                  aria-label="Sıradaki dozu alındı olarak işaretle"
                />
                <Check className="size-5 text-accent" aria-hidden="true" />
              </label>
            </div>
          )}
          {medications.length > 0 && !nextEntry?.med && (
            <div className={`${CARD_FILL} mb-5 mt-4 flex items-center gap-3 p-4`}>
              <CircleCheck className="size-7 shrink-0 text-white" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-white/80">Bugün</p>
                <p className="text-[1.35rem] font-bold leading-tight text-white">
                  Bugünkü tüm dozlar alındı
                </p>
              </div>
            </div>
          )}

          {/* Zaman çizgisi: ray 2px yeşil; istasyonlar dilim başlıkları,
              dozlar çizgiye asılı 44px yuvarlak alındı düğmeleri. Çizgi ve
              daireler panel iç boşluğunun içinde, sol kenara bitişik değil. */}
          <div className="mt-2 pl-4">
            <div className="relative">
            <span
              aria-hidden="true"
              className="absolute bottom-3 left-[22px] top-3 w-0.5 -translate-x-1/2 bg-accent/60"
            />
            <ol className="space-y-1">
              {TIME_SLOT_META.map((slot, index) => {
                const slotMeds = medications.filter((m) => m.timeOfDay === slot.time);
                const isCurrent = currentSlotIndex(hour) === index;
                // Bugünün bu dilimdeki dozları artık geçti mi? (tek kaynak:
                // date.isSlotPast — Gece dozu hiçbir zaman gecikmiş sayılmaz)
                const past = isSlotPast(slot.time, hour);
                const Icon = slot.icon;
                return (
                  <li key={slot.time} className="relative">
                    {/* İstasyon: dilim başlığı çizgi üzerinde */}
                    <div className="relative flex items-center gap-3 py-2">
                      <span
                        aria-hidden="true"
                        className={`relative z-10 ml-2 grid size-7 shrink-0 place-items-center rounded-full ${
                          isCurrent
                            ? "bg-accent text-white"
                            : "border-2 border-line-strong bg-card text-muted"
                        }`}
                      >
                        <Icon className="size-3.5" />
                      </span>
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-ink">{slot.time}</span>
                        <span className="pc-num text-xs text-muted">{slot.range}</span>
                        {isCurrent && (
                          <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-bold text-white">
                            Şimdi
                          </span>
                        )}
                      </p>
                      {slotMeds.length === 0 && (
                        <div className="ml-auto">
                          <SlotAdd time={slot.time} />
                        </div>
                      )}
                    </div>

                    {slotMeds.length > 0 && (
                      <ul>
                        {slotMeds.map((med) => {
                          const taken = med.takenDates.includes(today);
                          const missed = !taken && past;
                          return (
                            <li
                              key={med.name}
                              className="relative flex items-center gap-3 py-1.5"
                            >
                              {/* 44px yuvarlak alındı düğmesi — çizgiye asılı */}
                              <label
                                className={`relative z-10 grid size-11 shrink-0 cursor-pointer
                                  place-items-center rounded-full transition-colors ${
                                    taken
                                      ? "bg-accent"
                                      : missed
                                        ? "border-2 border-warning bg-warning-soft"
                                        : "border-2 border-accent bg-card"
                                  }`}
                              >
                                <input
                                  type="checkbox"
                                  className="sr-only"
                                  checked={taken}
                                  onChange={() => onToggleTaken(med.name)}
                                  aria-label={`${med.name} — bugün alındı olarak işaretle`}
                                />
                                {taken && (
                                  <Check
                                    aria-hidden="true"
                                    className="pc-check-in size-5 text-white"
                                  />
                                )}
                                {missed && !taken && (
                                  <Clock aria-hidden="true" className="size-5 text-warning" />
                                )}
                              </label>

                              <div className="min-w-0 flex-1">
                                {/* İlaç adı: basılabilir — aynı ayrıntı penceresini açar */}
                                <button
                                  type="button"
                                  onClick={() =>
                                    void resolveDrugRecordAsync(med.name, knownDrugs).then(
                                      onOpenDetail,
                                    )
                                  }
                                  title={`${med.name} ilaç bilgisi`}
                                  className={`block max-w-full truncate rounded-[10px] text-left text-base font-bold transition-colors hover:text-accent-strong focus-visible:outline-offset-0 ${
                                    taken ? "text-muted" : "text-ink"
                                  }`}
                                >
                                  {med.name}
                                </button>
                                {missed && (
                                  <p className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-warning">
                                    <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                                    Bu dilim geçti, alınmadı
                                  </p>
                                )}
                              </div>

                              <label htmlFor={`today-time-${med.name.replace(/\s+/g, "-")}`} className="sr-only">
                                {med.name} kullanım zamanı
                              </label>
                              <select
                                id={`today-time-${med.name.replace(/\s+/g, "-")}`}
                                value={med.timeOfDay}
                                onChange={(event) =>
                                  onTimeChange(
                                    med.name,
                                    event.target.value as (typeof TIMES_OF_DAY)[number],
                                  )
                                }
                                className="min-h-11 shrink-0 rounded-[10px] border border-line bg-card
                                  px-2 py-1.5 text-sm font-semibold text-ink focus:outline-none
                                  focus:ring-2 focus:ring-accent"
                              >
                                {TIMES_OF_DAY.map((time) => (
                                  <option key={time} value={time}>
                                    {time}
                                  </option>
                                ))}
                              </select>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ol>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/** Boş saat diliminde aramayla hatırlatıcı ekleme (en fazla 5 sonuç). */
function SlotAdd({ time }: { time: (typeof TIMES_OF_DAY)[number] }) {
  const { addMedicationAt } = useApp();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<Drug[]>([]);
  const seqRef = useRef(0);

  useEffect(() => {
    const q = query.trim();
    const seq = ++seqRef.current;
    if (!open || q.length === 0) {
      // oxlint-disable-next-line react/set-state-in-effect -- debounce zamanlayıcısı + katalog ağ isteği (fetchDrugs) ile dış senkron; boş sorguda/kapalıyken arama sonuçları sıfırlanır
      setOptions([]);
      return;
    }
    const timer = window.setTimeout(() => {
      fetchDrugs(q, SLOT_ADD_LIMIT)
        .then((drugs) => {
          if (seqRef.current !== seq) return;
          setOptions(drugs.slice(0, SLOT_ADD_LIMIT));
        })
        .catch(() => {
          if (seqRef.current === seq) setOptions([]);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query, open]);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-accent-soft px-3
          py-1.5 text-xs font-bold text-accent-strong ring-1 ring-accent/25 transition-colors
          hover:ring-accent/60"
      >
        <Plus className="size-3.5" aria-hidden="true" />
        Hatırlatıcı ekle
      </button>
    );
  }

  return (
    <div className="w-full space-y-2 py-2">
      <label htmlFor={`slot-add-${time}`} className="sr-only">
        {time} dilimi için ilaç ara
      </label>
      <div className="flex items-center gap-2">
        <Search className="size-4 shrink-0 text-muted" aria-hidden="true" />
        <input
          id={`slot-add-${time}`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="İlaç adı ara ve seçin"
          className={`${INPUT} min-h-11 py-2`}
        />
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setQuery("");
          }}
          className="min-h-11 rounded-[10px] px-2 text-xs font-semibold text-muted hover:bg-subtle"
        >
          Kapat
        </button>
      </div>
      {options.length > 0 && (
        <ul className="space-y-1" aria-label={`${time} için arama sonuçları`}>
          {options.map((drug) => (
            <li key={`${drug.brand}-${drug.barcode ?? "x"}`}>
              <button
                type="button"
                onClick={() => {
                  addMedicationAt(drug.brand, time);
                  setOpen(false);
                  setQuery("");
                }}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-[10px]
                  bg-subtle px-3 py-2 text-left text-sm transition-colors hover:bg-accent-soft"
              >
                <span className="min-w-0 truncate font-bold text-ink">{drug.brand}</span>
                <span className="shrink-0 text-xs text-muted">Bu saate ekle</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Son okutulan kartı (sağ sütun): dolu / eşleşme yok / boş (+ örnek seçim)
// ---------------------------------------------------------------------------

function LastScannedCard({
  lastScan,
  onOpenDetail,
  className,
}: {
  lastScan: ScanResponse | null;
  onOpenDetail: (drug: Drug) => void;
  className?: string;
}) {
  const {
    addMedication,
    sendToInteractionCheck,
    medications,
    knownDrugs,
    handleScanResult,
    setView,
  } = useApp();
  const drug = lastScan?.drug ?? null;
  const inList = drug ? medications.some((m) => m.name === drug.brand) : false;

  // Tarama var ama eşleşme yok: yönlendirme (uydurma ilaç yok)
  if (lastScan && !drug) {
    return (
      <section aria-label="Son okutulan" className={`${CARD} p-5 ${className ?? ""}`}>
        <SectionHeader title="Son okutulan" icon={ScanLine} />
        <div className="mt-4">
          <MethodBadge method={lastScan.method} confidence={lastScan.confidence} />
          <p className="mt-3 text-sm font-semibold text-danger">{lastScan.note}</p>
          <p className="mt-1 text-sm text-body">
            İlaç okutma ekranındaki "Doğru ilacı seç" alanından katalogdan seçin.
          </p>
          <GhostButton className="mt-3" onClick={() => setView("scan")}>
            <ScanLine className="size-4 text-accent-strong" aria-hidden="true" />
            İlaç okutma ekranına git
          </GhostButton>
        </div>
      </section>
    );
  }

  // Tarama yok: boş durum (tek cümle + örnek seçim; ikinci birincil düğme yok)
  if (!drug) {
    const handleExample = (event: ChangeEvent<HTMLSelectElement>) => {
      const found = knownDrugs.find((d) => d.brand === event.target.value);
      if (found) handleScanResult(makeManualScan(found));
    };
    return (
      <section aria-label="Son okutulan" className={`${CARD} p-5 ${className ?? ""}`}>
        <SectionHeader title="Son okutulan" icon={ScanLine} />
        <div className="mt-4 space-y-3">
          <EmptyState icon={ScanLine}>Henüz ilaç okutulmadı.</EmptyState>
          {knownDrugs.length > 0 && (
            <div>
              <label htmlFor="dashboard-example" className="mb-1.5 block text-sm font-medium text-body">
                Katalogdan örnek ilaç seç
              </label>
              <select
                id="dashboard-example"
                value=""
                onChange={handleExample}
                className={`${INPUT} p-2.5`}
              >
                <option value="">Örnek ilaç seç…</option>
                {knownDrugs.map((d) => (
                  <option key={d.brand} value={d.brand}>
                    {d.brand} — {d.active_ingredient}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Son okutulan" className={`${CARD} p-5 ${className ?? ""}`}>
      <SectionHeader title="Son okutulan" icon={ScanLine} />
      <div className="mt-4 space-y-2">
        <MethodBadge method={lastScan?.method ?? "manual"} confidence={lastScan?.confidence ?? 0} />
        <button
          type="button"
          onClick={() => onOpenDetail(drug)}
          title="Detay penceresini aç"
          className="block max-w-full truncate rounded pt-1 text-left text-[1.15rem] font-bold
            text-accent-strong underline decoration-accent/40 decoration-2 underline-offset-4
            transition-colors hover:text-accent"
        >
          {drug.brand}
        </button>
        <p className="text-sm font-semibold text-body">
          Etken madde: {drug.active_ingredient}
          {drug.category ? ` · ${drug.category}` : ""}
        </p>
        {!drug.basic && drug.usage && <p className="text-sm text-body">{shortUsage(drug.usage)}</p>}
        {drug.basic && (
          <p className="text-sm font-semibold text-warning">
            Bu ilacın ayrıntılı bilgisi yok — detay penceresinden resmî prospektüs alın.
          </p>
        )}
      </div>
      <div className="mt-4 grid gap-2">
        <button
          type="button"
          onClick={() => addMedication(drug.brand)}
          disabled={inList}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[10px]
            bg-accent px-4 text-sm font-bold text-white transition-colors hover:bg-accent-strong
            disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Plus className="size-4" aria-hidden="true" />
          {inList ? "İlaçlarımda" : "İlaçlarıma ekle"}
        </button>
        <GhostButton onClick={() => sendToInteractionCheck(drug.brand)}>
          <Siren className="size-4 text-accent-strong" aria-hidden="true" />
          Etkileşim kontrolüne gönder
        </GhostButton>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Yakın eczaneler önizlemesi (sağ sütun) + Son işlemler
// ---------------------------------------------------------------------------

function NearbyPreview({
  enabled,
  onOpen,
  className,
}: {
  enabled: boolean;
  onOpen: () => void;
  className?: string;
}) {
  const [pharmacies, setPharmacies] = useState<Pharmacy[]>([]);
  const [failed, setFailed] = useState(false);
  // Konum, Eczane ekranında kullanıcı izniyle alınır ve buradan okunur;
  // izin istenmeden konum kullanılmaz.
  const [hasLocation] = useState(() => {
    try {
      return localStorage.getItem(LAST_LOCATION_KEY) !== null;
    } catch {
      return false;
    }
  });

  const loading = enabled && hasLocation && pharmacies.length === 0 && !failed;

  useEffect(() => {
    if (!enabled || !hasLocation) return;
    let cancelled = false;
    let coords: { lat: number; lon: number } | undefined;
    try {
      const parsed = JSON.parse(
        localStorage.getItem(LAST_LOCATION_KEY) ?? "",
      ) as Partial<{ lat: number; lon: number }>;
      if (typeof parsed.lat === "number" && typeof parsed.lon === "number") {
        coords = { lat: parsed.lat, lon: parsed.lon };
      }
    } catch {
      return;
    }
    if (!coords) return;
    fetchNearbyPharmacies({ ...coords, limit: DASHBOARD_PHARMACY_COUNT })
      .then((response) => {
        if (!cancelled) setPharmacies(response.pharmacies.slice(0, DASHBOARD_PHARMACY_COUNT));
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, hasLocation]);

  return (
    <section aria-label="Yakın eczaneler" className={`${CARD} p-5 ${className ?? ""}`}>
      <SectionHeader
        title="Yakın eczaneler"
        icon={MapPin}
        action={
          <button
            type="button"
            onClick={onOpen}
            className="inline-flex items-center gap-1 text-sm font-semibold text-accent-strong hover:underline"
          >
            Tümü
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        }
      />

      {pharmacies.length > 0 ? (
        <ul className="mt-2 divide-y divide-line">
          {pharmacies.map((p) => (
            <li key={`${p.name}-${p.lat}-${p.lon}`}>
              <button
                type="button"
                onClick={onOpen}
                className="flex min-h-11 w-full items-center justify-between gap-2 py-2 text-left"
              >
                <span className="min-w-0 truncate text-sm font-bold text-ink">{p.name}</span>
                <span className="pc-num shrink-0 rounded-full bg-subtle px-2 py-0.5 text-xs font-bold text-body">
                  {p.distance_km != null
                    ? `${p.distance_km.toFixed(1).replace(".", ",")} km`
                    : p.district}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : loading ? (
        <div className="mt-3 space-y-2" role="status" aria-label="Yakın eczaneler yükleniyor">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <EmptyState icon={MapPin}>
            {failed || !enabled
              ? "Eczane listesi şu anda alınamıyor — veri sunucusu bağlantısı gereklidir."
              : "Eczaneleri görmek için Eczane ekranında konumunuzu kullanın ya da bir ilçe seçin."}
          </EmptyState>
          {enabled && !failed && (
            <GhostButton onClick={onOpen}>
              <MapPin className="size-4 text-accent-strong" aria-hidden="true" />
              Eczane ekranını aç
            </GhostButton>
          )}
        </div>
      )}
    </section>
  );
}

function ActivitySection({
  activity,
  onClear,
  className,
}: {
  activity: ReturnType<typeof useApp>["activity"];
  onClear: () => void;
  className?: string;
}) {
  return (
    <section aria-label="Son işlemler" className={`${CARD} p-5 ${className ?? ""}`}>
      <SectionHeader
        title="Son işlemler"
        icon={History}
        action={
          <button
            type="button"
            onClick={onClear}
            disabled={activity.length === 0}
            className="text-sm font-semibold text-muted transition-colors hover:text-body
              disabled:cursor-not-allowed disabled:opacity-45"
          >
            Temizle
          </button>
        }
      />

      {activity.length === 0 ? (
        <div className="mt-3">
          <EmptyState icon={History}>
            Henüz işlem yok. Tarama, ekleme ve etkileşim kontrolleri saat damgasıyla burada listelenir.
          </EmptyState>
        </div>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {activity.map((entry) => (
            <li key={entry.id} className="flex min-w-0 items-start gap-2.5 py-2">
              <span className="pc-num mt-0.5 shrink-0 rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-bold text-accent-strong">
                {entry.time}
              </span>
              <span className="min-w-0 break-words text-sm text-body">{entry.text}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

