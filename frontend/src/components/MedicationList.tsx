// Hatırlatmalar / etkileşim kontrolü görünümü ("İlaçlarım") — masaüstünde iki
// bölme: solda ilaç listesi + hızlı ekleme (≈ 2/3), sağda "Bugün" ilerleme
// özeti ve etkileşim kontrolü paneli (≈ 1/3); mobilde alt alta (özet, liste,
// kontrol).
//   - Üstte/özet panelinde kompakt ilerleme: "Bugün 1/3 doz alındı" + ince
//     yeşil dolgu çubuğu (gradyansız); tamamlandığında tek satırlık onay.
//   - Doz satırları SABİT kalıpta: solda saat dilimi etiketi (çerçevesiz
//     seçim kutusu + tablo rakamlı aralık), ortada ilaç adı, sağda 44 px
//     yuvarlak "alındı" düğmesi. Alınan satır listede KALIR: hafif yeşil
//     ton, dolu yeşil daire + beyaz onay, okunur soluk ad. Bugünün geçmiş
//     diliminden alınmamış doz kehribar daire + "Gecikti" etiketi (kırmızı
//     değil — gecikme dikkat işidir).
//   - Etkileşim sonuçları AŞAMALI uyarıdır: Ciddi (kırmızı ton) / Önemli
//     (kehribar ton) / Bilgi (nötr); her kartta ikon + metin etiketi birlikte.
//     "Uyarı" sayımı tek tanımdır (ui-meta.countWarnings): yalnız Ciddi ve
//     Önemli uyarıdır; Bilgi düzeyi (bilinen önemli etkileşim yok) uyarı
//     sayılmaz. uncovered doluysa BİLİNÇLİ nötr "Verisi yok" kartı çıkar;
//     asla "etkileşim yok" denmez (temel katalog ilaçları kontrol edilemez).
//   - "Hızlı ekle" kataloğu düğme olarak basmaz: arama alanı + en fazla
//     8 sonuç (fetchDrugs(q, limit) sunucu araması).
//   - İlaç adına tıklanınca İlaç Detay Modalı açılır; "Özeti kopyala",
//     "Yazdır / Kaydet" ve ".txt indir" düğmeleri paylaşılabilir metin / HTML
//     / .txt üretir; kontrol sonucu sesli okunur.

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  CalendarCheck,
  CircleCheck,
  Copy,
  Download,
  Info,
  LoaderCircle,
  Pill,
  Printer,
  Plus,
  Siren,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { checkInteractions } from "../api";
import QuickAdd from "./QuickAdd";
import { dateKey, isSlotPast, todayKey } from "../date";
import {
  buildShareableSummary,
  buildSummaryHtml,
  copyTextToClipboard,
  downloadTextFile,
  printSummary,
} from "../summary";
import { useApp } from "../context/AppContext";
import { BigButton, CARD } from "./ui";
import { countWarnings, sortBySeverity, TIME_SLOT_META, severityMeta } from "./ui-meta";
import { resolveDrugRecordAsync } from "./drug-records";
import { TIMES_OF_DAY } from "../types";
import type { ExpiryInfo, InteractionsResponse } from "../types";

/**
 * Sık kullanılan çipler: yalnız zengin katalogda gerçekten bulunanlar
 * gösterilir (kayıt yoksa çip de yok — uydurma ad basılmaz). Kalanı
 * aramayla ekleyin.
 */
const FREQUENT_CANDIDATES = [
  "Parol", "Coraspin", "Nurofen", "Tetradox", "Ventolin", "Augmentin",
  "Nexium", "Glucophage", "Plavix", "Losar", "Zoloft", "Lipitor",
  "Augmentan", "Klacid", "Majezik", "Naprosyn", "Cerazette", "Yasmin",
];

