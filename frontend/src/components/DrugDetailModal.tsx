// İlaç Detay Modalı — katalog, ilaç listesi ve "Son okutulan" kartlarından
// açılan detay penceresi. Bölümler SABİT sıradadır (araştırmadan gelen kalıp):
//   Ne için kullanılır -> Nasıl kullanılır -> Yan etkiler -> Etkileşimler ->
//   Kaynak; en altta kapanış cümlesi: "Her zaman kutudaki prospektüsü kontrol
//   edin."
//   - Temel katalog ilaçları (basic: true) için kullanım/yan etki verisi yok
//     denir ve Resmî prospektüs paneli (LiveDrugPanel: TİTCK KÜB/KT) sunulur.
//   - Mevcut ilaç listesiyle olası etkileşim durumu /check-interactions ile
//     kontrol edilir; uncovered ilaçlar "verisi yok" olarak açıkça belirtilir,
//     asla "etkileşim yok" denmez. Backend'e ulaşılamazsa katalogdaki
//     interacts_with kayıtlarına göre yerel yedek kontrol yapılır (not ile).
//   - Erişilebilirlik: useModalA11y ile odak tuzağı, kapanınca odağı geri
//     getirme, arka plan kaydırma kilidi; Escape/arka plan tıklaması kapatır.
// Ayrıca: normalizeTr ve resolveDrugRecord yardımcıları (Dashboard /
// MedicationList'in kullandığı) drug-records.ts'e ayrıldı — bileşensiz modül.

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Link, Plus, Volume2, X } from "lucide-react";
import { checkInteractions } from "../api";
import { useModalA11y } from "../hooks/a11y";
import { normalizeTr } from "./drug-records";
import { BigButton } from "./ui";
import { severityMeta } from "./ui-meta";
import LiveDrugPanel from "./LiveDrugPanel";
import type { Drug, Interaction, MedicationItem } from "../types";

type CheckStatus = "idle" | "loading" | "done" | "error";

interface DrugDetailModalProps {
  /** Gösterilecek ilaç; null ise modal kapalıdır. */
  drug: Drug | null;
  medications: MedicationItem[];
  knownDrugs: Drug[];
  speaking: boolean;
  onSpeak: (text: string) => void;
  onStop: () => void;
  onAdd: (name: string) => void;
  onClose: () => void;
}

/** Backend kapalıyken katalog interacts_with kayıtlarından yerel çift kontrolü. */
function localInteractionPairs(
  drug: Drug,
  otherNames: string[],
  knownDrugs: Drug[],
): Interaction[] {
  const mineParts = drug.active_ingredient
    .split("+")
    .map((part) => normalizeTr(part.trim()))
    .filter(Boolean);
  const mineInteracts = drug.interacts_with.map((entry) => normalizeTr(entry));
  const pairs: Interaction[] = [];
  for (const name of otherNames) {
    const other = knownDrugs.find((d) => normalizeTr(d.brand) === normalizeTr(name));
    if (!other) continue;
    const otherParts = other.active_ingredient
      .split("+")
      .map((part) => normalizeTr(part.trim()))
      .filter(Boolean);
    const otherInteracts = other.interacts_with.map((entry) => normalizeTr(entry));
    const shared = [
      ...new Set([
        ...mineParts.filter((part) => otherParts.includes(part) || otherInteracts.includes(part)),
        ...otherParts.filter((part) => mineParts.includes(part) || mineInteracts.includes(part)),
      ]),
    ];
    if (shared.length > 0) {
      pairs.push({
        drug_a: drug.brand,
        drug_b: other.brand,
        ingredient_a: drug.active_ingredient,
        ingredient_b: other.active_ingredient,
        severity: "moderate",
        message:
          `Katalogda bu ikili için birlikte kullanımda dikkat gerektiren bir kayıt ` +
          `var (${shared.join(", ")}). Backend kontrolü yapılamadığı için düzey netleştirilemedi; ` +
          `önemli düzeyinde gösterilir.`,
        tts_message: "",
      });
    }
  }
  return pairs;
}

