// Haftalık plan görünümü (Hatırlatmalar):
//   - Üstte haftalık gün seçici şerit: WAI-ARIA Tabs deseni (ok tuşları +
//     Home/End, roving tabindex); her sekmede gün adı, gün sayısı ve o günün
//     "N/M doz alındı" sayısı (tablo rakamı).
//   - Altında GERÇEK TABLO: satırlar saat dilimleri (Sabah/Öğle/Akşam/Gece),
//     sütunlar haftanın 7 günü; hücrede ilaç adı + durum işareti. Durum
//     yalnız renkle değil İşaretle taşınır: alınmış = dolu onay daireciği,
//     bugün gecikmiş = kehribar uyarı daireciği, alınmamış = boş daire.
//     Hücre düğmesi aynı gün için alındı işaretini değiştirir.
//   - Seçili gün sütunu hafif yeşil zemin + ince yeşil çerçeveyle belirtilir;
//     başlık satırı yumuşak yeşil zeminlidir.
//   - Plan boşsa tek cümle + ekleme yönlendirmesi.

import { useState } from "react";
import { CalendarDays, Circle, CircleAlert, CircleCheck } from "lucide-react";
import { addDays, dateKey, formatDayLong, isSlotPast, mondayOfWeek, WEEKDAYS_TR } from "../date";
import { useTabListNavigation } from "../hooks/a11y";
import { Section } from "./ui";
import { TIME_SLOT_META } from "./ui-meta";
import { useApp } from "../context/AppContext";
import { resolveDrugRecordAsync } from "./drug-records";
import type { MedicationItem } from "../types";

/** Hücre durumunun sesli/görünür işareti: taken / overdue / pending. */
type DoseMark = "taken" | "overdue" | "pending";

