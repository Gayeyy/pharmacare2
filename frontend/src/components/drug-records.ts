// DrugDetailModal'dan ayrılan katalog kayıt yardımcıları — React bileşeni
// içermez: Dashboard / MedicationList / MedSchedule isimden katalog kaydı
// çözümü için buradan import eder (fast refresh bileşen dosyasını bozmaz).

import { fetchDrugs } from "../api";
import { normalizeTrHelper } from "./normalize";
import type { Drug } from "../types";

/** Türkçe karakterleri sadeleştirip küçük harfe çevirir (isim karşılaştırma). */
export const normalizeTr = normalizeTrHelper;

/** İsimden katalog kaydını bulur; bulunamazsa bilgilendirici minimal kayıt üretir. */
export function resolveDrugRecord(name: string, knownDrugs: Drug[]): Drug {
  const needle = normalizeTr(name);
  const found = knownDrugs.find((d) => normalizeTr(d.brand) === needle);
  if (found) return found;
  return {
    brand: name,
    active_ingredient: "Katalogda kayıtlı değil",
    category: "Bilinmiyor",
    usage:
      "Bu ilaç için katalogda kullanım bilgisi bulunamadı. Prospektüsü okuyun ve " +
      "doktorunuza veya eczacınıza danışın.",
    side_effects: [],
    interacts_with: [],
  };
}

/**
 * İsimden katalog kaydını çözer; yerel önbellekte (ilk sayfa) yoksa sunucuda
 * arar — böylece temel katalogdaki (basic) ilaçlar da gerçek kaydıyla açılır
 * ve "Resmî prospektüs" paneli görünür. Birebir ad eşleşmesi yoksa yerel
 * bilgilendirici kayıt döner (yanlış ilaç gösterilmez).
 */
export async function resolveDrugRecordAsync(
  name: string,
  knownDrugs: Drug[],
): Promise<Drug> {
  const needle = normalizeTr(name);
  const local = knownDrugs.find((d) => normalizeTr(d.brand) === needle);
  if (local) return local;
  try {
    const results = await fetchDrugs(name, 8);
    const exact = results.find((d) => normalizeTr(d.brand) === needle);
    if (exact) return exact;
  } catch {
    /* sunucuya ulaşılamadı — yerel kayıt gösterilir */
  }
  return resolveDrugRecord(name, knownDrugs);
}