/** Etkileşim çifti özet kartı (modal içi kompakt sürüm). */
function PairCard({ pair }: { pair: Interaction }) {
  const meta = severityMeta(pair.severity);
  const Icon = meta.icon;
  return (
    <li className={`rounded-xl p-3 text-sm leading-relaxed ring-1 ${meta.card}`}>
      <p className="flex flex-wrap items-center gap-2 font-extrabold">
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        <span>
          {pair.drug_a} + {pair.drug_b}
        </span>
        <span
          className={`ml-auto rounded-full px-2 py-0.5 text-[11px] font-bold tracking-wide ${meta.badge}`}
        >
          {meta.label}
        </span>
      </p>
                      <p className="mt-0.5 text-base">{pair.message}</p>
      <p className="mt-1 text-xs">
        Etken maddeler: {pair.ingredient_a} / {pair.ingredient_b}
      </p>
    </li>
  );
}

/** İlk cümleyi "ne için", kalanını "nasıl" bölümüne ayırır. */
function splitUsage(usage: string): { whatFor: string; howTo: string } {
  const text = usage.trim();
  const idx = text.indexOf(". ");
  if (idx <= 0) return { whatFor: text, howTo: "" };
  return { whatFor: text.slice(0, idx + 1), howTo: text.slice(idx + 2).trim() };
}