// Bu dosyaya özgü yerel ilkeller (ui.tsx'te karşılığı yok):
/** Bölüm paneli: beyaz kart + 18 px kalın başlık (süs ikon kutusu yok). */
function Panel({
  title,
  action,
  children,
  className = "",
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section aria-label={title} className={`${CARD} p-5 ${className}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-[#15191c]">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
/** İkincil çerçeveli eylem: beyaz zemin + ince çerçeve + mürekkep metin + yeşil ikon. */
const BTN_SECONDARY =
  "inline-flex items-center justify-center gap-2 rounded-[10px] border border-[#d8d4cb] " +
  "bg-white text-[#15191c] transition-colors hover:bg-[#f1efea]";
/** Sessiz eylem: çerçevesiz yeşil metin + yeşil ikon. */
const BTN_QUIET =
  "inline-flex items-center gap-1.5 rounded-[10px] px-2 py-1.5 text-sm font-semibold " +
  "text-[#0b5540] transition-colors hover:bg-[#e6f1ec]";

/** Dilimin tablo rakamlı saat aralığı (ui.tsx TIME_SLOT_META). */
function slotRange(timeOfDay: string): string {
  return TIME_SLOT_META.find((slot) => slot.time === timeOfDay)?.range ?? "";
}

export default function MedicationList() {
  const {
    medications,
    knownDrugs,
    addMedication,
    removeMedication,
    toggleTaken,
    changeTime,
    handleInteractionsResult,
    checkTrigger,
    handleSpeak,
    openDrugDetail,
    lastScan,
  } = useApp();

  const [newName, setNewName] = useState("");
  const [result, setResult] = useState<InteractionsResponse | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);

  // Bugünün doz durumu. Saat/tarih monte edilirken bir kez okunur: tüm satırlar
  // aynı anda tutarlı kalır (gün değişince sayaç doğal olarak sıfırlanır).
  const [now] = useState(() => new Date());
  const today = dateKey(now);
  const totalCount = medications.length;
  const takenCount = medications.filter((m) => m.takenDates.includes(today)).length;
  const progressPct = totalCount === 0 ? 0 : Math.round((takenCount / totalCount) * 100);

  // Son taranan ilacın SKT bilgisi (özet raporuna eklenir); yalnızca hem ilaç
  // hem de SKT durumu biliniyorsa üretilir ("unknown" dahil edilmez).
  const expiry: ExpiryInfo | null =
    lastScan?.drug && lastScan.expiry_date && lastScan.expiry_status &&
    (lastScan.expiry_status === "expired" || lastScan.expiry_status === "soon" ||
      lastScan.expiry_status === "ok")
      ? {
          drugName: lastScan.drug.brand,
          date: lastScan.expiry_date,
          status: lastScan.expiry_status,
        }
      : null;

  const runCheck = useCallback(async () => {
    if (medications.length === 0) {
      setError("Liste boş — önce ilaç ekleyin.");
      return;
    }
    setChecking(true);
    setError(null);
    try {
      const response = await checkInteractions(medications.map((m) => m.name));
      setResult(response);
      handleInteractionsResult(response);
      handleSpeak(response.tts_warning); // uyarıyı sesli oku (App konuşma durumuyla senkron)
    } catch (err) {
      void err;
      setResult(null);
      handleInteractionsResult(null);
      setError(
        "Etkileşim kontrolü yapılamadı — veri sunucusuna ulaşılamıyor olabilir. Tekrar deneyin.",
      );
    } finally {
      setChecking(false);
    }
  }, [medications, handleInteractionsResult, handleSpeak]);

  // Sesli komut veya demo senaryosu context üzerinden kontrolü tetikler.
  // Kapatılmış bağımlılık düzeltmesi: güncel runCheck bir ref'te tutulur; effect
  // yalnız checkTrigger değişince çalışır (ilaç ekleme/kaldırma kontrolü
  // yeniden başlatmaz) ama closure güncel listeyle çalışır.
  const runCheckRef = useRef(runCheck);
  useEffect(() => {
    runCheckRef.current = runCheck;
  }, [runCheck]);
  useEffect(() => {
    if (checkTrigger > 0) void runCheckRef.current();
  }, [checkTrigger]);

  // Kontrol sonucu: kartlar uyarı düzeyine göre sıralı; uyarı sayımı tek
  // tanımdan (ui-meta.countWarnings) — ana ekranla aynı sonuç.
  const sortedInteractions = result ? sortBySeverity(result.interactions) : [];
  const warnings = countWarnings(result?.interactions ?? []);
  const warningParts = [
    warnings.major > 0 ? `${warnings.major} ciddi` : "",
    warnings.moderate > 0 ? `${warnings.moderate} önemli` : "",
  ].filter(Boolean);

  const handleAdd = (event: FormEvent) => {
    event.preventDefault();
    const name = newName.trim();
    if (name) {
      addMedication(name);
      setNewName("");
    }
  };

  // ------------------------------------------------------------------
  // Paylaşılabilir özet: ilaç listesi + etkileşim uyarıları (Ciddi / Önemli;
  // Bilgi kayıtları ayrı etiketle) + SKT uyarıları + gün içi plan.
  // Kopyala / Yazdır / .txt İndir.
  // ------------------------------------------------------------------
  const handleCopySummary = async () => {
    if (medications.length === 0) {
      setShareNote("Özet için önce listeye en az bir ilaç ekleyin.");
      return;
    }
    const ok = await copyTextToClipboard(buildShareableSummary(medications, result, expiry));
    setShareNote(
      ok
        ? "Özet panoya kopyalandı — istediğiniz yere yapıştırabilirsiniz."
        : "Kopyalama başarısız oldu; tarayıcı izinlerini kontrol edin.",
    );
  };

  const handlePrintSummary = () => {
    if (medications.length === 0) {
      setShareNote("Özet için önce listeye en az bir ilaç ekleyin.");
      return;
    }
    const ok = printSummary(buildSummaryHtml(medications, result, expiry));
    if (!ok) {
      setShareNote("Yazdırma penceresi açılamadı; tarayıcı pop-up engellemesini kapatın.");
    }
  };

  const handleDownloadSummary = () => {
    if (medications.length === 0) {
      setShareNote("Özet için önce listeye en az bir ilaç ekleyin.");
      return;
    }
    downloadTextFile(
      `pharmacare-ozet-${todayKey()}.txt`,
      buildShareableSummary(medications, result, expiry),
    );
    setShareNote("Özet .txt dosyası olarak indirildi.");
  };

  return (
    // Masaüstünde iki bölme: liste solda (2/3), özet + kontrol sağda (1/3).
    // Mobilde sıra: özet -> liste -> kontrol. Tek sütun minmax(0,1fr)'dir:
    // yoksa sütun içeriğin en küçük genişliğine büyür ve sayfa yana taşar.
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start">
      {/* Sağ üst: Bugün ilerleme özeti (mobilde en üstte) */}
      <div className="space-y-5 lg:col-start-2 lg:row-start-1">
        <Panel title="Bugün">
          <p
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 text-sm font-bold text-[#3b4148]"
          >
            <CalendarCheck className="size-4 text-[#0f6b4f]" aria-hidden="true" />
            <span className="whitespace-nowrap">
              Bugün{" "}
              <span className="pc-num text-[#15191c]">
                {totalCount === 0 ? "0/0" : `${takenCount}/${totalCount}`}
              </span>{" "}
              doz alındı
            </span>
          </p>
          <div
            className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#e4e1da]"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={totalCount}
            aria-valuenow={takenCount}
            aria-label="Bugün alınan doz sayısı"
          >
            <div
              className="h-full rounded-full bg-[#0f6b4f] transition-all"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            {totalCount > 0 && takenCount === totalCount ? (
              <p className="flex items-center gap-1.5 text-sm font-semibold text-[#0b5540]">
                <CircleCheck className="size-4" aria-hidden="true" />
                Bugünkü tüm dozlar alındı.
              </p>
            ) : (
              <span />
            )}
            {totalCount > 0 && (
              <span
                className={`pc-num rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ${
                  progressPct === 100
                    ? "bg-[#e6f1ec] text-[#0b5540] ring-[#c4dfd3]"
                    : "bg-[#edeeef] text-[#3b4148] ring-[#d9dee3]"
                }`}
              >
                %{progressPct}
              </span>
            )}
          </div>
        </Panel>
      </div>

      {/* Sol: ilaç listesi + hızlı ekleme (masaüstünde 2 satır boyunca uzanır) */}
      <div className="space-y-5 lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <Panel title="İlaçlarım">
          {/* Yeni ilaç ekleme */}
          <form onSubmit={handleAdd} className="flex flex-col gap-3 sm:flex-row">
            <label htmlFor="new-drug" className="sr-only">
              Yeni ilaç adı
            </label>
            <input
              id="new-drug"
              list="known-drugs"
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              placeholder="İlaç adı yazın (örn. Parol)"
              className="h-12 min-w-0 flex-1 rounded-[10px] border border-[#d8d4cb] bg-white px-4 text-base
                text-[#15191c] placeholder:text-[#646b73] focus:outline-none focus:ring-2 focus:ring-[#0f6b4f]"
            />
            <datalist id="known-drugs">
              {knownDrugs.map((drug) => (
                <option key={drug.brand} value={drug.brand} />
              ))}
            </datalist>
            <BigButton type="submit" aria-label="Listeye yeni ilaç ekle" className="h-12 px-5">
              <Plus className="size-5" aria-hidden="true" />
              Ekle
            </BigButton>
          </form>

          {/* Sık kullanılan çipler: yalnız katalogda bulunan adlar; kalanı aramayla */}
          {knownDrugs.length > 0 && (
            <div className="mt-4">
              <p className="mb-2 text-xs font-semibold text-[#646b73]">Sık kullanılanlar</p>
              <div className="flex flex-wrap gap-2">
                {FREQUENT_CANDIDATES.filter((name) =>
                  knownDrugs.some((d) => d.brand.toLocaleLowerCase("tr-TR") === name.toLocaleLowerCase("tr-TR")),
                ).map((name) => {
                  const inList = medications.some((m) => m.name === name);
                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => addMedication(name)}
                      disabled={inList}
                      aria-label={`${name} ilacını listeye ekle`}
                      className={`inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                        inList
                          ? "bg-[#e6f1ec] text-[#0b5540] ring-1 ring-[#c4dfd3]"
                          : "border border-[#d8d4cb] bg-white text-[#3b4148] hover:bg-[#e6f1ec] hover:text-[#0b5540]"
                      }`}
                    >
                      {inList ? (
                        <CircleCheck className="size-4" aria-hidden="true" />
                      ) : (
                        <Plus className="size-4 text-[#0f6b4f]" aria-hidden="true" />
                      )}
                      {name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Hızlı ekleme: arama alanı + en fazla 8 sonuç (tüm katalog basılmaz) */}
          <QuickAdd medications={medications} onAdd={addMedication} listedStyle="button" />

          {/* Doz listesi: sabit satır kalıbı — dilim | ad | 44 px yuvarlak düğme */}
          <ul className="mt-4 space-y-2">
            {medications.length === 0 && (
              <li className="flex flex-col items-center gap-3 rounded-xl border border-[#e4e1da] bg-white p-8 text-center">
                <span
                  aria-hidden="true"
                  className="grid size-10 place-items-center rounded-full bg-[#e6f1ec]"
                >
                  <Pill className="size-5 text-[#0b5540]" />
                </span>
                <p className="text-base text-[#3b4148]">
                  Henüz ilaç eklenmedi. Yukarıdaki alandan yazın ya da aramayla hızlı ekleyin.
                </p>
              </li>
            )}
            {medications.map((med, index) => {
              const taken = med.takenDates.includes(today);
              // "Gecikti" kararı tek kaynaktan (date.isSlotPast): bugünün Gece
              // dozu 22:00'de başladığı için hiçbir zaman gecikmiş sayılmaz.
              const overdue = !taken && isSlotPast(med.timeOfDay, now.getHours());
              return (
                <li
                  key={med.name}
                  className={`rounded-[10px] px-3.5 py-3 transition-colors sm:px-4 ${
                    taken
                      ? "bg-[#eef6f2] ring-1 ring-[#d7e5df]"
                      : "bg-white ring-1 ring-[#e4e1da]"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    {/* Sol: saat dilimi etiketi — çalışan seçim kutusu, çerçevesiz */}
                    <div className="w-24 shrink-0">
                      <label htmlFor={`time-${index}`} className="sr-only">
                        {med.name} kullanım zamanı
                      </label>
                      <select
                        id={`time-${index}`}
                        value={med.timeOfDay}
                        onChange={(event) =>
                          changeTime(med.name, event.target.value as typeof TIMES_OF_DAY[number])
                        }
                        className="w-full cursor-pointer rounded-[10px] border-0 bg-transparent p-1 text-sm font-bold text-[#15191c] transition-colors hover:bg-[#f1efea] focus:outline-none focus:ring-2 focus:ring-[#0f6b4f]"
                      >
                        {TIMES_OF_DAY.map((time) => (
                          <option key={time} value={time}>
                            {time}
                          </option>
                        ))}
                      </select>
                      <span className="pc-num block px-1 text-xs text-[#646b73]">
                        {slotRange(med.timeOfDay)}
                      </span>
                    </div>

                    {/* Orta: ilaç adı (detay penceresini açar) + durum etiketi */}
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                      <button
                        type="button"
                        onClick={() => void resolveDrugRecordAsync(med.name, knownDrugs).then(openDrugDetail)}
                        title="Detay penceresini aç"
                        className={`min-w-0 max-w-full truncate rounded text-left text-base font-semibold underline decoration-[#d9d5cc] decoration-1 underline-offset-2 transition-colors hover:text-[#0b5540] hover:decoration-[#0f6b4f] ${
                          taken ? "text-[#3b4148]" : "text-[#15191c]"
                        }`}
                      >
                        {med.name}
                      </button>
                      {taken && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#e6f1ec] px-2 py-0.5 text-xs font-bold text-[#0b5540] ring-1 ring-[#c4dfd3]">
                          <CircleCheck className="size-3.5" aria-hidden="true" />
                          Alındı
                        </span>
                      )}
                      {overdue && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#fbf0dc] px-2 py-0.5 text-xs font-bold text-[#8a5200] ring-1 ring-[#ebd5ac]">
                          <TriangleAlert className="size-3.5" aria-hidden="true" />
                          Gecikti
                        </span>
                      )}
                    </div>

                    {/* Sağ: sessiz çıkar + 44 px yuvarlak alındı düğmesi */}
                    <button
                      type="button"
                      onClick={() => removeMedication(med.name)}
                      aria-label={`${med.name} ilacını listeden çıkar`}
                      className="grid size-11 shrink-0 place-items-center rounded-full text-[#646b73] transition-colors hover:bg-[#fbeae8] hover:text-[#b3261e]"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleTaken(med.name)}
                      aria-pressed={taken}
                      aria-label={`${med.name} ilacını bugün alındı olarak işaretle`}
                      className={`grid size-11 shrink-0 place-items-center rounded-full border-2 transition-colors ${
                        taken
                          ? "border-[#0f6b4f] bg-[#0f6b4f] text-white hover:bg-[#0b5540]"
                          : overdue
                            ? "border-[#8a5200] bg-white text-transparent hover:bg-[#fbf0dc]"
                            : "border-[#0f6b4f] bg-white text-transparent hover:bg-[#eef6f2]"
                      }`}
                    >
                      <CircleCheck className="size-5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>

      {/* Sağ alt: etkileşim kontrolü paneli (tek birincil eylem + paylaşım) */}
      <div className="space-y-3 lg:col-start-2 lg:row-start-2">
        <Panel title="Etkileşim kontrolü">
          <BigButton onClick={() => void runCheck()} disabled={checking} className="h-12 w-full">
            {checking ? (
              <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />
            ) : (
              <Siren className="size-5" aria-hidden="true" />
            )}
            {checking ? "Kontrol ediliyor…" : "Etkileşim kontrolü yap"}
          </BigButton>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopySummary()}
              disabled={checking}
              className={`${BTN_SECONDARY} px-3.5 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40`}
            >
              <Copy className="size-4 text-[#0f6b4f]" aria-hidden="true" />
              Özeti kopyala
            </button>
            <button
              type="button"
              onClick={handlePrintSummary}
              disabled={checking}
              className={`${BTN_QUIET} disabled:cursor-not-allowed disabled:opacity-40`}
            >
              <Printer className="size-4" aria-hidden="true" />
              Yazdır / Kaydet
            </button>
            <button
              type="button"
              onClick={handleDownloadSummary}
              disabled={checking}
              className={`${BTN_QUIET} disabled:cursor-not-allowed disabled:opacity-40`}
            >
              <Download className="size-4" aria-hidden="true" />
              .txt indir
            </button>
          </div>
          {shareNote && (
            <p role="status" aria-live="polite" className="mt-2 text-sm font-semibold text-[#3b4148]">
              {shareNote}
            </p>
          )}

          {error && (
            <p
              role="alert"
              className="mt-3 rounded-[10px] border border-[#ebd5ac] bg-[#fbf0dc] p-3.5 text-sm font-semibold text-[#6e4000]"
            >
              {error}
            </p>
          )}
        </Panel>

        {/* Sonuç: aşamalı uyarı — Ciddi (kırmızı) / Önemli (kehribar) / Bilgi (nötr).
            Uyarı sayımı tek tanımdan gelir: yalnız Ciddi ve Önemli uyarıdır;
            "bilinen önemli etkileşim yok" kayıtları uyarı gibi sunulmaz. */}
        {result && (
          <div className="space-y-3" role={result.has_warning ? "alert" : "status"} aria-live="assertive">
            {/* uncovered doluysa asla "etkileşim yok" denmez: bilinçli nötr kart */}
            {result.uncovered && result.uncovered.length > 0 && (
              <article className="flex items-start gap-2.5 rounded-xl border border-[#d9dee3] bg-[#edeeef] p-4 text-base text-[#3b4148]">
                <Info className="mt-0.5 size-5 shrink-0 text-[#3b4148]" aria-hidden="true" />
                <span>
                  <strong className="font-bold">Etkileşim verisi yok</strong> — bu ilaçlar için
                  kayıt bulunamadı: {result.uncovered.join(", ")}. Emin olmak için eczacınıza
                  danışın.
                  {typeof result.rich_checked === "number" &&
                    ` (${result.rich_checked} ilaç zengin katalogla kontrol edildi.)`}
                </span>
              </article>
            )}

            {result.interactions.length === 0 && (result.uncovered?.length ?? 0) > 0 ? (
              /* uncovered dolu: hiçbir "etkileşim yok / bulunamadı" beyanı verilmez;
                 sonuç eksik veriyle sınırlı olduğu açıkça söylenir. */
              <article className="rounded-xl border border-[#d9dee3] bg-[#edeeef] p-4 text-base font-semibold text-[#3b4148]">
                {result.checked_count} ilaç kontrol edilebildi; ancak yukarıdaki ilaçların
                etkileşim verisi olmadığı için sonuç eksiktir. Bu ilaçlar için eczacınıza
                danışın.
              </article>
            ) : result.interactions.length === 0 ? (
              <article className="flex items-start gap-2.5 rounded-xl border border-[#c4dfd3] bg-[#e6f1ec] p-4 text-base font-semibold text-[#0b5540]">
                <CircleCheck className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                İlaçlarınız arasında bilinen bir etkileşim bulunamadı ({result.checked_count}{" "}
                ilaç kontrol edildi). Yine de doktorunuza danışmanız önerilir.
              </article>
            ) : (
              <>
                {warnings.total > 0 ? (
                  <p className="flex items-center gap-2 text-sm font-bold text-[#15191c]">
                    <Siren className="size-4 shrink-0 text-[#b3261e]" aria-hidden="true" />
                    <span>
                      {warnings.total} uyarı düzeyinde etkileşim bulundu — {warningParts.join(", ")}
                      {warnings.minor > 0 && `; ayrıca ${warnings.minor} bilgi kaydı`}
                    </span>
                  </p>
                ) : (
                  <p className="flex items-start gap-2 text-sm font-semibold text-[#3b4148]">
                    <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <span>
                      Uyarı düzeyinde etkileşim bulunamadı ({result.checked_count} ilaç kontrol
                      edildi). Aşağıdaki kayıtlar yalnızca bilgilendirme amaçlıdır.
                    </span>
                  </p>
                )}
                {sortedInteractions.map((interaction, index) => {
                  const meta = severityMeta(interaction.severity);
                  const Icon = meta.icon;
                  return (
                    <article
                      key={`${interaction.drug_a}-${interaction.drug_b}-${index}`}
                      className={`rounded-xl p-4 ${meta.card}`}
                    >
                      {/* Etkilenen çift: iki ilaç çipi + düzey rozeti */}
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={`inline-flex items-center rounded-lg px-2 py-1 text-sm font-extrabold ${meta.badge}`}
                        >
                          <Icon className="size-4" aria-hidden="true" />
                        </span>
                        <span
                          className={`rounded-full px-3 py-1 text-sm font-extrabold ring-1 ${meta.chip}`}
                        >
                          {interaction.drug_a}
                        </span>
                        <span className="text-sm font-extrabold">+</span>
                        <span
                          className={`rounded-full px-3 py-1 text-sm font-extrabold ring-1 ${meta.chip}`}
                        >
                          {interaction.drug_b}
                        </span>
                        <span
                          className={`ml-auto rounded-full px-2.5 py-0.5 text-xs font-bold tracking-wide ${meta.badge}`}
                        >
                          {meta.label}
                        </span>
                      </div>
                      <p className="mt-2 text-base leading-relaxed">{interaction.message}</p>
                      <p className="mt-1.5 text-xs">
                        Etken maddeler: {interaction.ingredient_a} / {interaction.ingredient_b}
                      </p>
                    </article>
                  );
                })}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
