// Resmî prospektüs paneli — temel katalogdan gelen (basic: true) ilaçlar ve
// ayrıntısı olmayan kayıtlar için: TİTCK prospektüs portalından canlı çekim
// (GET /live-drug).
//   - Sonuçlar derli toplu listede: kayıt adı, etken madde, firma, KÜB/KT onay
//     tarihleri ve KÜB / KT PDF bağlantıları (çerçeveli ikincil bağlantılar).
//   - Durumlar sakin ve somut metinle ayrılır: yükleniyor, önbellek (cached),
//     kayıt bulunamadı, dakikada iki istek sınırı, hizmet kapalı.
//   - Portal dakikada 2 istekle sınırlandırıldığı için sonuçlar sunucuda
//     önbelleklenir; arayüz tekrar tekrar basmaz.

import { useState } from "react";
import { CircleAlert, ExternalLink, FileText, LoaderCircle, ScrollText } from "lucide-react";
import { ApiError, SERVER_UNREACHABLE_MESSAGE, fetchLiveDrug, liveDrugErrorMessage } from "../api";
import type { LiveDrugResponse } from "../types";

type Status = "idle" | "loading" | "done" | "error";

/**
 * TİTCK portal araması kısa marka adıyla yapılır: tam kayıt adı (paket
 * bilgisi, doz ekleriyle) portalda eşleşmiyor; "CORASPIN 100 MG ENTERIK
 * KAPLI TABLET, 20 ADET" yerine ilk alfabetik öbek ("CORASPIN") sorgulanır.
 * Yalnız bu dosyada kullanılır; bileşen dosyasında dışa aktarılmaz.
 */
function portalQuery(brand: string): string {
  const token = brand
    .split(/[\s,]+/)
    .find((part) => /[A-Za-zÇĞİÖŞÜçğıöşü]/.test(part) && !/^\d/.test(part));
  return (token ?? brand).trim();
}

export default function LiveDrugPanel({ query }: { query: string }) {
  const shortQuery = portalQuery(query);
  const [status, setStatus] = useState<Status>("idle");
  const [response, setResponse] = useState<LiveDrugResponse | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const load = async () => {
    if (status === "loading") return;
    setStatus("loading");
    setErrorText(null);
    try {
      const data = await fetchLiveDrug(shortQuery);
      setResponse(data);
      if (data.ok) {
        setStatus("done");
      } else {
        setStatus("error");
        setErrorText(liveDrugErrorMessage(data));
      }
    } catch (err) {
      setStatus("error");
      setResponse(null);
      setErrorText(
        err instanceof ApiError && err.network
          ? SERVER_UNREACHABLE_MESSAGE
          : "Prospektüs hizmetine şu an erişilemiyor. Lütfen daha sonra tekrar deneyin.",
      );
    }
  };

  return (
    <section
      aria-label="Resmî prospektüs"
      className="rounded-xl border border-[#e4e1da] bg-white p-4"
    >
      <p className="text-sm font-extrabold text-[#15191c]">
        Bu ilacın ayrıntılı bilgisi yok
      </p>
      <p className="mt-1 text-sm text-[#3b4148]">
        Katalogda yalnız temel kayıtlar (ad, etken madde, ruhsat sahibi) bulunuyor.
        Resmî prospektüsü TİTCK portalından getirebilirsiniz.
      </p>

      {status === "idle" && (
        <button
          type="button"
          onClick={() => void load()}
          className="mt-3 inline-flex items-center gap-2 rounded-[10px] bg-[#0f6b4f] px-4 py-2.5
            text-sm font-bold text-white transition-colors hover:bg-[#0b5540]"
        >
          <ScrollText className="size-4" aria-hidden="true" />
          Resmî prospektüs
        </button>
      )}

      {status === "loading" && (
        <p
          role="status"
          className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-[#3b4148]"
        >
          <LoaderCircle className="size-4 animate-spin text-[#0f6b4f]" aria-hidden="true" />
          Resmî prospektüs getiriliyor…
        </p>
      )}

      {status === "error" && (
        <p
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-[10px] bg-[#fbf0dc] p-3 text-sm font-semibold text-[#6e4000]"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {errorText}
        </p>
      )}

      {status === "done" && response && response.results.length > 0 && (
        <>
          {response.cached && (
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#edeeef] px-2.5 py-1 text-xs font-semibold text-[#3b4148]">
              Önbellekten gösterildi (24 saat) — portal isteği yapılmadı.
            </p>
          )}
          <ul className="mt-3 divide-y divide-[#eeece7]">
            {response.results.map((result) => (
              <li
                key={`${result.name}-${result.kub_pdf_url}`}
                className="py-3 first:pt-1 last:pb-1"
              >
                <p className="flex items-start gap-2 text-sm font-bold text-[#15191c]">
                  <FileText className="mt-0.5 size-4 shrink-0 text-[#0f6b4f]" aria-hidden="true" />
                  <span className="min-w-0 break-words">{result.name}</span>
                </p>
                <p className="mt-1 pl-6 text-xs text-[#3b4148]">
                  {result.active_ingredient}
                  {result.firm ? ` · ${result.firm}` : ""}
                </p>
                {(result.kub_date || result.kt_date) && (
                  <p className="pc-num mt-0.5 pl-6 text-xs text-[#646b73]">
                    {result.kub_date ? `KÜB onay: ${result.kub_date}` : ""}
                    {result.kub_date && result.kt_date ? " · " : ""}
                    {result.kt_date ? `KT onay: ${result.kt_date}` : ""}
                  </p>
                )}
                <div className="mt-2 flex flex-wrap gap-2 pl-6">
                  {result.kub_pdf_url && (
                    <a
                      href={result.kub_pdf_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#d8d4cb] bg-white px-3 py-1.5
                        text-xs font-bold text-[#15191c] transition-colors hover:bg-[#f1efea]"
                    >
                      KÜB PDF
                      <ExternalLink className="size-3.5 text-[#0f6b4f]" aria-hidden="true" />
                    </a>
                  )}
                  {result.kt_pdf_url && (
                    <a
                      href={result.kt_pdf_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#d8d4cb] bg-white px-3 py-1.5
                        text-xs font-bold text-[#15191c] transition-colors hover:bg-[#f1efea]"
                    >
                      KT PDF
                      <ExternalLink className="size-3.5 text-[#0f6b4f]" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {status === "done" && response && response.results.length === 0 && (
        <p role="status" className="mt-3 text-sm font-semibold text-[#3b4148]">
          Portalda bu sorgu için prospektüs kaydı bulunamadı.
        </p>
      )}
    </section>
  );
}