export default function MedSchedule() {
  const { medications, knownDrugs, toggleTakenDate, openDrugDetail } = useApp();

  // Saat/tarih bileşen monte edilirken bir kez okunur: render sırasında
  // new Date() üretimi saf değil (react/purity); "bugün", hafta başlangıcı
  // ve gecikme değerlendirmesi bu örnekten türetilir.
  const [now] = useState(() => new Date());
  const today = dateKey(now);
  const [selected, setSelected] = useState(today);

  // Bu haftanın Pzt–Paz günleri
  const monday = mondayOfWeek(now);
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const activeIndex = Math.max(
    0,
    week.findIndex((d) => dateKey(d) === selected),
  );

  // Ok tuşlarıyla gün gezinme (WAI-ARIA tabs)
  const { setTabRef, onKeyDown } = useTabListNavigation({
    count: week.length,
    activeIndex,
    onActivate: (index) => setSelected(dateKey(week[index])),
  });

  const selectedDate = week.find((d) => dateKey(d) === selected) ?? now;
  const takenSelected = medications.filter((m) => m.takenDates.includes(selected)).length;

  /** Bir gün için hücre durumu: alınmış / bugün + dilim geçti + alınmamış / bekliyor.
   *  "Geçti" kararı tek kaynaktan gelir (date.isSlotPast): bugünün Gece dozu
   *  (22:00'de başlar) hiçbir zaman gecikmiş sayılmaz. */
  const markOf = (med: MedicationItem, key: string): DoseMark => {
    if (med.takenDates.includes(key)) return "taken";
    if (key === today && isSlotPast(med.timeOfDay, now.getHours())) return "overdue";
    return "pending";
  };

  const groups = TIME_SLOT_META.map((slot) => ({
    slot,
    meds: medications.filter((m) => m.timeOfDay === slot.time),
  }));

  return (
    <div className="space-y-5">
      {/* Haftalık gün seçici şerit + seçili gün özeti */}
      <Section title="Haftalık takvim" icon={CalendarDays}>
        <div
          className="flex gap-2 overflow-x-auto pb-1"
          role="tablist"
          aria-label="Gün seçici"
          onKeyDown={onKeyDown}
        >
          {week.map((day, index) => {
            const key = dateKey(day);
            const active = key === selected;
            const isToday = key === today;
            const takenDay = medications.filter((m) => m.takenDates.includes(key)).length;
            return (
              <button
                key={key}
                ref={setTabRef(index)}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => setSelected(key)}
                className={`flex min-w-16 flex-col items-center gap-0.5 rounded-[10px] px-3 py-2
                  font-semibold transition-colors ${
                    active
                      ? "bg-[#0f6b4f] text-white"
                      : "border border-[#d8d4cb] bg-white text-[#3b4148] hover:bg-[#e6f1ec] hover:text-[#0b5540]"
                  }`}
              >
                <span className="text-xs">{WEEKDAYS_TR[index]}</span>
                <span className="pc-num text-lg font-bold leading-none">{day.getDate()}</span>
                {medications.length > 0 && (
                  <span
                    className={`pc-num text-[11px] font-bold ${active ? "text-white/90" : "text-[#646b73]"}`}
                  >
                    {takenDay}/{medications.length}
                  </span>
                )}
                {isToday && (
                  <span
                    aria-label="bugün"
                    className={`size-1.5 rounded-full ${active ? "bg-white" : "bg-[#0f6b4f]"}`}
                  />
                )}
              </button>
            );
          })}
        </div>

        <p className="pc-num mt-3 text-sm font-semibold text-[#3b4148]">
          {formatDayLong(selectedDate)} ·{" "}
          <span className="text-[#0b5540]">
            {medications.length === 0
              ? "planlanan ilaç yok"
              : `${takenSelected}/${medications.length} doz alındı`}
          </span>
        </p>
      </Section>

      {/* Haftalık plan tablosu: satırlar saat dilimi, sütunlar günler */}
      {medications.length > 0 ? (
        <div>
          <div className="overflow-x-auto rounded-xl border border-[#e4e1da] bg-white">
            <table className="w-full min-w-[700px] border-collapse text-sm">
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="border-b border-[#d7e5df] bg-[#e6f1ec] px-3 py-2.5 text-left text-xs font-bold text-[#15191c]"
                  >
                    Saat dilimi
                  </th>
                  {week.map((day, index) => {
                    const key = dateKey(day);
                    const isSel = key === selected;
                    return (
                      <th
                        key={key}
                        scope="col"
                        aria-label={`${formatDayLong(day)}${key === today ? " (bugün)" : ""}`}
                        className={`border-b border-[#d7e5df] bg-[#e6f1ec] p-1.5 text-center ${
                          isSel ? "border-x border-[#8fbcab]" : ""
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelected(key)}
                          aria-pressed={isSel}
                          className={`mx-auto flex w-full flex-col items-center rounded-[10px] px-1.5 py-1 text-xs font-bold transition-colors ${
                            isSel
                              ? "bg-white text-[#0b5540] ring-1 ring-[#8fbcab]"
                              : "text-[#15191c] hover:bg-[#dcebe3]"
                          }`}
                        >
                          {WEEKDAYS_TR[index]}
                          <span className="pc-num text-sm leading-tight">{day.getDate()}</span>
                          {key === today && (
                            <span className="text-[11px] font-semibold text-[#0b5540]">
                              bugün
                            </span>
                          )}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => {
                  const Icon = group.slot.icon;
                  return (
                    <tr key={group.slot.time}>
                      {/* Dilim hücresi: ikon + ad + saat aralığı (tablo rakamı) */}
                      <th
                        scope="row"
                        className="w-32 border-b border-[#eeece7] bg-white px-3 py-3 text-left align-top"
                      >
                        <span className="flex items-center gap-2 font-bold text-[#15191c]">
                          <Icon className="size-4 shrink-0 text-[#0f6b4f]" aria-hidden="true" />
                          {group.slot.time}
                        </span>
                        <span className="pc-num mt-0.5 block whitespace-nowrap pl-6 text-xs font-semibold text-[#646b73]">
                          {group.slot.range}
                        </span>
                      </th>
                      {week.map((day) => {
                        const key = dateKey(day);
                        const isSel = key === selected;
                        return (
                          <td
                            key={key}
                            className={`border-b border-[#eeece7] p-1.5 align-top ${
                              isSel ? "border-x border-[#8fbcab] bg-[#f2f8f5]" : ""
                            }`}
                          >
                            {group.meds.length === 0 ? (
                              <span className="block px-1 py-1.5 text-center text-xs text-[#9aa1a8]">
                                —
                              </span>
                            ) : (
                              <ul className="space-y-1">
                                {group.meds.map((med) => {
                                  const mark = markOf(med, key);
                                  const dayIndex = week.findIndex((d) => dateKey(d) === key);
                                  const labelAction =
                                    mark === "taken"
                                      ? "alındı"
                                      : mark === "overdue"
                                        ? "alınmadı, saati geçti"
                                        : "alınmadı";
                                  return (
                                    <li
                                      key={med.name}
                                      className={`flex items-center gap-1 rounded-[10px] px-1 py-1 transition-colors hover:bg-[#e6f1ec] ${
                                        mark === "taken" ? "bg-[#eef6f2]" : ""
                                      }`}
                                    >
                                      {/* Durum işareti: biçim + metin etiketi; yalnız renk değil.
                                          Tıklama o gün için alındı işaretini değiştirir. */}
                                      <button
                                        type="button"
                                        onClick={() => toggleTakenDate(med.name, key)}
                                        aria-pressed={mark === "taken"}
                                        aria-label={`${med.name} — ${WEEKDAYS_TR[dayIndex]} ${labelAction}; işareti değiştirir`}
                                        title={`${med.name} · ${labelAction}`}
                                        className="shrink-0"
                                      >
                                        {mark === "taken" ? (
                                          <CircleCheck
                                            className="size-4 text-[#0f6b4f]"
                                            aria-hidden="true"
                                          />
                                        ) : mark === "overdue" ? (
                                          <CircleAlert
                                            className="size-4 text-[#8a5200]"
                                            aria-hidden="true"
                                          />
                                        ) : (
                                          <Circle
                                            className="size-4 text-[#9aa1a8]"
                                            aria-hidden="true"
                                          />
                                        )}
                                      </button>
                                      {/* Ad: detay penceresini açar (davranış korunur) */}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void resolveDrugRecordAsync(med.name, knownDrugs).then(
                                            openDrugDetail,
                                          )
                                        }
                                        title={`${med.name} detayını aç`}
                                        className={`min-w-0 flex-1 truncate rounded text-left text-xs font-semibold transition-colors hover:text-[#0b5540] ${
                                          mark === "taken" ? "text-[#3b4148]" : "text-[#15191c]"
                                        }`}
                                      >
                                        {med.name}
                                      </button>
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 px-1 text-xs text-[#646b73]">
            Durum daireciğine tıklamak ilacı o gün için alındı/alınmadı yapar; ilaç adına
            tıklamak detay penceresini açar.
          </p>
        </div>
      ) : (
        <Section title="Seçili günün programı" icon={CalendarDays}>
          <p className="rounded-[10px] bg-[#f1efea] p-4 text-sm text-[#3b4148]">
            Takvimde ilaç görünmüyor. İlaç eklemek için İlaçlarım sayfasındaki ekleme alanını
            veya aramayla hızlı eklemeyi kullanın.
          </p>
        </Section>
      )}
    </div>
  );
}