export default function DrugDetailModal({
  drug,
  medications,
  knownDrugs,
  speaking,
  onSpeak,
  onStop,
  onAdd,
  onClose,
}: DrugDetailModalProps) {
  const [pairs, setPairs] = useState<Interaction[]>([]);
  const [uncovered, setUncovered] = useState<string[]>([]);
  const [status, setStatus] = useState<CheckStatus>("idle");
  // true: listede bu ilacın dışında kontrol edilecek ilaç yok
  const [onlyDrug, setOnlyDrug] = useState(false);
  const modalRootRef = useRef<HTMLDivElement | null>(null);

  // Odak tuzağı + Escape + odak geri + arka plan kaydırma kilidi.
  useModalA11y(drug !== null, modalRootRef, onClose);

  // İlaç listesiyle etkileşim kontrolü: ilaç veya liste değiştikçe yenilenir.
  useEffect(() => {
    if (!drug) {
      // oxlint-disable-next-line react/set-state-in-effect -- /check-interactions ağ isteğinin yaşam döngüsüyle dış senkron: kapanışta durum sıfırlanır, açılışta istek başlar
      setPairs([]);
      setUncovered([]);
      setStatus("idle");
      setOnlyDrug(false);
      return;
    }
    let cancelled = false;
    const others = medications
      .map((m) => m.name)
      .filter((name) => normalizeTr(name) !== normalizeTr(drug.brand));
    if (others.length === 0) {
      setOnlyDrug(true);
      setPairs([]);
      setUncovered([]);
      setStatus("done");
      return;
    }
    setOnlyDrug(false);
    setStatus("loading");
    checkInteractions([drug.brand, ...others])
      .then((response) => {
        if (cancelled) return;
        const mine = response.interactions.filter(
          (pair) =>
            normalizeTr(pair.drug_a) === normalizeTr(drug.brand) ||
            normalizeTr(pair.drug_b) === normalizeTr(drug.brand),
        );
        setPairs(mine);
        setUncovered(response.uncovered ?? []);
        setStatus("done");
      })
      .catch(() => {
        if (cancelled) return;
        setPairs(localInteractionPairs(drug, others, knownDrugs));
        setUncovered([]);
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [drug, medications, knownDrugs]);

  const inList = drug
    ? medications.some((m) => normalizeTr(m.name) === normalizeTr(drug.brand))
    : false;

  const drugUncovered =
    drug !== null && uncovered.some((name) => normalizeTr(name) === normalizeTr(drug.brand));

  // Sabit bölüm sırası için kullanım metnini ikiye ayır.
  const usageParts = useMemo(
    () => (drug && !drug.basic ? splitUsage(drug.usage) : { whatFor: "", howTo: "" }),
    [drug],
  );

  // Sesli okuma metni: ad, etken madde, kullanım, yan etkiler + uyarı sayısı
  const ttsText = useMemo(() => {
    if (!drug) return "";
    const parts = [
      `${drug.brand}. Etken maddesi ${drug.active_ingredient}.`,
      drug.category ? `${drug.category} sınıfındadır.` : "",
      drug.basic
        ? "Bu ilacın katalogda ayrıntılı bilgisi yok; resmî prospektüsü getirebilirsiniz."
        : drug.usage,
    ].filter(Boolean);
    if (drug.side_effects.length > 0) {
      parts.push(`Olası yan etkileri: ${drug.side_effects.join(", ")}.`);
    }
    if (pairs.length > 0) {
      parts.push(
        `Dikkat: İlaç listenizle ${pairs.length} etkileşim kaydı bulundu; ` +
          "detaylar ekranda listelendi.",
      );
    }
    return parts.join(" ");
  }, [drug, pairs]);

  if (!drug) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${drug.brand} ilaç detayı`}
    >
      {/* Arka plan: tıklanınca kapanır */}
      <button
        type="button"
        aria-label="Detay penceresini kapat"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-[#15191c]/55"
      />

      <div
        ref={modalRootRef}
        tabIndex={-1}
        className="relative mt-[4vh] flex max-h-[88dvh] w-[min(100%,55rem)] flex-col
          overflow-hidden rounded-xl bg-white shadow-[0_24px_60px_-12px_rgba(21,25,28,0.45)]
          ring-1 ring-[#e4e1da] focus:outline-none"
      >
        {/* Başlık: ilaç adı + kategori + kapat (süs ikon kutusu yok) */}
        <header className="flex items-center gap-3 border-b border-[#e4e1da] bg-white p-4 sm:p-5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-bold text-[#15191c]">{drug.brand}</p>
            <p className="truncate text-xs font-semibold text-[#646b73]">
              {drug.category || "İlaç bilgisi"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Detay penceresini kapat"
            className="grid size-9 shrink-0 place-items-center rounded-[10px] border border-[#d8d4cb] bg-white text-[#3b4148] transition-colors hover:bg-[#f1efea]"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </header>

        {/* Gövde: masaüstünde iki bölme — solda bilgiler, sağda etkileşim +
            kaynak + eylemler; sabit bölüm sırası korunur */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          <div className="grid gap-6 md:grid-cols-2 md:gap-0">
            {/* Sol kolon: ilaç bilgileri */}
            <div className="space-y-5 md:pr-6">
              {/* Etken madde + liste durumu rozetleri */}
              <div className="flex flex-wrap gap-2">
                <span className="rounded-full bg-[#e6f1ec] px-3 py-1 text-xs font-bold text-[#0b5540]">
                  Etken madde: {drug.active_ingredient}
                </span>
                {inList ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#e6f1ec] px-3 py-1 text-xs font-bold text-[#0b5540] ring-1 ring-[#c4dfd3]">
                    <Check className="size-3.5" aria-hidden="true" />
                    İlaçlarımda
                  </span>
                ) : (
                  <span className="rounded-full bg-[#edeeef] px-3 py-1 text-xs font-bold text-[#3b4148]">
                    Listede değil
                  </span>
                )}
                {drug.basic && (
                  <span className="rounded-full bg-[#fbf0dc] px-3 py-1 text-xs font-bold text-[#8a5200] ring-1 ring-[#ebd5ac]">
                    Temel kayıt — ayrıntılı bilgi yok
                  </span>
                )}
              </div>

              {drug.basic ? (
                /* Temel katalog kaydı: kullanım/yan etki verisi yok — resmî
                   prospektüs canlı çekimi kullanıcıya bırakılır. */
                <LiveDrugPanel query={drug.brand} />
              ) : (
                <>
                  {/* 1. Ne için kullanılır */}
                  <section aria-label="Ne için kullanılır">
                    <h3 className="text-lg font-bold text-[#15191c]">Ne için kullanılır</h3>
                    <p className="mt-1.5 text-base leading-relaxed text-[#3b4148]">
                      {usageParts.whatFor}
                    </p>
                  </section>

                  {/* 2. Nasıl kullanılır */}
                  {usageParts.howTo && (
                    <section aria-label="Nasıl kullanılır">
                      <h3 className="text-lg font-bold text-[#15191c]">Nasıl kullanılır</h3>
                      <p className="mt-1.5 text-base leading-relaxed text-[#3b4148]">
                        {usageParts.howTo}
                      </p>
                    </section>
                  )}

                  {/* 3. Yan etkiler */}
                  <section aria-label="Yan etkiler">
                    <h3 className="text-lg font-bold text-[#15191c]">Yan etkiler</h3>
                    {drug.side_effects.length > 0 ? (
                      <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                        {drug.side_effects.map((effect) => (
                          <li
                            key={effect}
                            className="rounded-[10px] bg-[#f1efea] px-3 py-1.5 text-sm text-[#3b4148]"
                          >
                            {effect}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-1.5 text-sm text-[#646b73]">
                        Kayıtlı yan etki bilgisi bulunmuyor.
                      </p>
                    )}
                  </section>
                </>
              )}
            </div>

            {/* Sağ kolon: etkileşimler + kaynak + kapanış + eylemler */}
            <div className="space-y-4 md:border-l md:border-[#eeece7] md:pl-6">
              {/* 4. Etkileşimler: katalog uyarıları + listedeki ilaçlarla canlı kontrol */}
              <section aria-label="Etkileşimler">
                <h3 className="text-lg font-bold text-[#15191c]">Etkileşimler</h3>

                {drug.interacts_with.length > 0 && (
                  <div className="mt-2">
                    <p className="text-xs font-semibold text-[#646b73]">
                      Katalogda birlikte kullanımda dikkat gerektirenler:
                    </p>
                    {/* Dikkat = kehribar. Kırmızı yalnız "Ciddi" düzeyinde kullanılır;
                        bu listede düzey bilgisi olmadığı için tehlike iddia edilmez. */}
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {drug.interacts_with.map((entry) => (
                        <span
                          key={entry}
                          className="rounded-full bg-[#fbf0dc] px-2.5 py-1 text-xs font-bold text-[#8a5200] ring-1 ring-[#ebd5ac]"
                        >
                          {entry}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* İlaç listesiyle canlı etkileşim durumu */}
                <div className="mt-3 rounded-[10px] bg-[#f1efea] p-3.5">
                  <p className="flex items-center gap-2 text-sm font-bold text-[#15191c]">
                    <Link className="size-4 text-[#0f6b4f]" aria-hidden="true" />
                    İlaç listenizle etkileşim durumu
                  </p>
                  {status === "loading" && (
                    <p className="mt-2 animate-pulse text-sm font-semibold text-[#3b4148]">
                      Listenizdeki diğer ilaçlarla kontrol ediliyor…
                    </p>
                  )}
                  {status === "done" && onlyDrug && (
                    <p className="mt-2 text-sm text-[#3b4148]">
                      Listenizde bu ilacın dışında kontrol edilecek başka ilaç yok. İlaç
                      ekledikten sonra buradaki durum otomatik güncellenir.
                    </p>
                  )}
                  {status === "done" && drugUncovered && (
                    <p className="mt-2 rounded-[10px] border border-[#ebd5ac] bg-[#fbf0dc] p-3 text-sm font-semibold text-[#6e4000]">
                      Bu ilacın etkileşim verisi yok (yalnız temel katalog kaydı); sonuç eksik
                      veriyle sınırlıdır. Resmî prospektüs için soldaki panele bakın.
                    </p>
                  )}
                  {status === "done" && !onlyDrug && pairs.length === 0 && !drugUncovered && (
                    <p className="mt-2 rounded-[10px] border border-[#c4dfd3] bg-[#e6f1ec] p-3 text-sm font-semibold text-[#0b5540]">
                      Listenizdeki diğer ilaçlarla bilinen bir etkileşim bulunamadı.
                    </p>
                  )}
                  {status === "done" && !onlyDrug && pairs.length > 0 && (
                    <ul className="mt-2 space-y-2">
                      {pairs.map((pair, index) => (
                        <PairCard key={`${pair.drug_a}-${pair.drug_b}-${index}`} pair={pair} />
                      ))}
                    </ul>
                  )}
                  {status === "error" && (
                    <>
                      <p className="mt-1 text-xs font-semibold text-[#8a5200]">
                        Backend'e ulaşılamadı; katalog kayıtlarına göre yerel kontrol:
                      </p>
                      {pairs.length > 0 ? (
                        <ul className="mt-2 space-y-2">
                          {pairs.map((pair, index) => (
                            <PairCard key={`${pair.drug_a}-${pair.drug_b}-${index}`} pair={pair} />
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-2 text-sm text-[#3b4148]">
                          Katalogda listenizdeki diğer ilaçlarla örtüşen bir etkileşim kaydı
                          bulunamadı; kesin sonuç için backend açıkken tekrar deneyin.
                        </p>
                      )}
                    </>
                  )}
                  {status === "idle" && (
                    <p className="mt-2 text-sm text-[#3b4148]">Kontrol henüz yapılmadı.</p>
                  )}
                </div>
              </section>

              {/* 5. Kaynak: verinin geldiği yer açıkça yazılır */}
              <section aria-label="Kaynak" className="rounded-[10px] bg-[#e6f1ec] p-3.5">
                <h3 className="text-sm font-bold text-[#0b5540]">Kaynak</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#0b5540]">
                  {drug.basic
                    ? "Resmî prospektüs (KÜB / KT): TİTCK İlaç ve Tıbbi Cihaz Ürünleri portalı — onay tarihleri bağlantılarla listelenir."
                    : "PharmaCare ilaç kataloğu — TİTCK Ruhsatlı Ürünler Listesi temelli ayrıntılı kayıt."}
                </p>
              </section>

              {/* Kapanış cümlesi: ayrı ince çerçeveli not */}
              <p className="rounded-[10px] border border-[#e4e1da] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#3b4148]">
                Her zaman kutudaki prospektüsü kontrol edin.
              </p>

              {/* Eylemler: tek birincil (İlaçlarıma ekle) + sessiz sesli okuma */}
              <div className="flex flex-wrap gap-2.5 border-t border-[#eeece7] pt-4">
                {speaking ? (
                  <BigButton type="button" variant="neutral" onClick={onStop}>
                    <X className="size-5" aria-hidden="true" />
                    Okumayı durdur
                  </BigButton>
                ) : (
                  <BigButton type="button" variant="neutral" onClick={() => onSpeak(ttsText)}>
                    <Volume2 className="size-5 text-[#0f6b4f]" aria-hidden="true" />
                    Sesli oku
                  </BigButton>
                )}
                <BigButton
                  type="button"
                  variant={inList ? "success" : "primary"}
                  onClick={() => onAdd(drug.brand)}
                  disabled={inList}
                >
                  {inList ? (
                    <Check className="size-5" aria-hidden="true" />
                  ) : (
                    <Plus className="size-5" aria-hidden="true" />
                  )}
                  {inList ? "İlaçlarımda" : "İlaçlarıma ekle"}
                </BigButton>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
