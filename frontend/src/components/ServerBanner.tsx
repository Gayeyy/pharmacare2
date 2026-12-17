// Sunucu bağlı değil bandı — GET /health başarısız olduğunda tüm sayfaların
// üstünde açıklayıcı bilgi gösterir. Uydurma veri göstermek yerine uygulama
// durumu burada net biçimde bildirilir; kullanıcı yeniden deneyebilir.
// Sunucu bağlıyken bu bant çıkmaz; katalog büyüklüğü sol sütunun alt
// bilgi satırında sessizce görünür (NavMenu).

import { RefreshCw, ServerOff } from "lucide-react";
import { useApp } from "../context/AppContext";

export default function ServerBanner() {
  const { serverStatus, refreshServer } = useApp();

  if (serverStatus !== "offline") return null;

  return (
    <div
      role="alert"
      className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-danger/30
        bg-danger-soft p-4 text-danger"
    >
      <ServerOff className="size-6 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">Veri sunucusu bağlı değil</p>
        <p className="mt-0.5 text-sm text-body">
          İlaç kataloğu, etkileşim kontrolü, tarama ve eczane bilgileri sunucudan gelir.
          Sunucu yeniden açıldığında aşağıdaki düğmeyle bağlantıyı yenileyebilirsiniz.
        </p>
      </div>
      <button
        type="button"
        onClick={refreshServer}
        className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-[10px] bg-danger px-4
          py-2 text-sm font-semibold text-white transition-colors hover:bg-danger/85"
      >
        <RefreshCw className="size-4" aria-hidden="true" />
        Yeniden dene
      </button>
    </div>
  );
}
