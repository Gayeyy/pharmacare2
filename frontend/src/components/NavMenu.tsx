// Responsive navigasyon:
//   - Masaüstü (>=1024px): solda sabit 248px gezinme sütunu — zemini uygulama
//     zemininin aynısı, sağında 1px çerçeve; üstte marka, ortada beş hedef,
//     altta katalog satırı ve sesli okuma durumu (hesap üst çubukta). Etkin
//     öğe: yumuşak yeşil hap + yeşil ikon; pasif öğe mürekkep metin + gri-yeşil ikon.
//   - Mobil / dar tablet: üst çubukta marka, altta beyaz yüzen sekme barı
//     (yüzen katman olduğu için gölge yalnız burada); ortada yükseltilmiş
//     yeşil yuvarlak "İlaç okut" eylemi, yanlarında Genel bakış /
//     Hatırlatmalar / Etkileşim ve "Sesli" kısayolu (konuşuyorsa durdurur).

import { BellRing, Home, MapPin, Pill, ScanLine, TriangleAlert, Volume2, VolumeX } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useApp } from "../context/AppContext";
import type { ViewId } from "../types";

interface NavItem {
  id: ViewId;
  label: string;
  /** Alt barda kullanılan kısa etiket. */
  short: string;
  icon: LucideIcon;
}

// Yalnız bu dosyadaki Sidebar/BottomBar kullanır; dışa aktarılmaz.
const NAV_ITEMS: NavItem[] = [
  { id: "overview", label: "Genel bakış", short: "Genel bakış", icon: Home },
  { id: "scan", label: "İlaç okut", short: "Okut", icon: ScanLine },
  { id: "calendar", label: "Hatırlatmalar", short: "Hatırlatmalar", icon: BellRing },
  { id: "interactions", label: "Etkileşim kontrolü", short: "Etkileşim", icon: TriangleAlert },
  { id: "pharmacies", label: "Yakındaki eczaneler", short: "Eczane", icon: MapPin },
];

interface SidebarProps {
  view: ViewId;
  onNavigate: (view: ViewId) => void;
  speaking: boolean;
}

export function Sidebar({ view, onNavigate, speaking }: SidebarProps) {
  const { catalogCounts } = useApp();

  return (
    <nav
      aria-label="Ana menü"
      className="fixed inset-y-0 left-0 z-40 hidden w-[248px] flex-col border-r border-line
        bg-canvas px-3 py-4 lg:flex"
    >
      {/* Marka */}
      <div className="flex items-center gap-2.5 px-2 pb-5 pt-1">
        <span
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-white"
        >
          <Pill className="size-5" />
        </span>
        <p className="text-base font-bold tracking-tight text-ink">
          Pharma<span className="text-accent">Care</span>
        </p>
      </div>

      <ul className="flex-1 space-y-1">
        {NAV_ITEMS.map((item) => {
          const active = view === item.id;
          const Icon = item.icon;
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-11 w-full items-center gap-2.5 rounded-[10px] px-3 text-sm
                  font-semibold transition-colors ${
                    active
                      ? "bg-accent-soft text-accent-strong"
                      : "text-body hover:bg-subtle"
                  }`}
              >
                <Icon
                  aria-hidden="true"
                  className={`size-4 shrink-0 ${active ? "text-accent-strong" : "text-muted"}`}
                />
                {item.label}
              </button>
            </li>
          );
        })}
      </ul>

      {/* Alt bilgi: katalog büyüklüğü (sunucu bağlıyken) + sesli okuma durumu */}
      <div className="space-y-1 border-t border-line px-3 pt-3">
        {catalogCounts && (
          <p className="pc-num text-xs text-muted">
            Katalog: {catalogCounts.rich.toLocaleString("tr-TR")} ayrıntılı +{" "}
            {catalogCounts.basic.toLocaleString("tr-TR")} ilaç
          </p>
        )}
        <p className="flex items-center gap-2 text-xs text-muted">
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${speaking ? "animate-pulse bg-accent" : "bg-line-strong"}`}
          />
          {speaking ? "Sesli okuma sürüyor" : "Sesli okuma hazır"}
        </p>
      </div>
    </nav>
  );
}

interface BottomBarProps {
  view: ViewId;
  onNavigate: (view: ViewId) => void;
  /** "Sesli" kısayolu: konuşuyorsa durdurur, değilse listeyi okur. */
  onVoiceShortcut: () => void;
  speaking: boolean;
}

export function BottomBar({ view, onNavigate, onVoiceShortcut, speaking }: BottomBarProps) {
  const flat = [NAV_ITEMS[0], NAV_ITEMS[2]]; // Genel bakış, Hatırlatmalar
  const right = [NAV_ITEMS[3]]; // Etkileşim kontrolü
  const ScanIcon = NAV_ITEMS[1].icon;

  const itemClass = (active: boolean) =>
    `flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5
      text-[11px] font-semibold leading-tight tracking-tight transition-colors ${
        active ? "text-accent-strong" : "text-muted hover:text-accent-strong"
      }`;

  return (
    // Yüzen katman: gölge yalnız burada. Dar ekranda beş sütun; uzun etiketlere
    // ("Genel bakış", "Hatırlatmalar") daha çok yer veren ağırlıklı genişlikler
    // sayesinde 11 px etiketler bitişik değil ve okunabilirlik alt sınırının üstünde.
    <nav
      aria-label="Alt menü"
      className="fixed inset-x-2 bottom-3 z-40 grid grid-cols-[1.3fr_1.45fr_0.8fr_1fr_0.8fr] items-end rounded-xl
        bg-card px-1.5 pb-2 pt-2 shadow-[0_12px_32px_-12px_rgba(21,25,28,0.28)] sm:inset-x-3 sm:grid-cols-5 sm:px-2 lg:hidden"
    >
      {flat.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            aria-current={view === item.id ? "page" : undefined}
            className={itemClass(view === item.id)}
          >
            <Icon aria-hidden="true" className="size-5" />
            <span className="whitespace-nowrap">{item.short}</span>
          </button>
        );
      })}

      {/* Ortada yükseltilmiş yeşil yuvarlak "İlaç okut" eylemi */}
      <button
        type="button"
        onClick={() => onNavigate("scan")}
        aria-current={view === "scan" ? "page" : undefined}
        aria-label="İlaç okut"
        className="-mt-7 flex flex-col items-center gap-1 pb-1"
      >
        <span
          aria-hidden="true"
          className="grid size-16 place-items-center rounded-full bg-accent text-white
            ring-4 ring-canvas"
        >
          <ScanIcon className="size-7" />
        </span>
        <span className="text-[11px] font-bold leading-tight tracking-tight text-accent-strong">
          Okut
        </span>
      </button>

      {right.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            aria-current={view === item.id ? "page" : undefined}
            className={itemClass(view === item.id)}
          >
            <Icon aria-hidden="true" className="size-5" />
            <span className="whitespace-nowrap">{item.short}</span>
          </button>
        );
      })}

      {/* Sesli okuma kısayolu (konuşuyorsa durdurur, değilse listeyi okur) */}
      <button
        type="button"
        onClick={onVoiceShortcut}
        className={itemClass(false)}
        aria-label={speaking ? "Sesli okumayı durdur" : "İlaç listesini sesli oku"}
      >
        {speaking ? (
          <VolumeX aria-hidden="true" className="size-5" />
        ) : (
          <Volume2 aria-hidden="true" className="size-5" />
        )}
        <span className="whitespace-nowrap">{speaking ? "Durdur" : "Sesli"}</span>
      </button>
    </nav>
  );
}
