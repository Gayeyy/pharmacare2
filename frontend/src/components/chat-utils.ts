// ChatAssistant'tan ayrılan yardımcılar — React bileşeni içermez: testler ve
// bileşen fast refresh'i etkilenmeden buradan import eder.

/** Kimlik satırının kaynak bölümü: local -> katalog yanıtı; değilse
 *  sağlayıcı + model. (Uyarı cümlesi ayrı öğe olarak yanına basılır.) */
export function sourceLine(source: string | undefined, model: string | null | undefined): string {
  if (!source) return "";
  if (source === "local") return "Katalog yanıtı — internet gerekmez";
  return `Yanıt kaynağı: ${source}${model ? ` · ${model}` : ""}`;
}
