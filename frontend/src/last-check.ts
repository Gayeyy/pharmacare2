// Son etkileşim kontrolünün saklanması — React bileşeni içermez.
// Kontrol sonucu yalnız bellekte kalıyordu ve sayfa yenilenince kayboluyordu
// ("Etkileşim uyarısı: Yok" görünüyordu). Artık hesaba özgü anahtarla
// saklanır ve İLAÇ LİSTESİ AYNIYSA geri yüklenir; liste değiştiyse eski sonuç
// geçersizdir ve yüklenmez.
//
// Gizlilik: anahtar hesap adına bağlıdır. Başka bir hesap ya da misafir,
// önceki kullanıcının kontrol sonucunu görmez.

import { normalizeTrHelper } from "./components/normalize";
import type { InteractionsResponse, MedicationItem } from "./types";

const PREFIX = "pharmacare-last-check:";

function storageKey(account: string | null): string {
  return `${PREFIX}${account ?? "misafir"}`;
}

/** Kayıtlı sonuç, verilen ilaç listesiyle hâlâ geçerliyse kendisini döner.
 *  Kontrol edilen ilaç kümesi (adlar, Türkçe karakterden bağımsız) bugünkü
 *  listeyle aynı değilse null: değişmiş bir liste için eski karar gösterilmez. */
export function pickRestorableCheck(
  saved: InteractionsResponse | null | undefined,
  meds: readonly MedicationItem[],
): InteractionsResponse | null {
  if (!saved || !Array.isArray(saved.drugs) || !Array.isArray(saved.interactions)) {
    return null;
  }
  const current = meds.map((m) => normalizeTrHelper(m.name)).sort();
  const checked = saved.drugs.map((name) => normalizeTrHelper(name)).sort();
  const same =
    current.length === checked.length &&
    current.length > 0 &&
    current.every((name, index) => name === checked[index]);
  return same ? saved : null;
}

/** Hesaba ait kayıtlı kontrol sonucunu okur; liste değiştiyse null döner. */
export function readStoredCheck(
  account: string | null,
  meds: readonly MedicationItem[],
): InteractionsResponse | null {
  try {
    const raw = localStorage.getItem(storageKey(account));
    if (!raw) return null;
    return pickRestorableCheck(JSON.parse(raw) as InteractionsResponse, meds);
  } catch {
    return null;
  }
}

/** Kontrol sonucunu hesaba özgü anahtarla yazar; null ise kaydı siler. */
export function writeStoredCheck(
  account: string | null,
  result: InteractionsResponse | null,
): void {
  try {
    const key = storageKey(account);
    if (result) localStorage.setItem(key, JSON.stringify(result));
    else localStorage.removeItem(key);
  } catch {
    /* localStorage kullanılamıyor — yoksay */
  }
}
