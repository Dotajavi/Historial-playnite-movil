import { useEffect, useRef, useState } from "react";
import {
  Check,
  Clock,
  FlaskConical,
  Gamepad2,
  Infinity as InfinityIcon,
  Library,
  Pause,
  Play,
  Trophy,
  XCircle,
} from "lucide-react";
import type { CreditShot, Game, GameListItem } from "../server/acciones.ts";
import { STATUSES } from "../server/comun.ts";

export type { CreditShot, Game, GameListItem };

// Caché por pestañas: 5 min sin repedir y 15 min guardada en memoria, así
// volver a una pestaña muestra lo que había al instante (y refresca detrás
// si caducó) en vez de esperar con la pantalla en «Cargando…». Las búsquedas
// guardan menos tiempo: cada término tecleado dejaba su tanda en memoria.
export const TAB_CACHE = { staleTime: 5 * 60 * 1000, gcTime: 15 * 60 * 1000 } as const;
export const SEARCH_CACHE = { staleTime: 5 * 60 * 1000, gcTime: 10 * 60 * 1000 } as const;

export type Status = (typeof STATUSES)[number];
export type View = "portada" | "registro" | "biblioteca" | "historial";
export type Invalidate = (keys?: (string | (string | number)[])[]) => void;

export const STATUS_META: Record<Status, { label: string; color: string; icon: typeof Play }> = {
  jugando: { label: "Jugando", color: "#38bdf8", icon: Play },
  pausado: { label: "Pausado", color: "#f472b6", icon: Pause },
  jugado: { label: "Jugado", color: "#f59e0b", icon: Gamepad2 },
  demos: { label: "Demos", color: "#2dd4bf", icon: FlaskConical },
  completado: { label: "Completado", color: "#66cc33", icon: Check },
  cien: { label: "100 %", color: "#c6f24e", icon: Trophy },
  abandonado: { label: "Abandonado", color: "#f87171", icon: XCircle },
  sin_fin: { label: "Sin fin", color: "#c084fc", icon: InfinityIcon },
  biblioteca: { label: "Biblioteca", color: "#a8a29e", icon: Library },
};
export const STATUS_ORDER: Status[] = ["jugando", "pausado", "jugado", "demos", "completado", "cien", "sin_fin", "abandonado", "biblioteca"];
// La biblioteca sin jugar vive en su propia pestaña: no inunda el registro.
export const REGISTRO_ORDER: Status[] = STATUS_ORDER.filter((s) => s !== "biblioteca");

export function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
}
export function fmtDateTime(iso: string | number): string {
  return new Date(iso).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
// Hora de la sesión en Europe/Madrid, la misma en portada e historial para
// que ambas coincidan en cuál fue la última sesión y a qué hora.
export function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
}
export function fmtMinutes(m: number): string {
  // Desde una hora, «1 h 30 min» redondeando el total (nunca «1 h 60 min»);
  // por debajo, minutos con un decimal si lo hay («8,4 min»).
  if (m >= 59.95) {
    const total = Math.round(m);
    const h = Math.floor(total / 60);
    const rest = total % 60;
    return rest > 0 ? `${h} h ${rest} min` : `${h} h`;
  }
  return `${String(Math.round(m * 10) / 10).replace(".", ",")} min`;
}
// Duración compacta para las etiquetas de las barras semanales: minutos con
// un decimal por debajo de la hora («8,4 min», «0 min») y horas con minutos
// a partir de ahí («1 h 30 min»).
export function fmtMinutesShort(m: number): string {
  if (m >= 59.95) return `${(Math.round((m / 60) * 10) / 10).toString().replace(".", ",")} h`;
  return fmtMinutes(m);
}
// «jue 25 dic» para etiquetar días y periodos de la portada.
export function fmtDayShort(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  const weekday = d.toLocaleDateString("es-ES", { weekday: "short" }).replace(".", "");
  const rest = d.toLocaleDateString("es-ES", { day: "numeric", month: "short" }).replace(".", "");
  return `${weekday} ${rest}`;
}
// «19–25 dic» si el periodo cae en un mes; si no, «28 dic – 3 ene».
export function fmtRange(startIso: string, endIso: string): string {
  const start = new Date(`${startIso.slice(0, 10)}T00:00:00`);
  const end = new Date(`${endIso.slice(0, 10)}T00:00:00`);
  const endLabel = end.toLocaleDateString("es-ES", { day: "numeric", month: "short" }).replace(".", "");
  if (start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth()) {
    return `${start.getDate()}–${endLabel}`;
  }
  const startLabel = start.toLocaleDateString("es-ES", { day: "numeric", month: "short" }).replace(".", "");
  return `${startLabel} – ${endLabel}`;
}
// Duración de la última sesión de una entrada del historial, en su propia
// línea para que se lea de un vistazo en móvil. Sin sesión real conocida se
// dice «sin dato»: nunca se inventa una duración.
export function LastSessionDuration({ minutes }: { minutes: number | null }) {
  return (
    <span className={`mt-1 flex items-center gap-1.5 whitespace-nowrap text-sm ${minutes !== null ? "font-black text-[var(--text)]" : "text-[var(--dim)]"}`}>
      <Clock size={14} className="shrink-0" />
      Última sesión: {minutes !== null ? fmtMinutes(minutes) : "sin dato"}
    </span>
  );
}
export function fmtHours(h: number): string {
  return `${Number.isInteger(h) ? h : (Math.round(h * 10) / 10).toString().replace(".", ",")} h`;
}
export function fmtCount(n: number): string {
  return n.toLocaleString("es-ES");
}
// «2026-12-25T14:36:47+01:00» -> «25 dic 2026, 14:36» tal como viene en el
// fichero de Playnite, sin convertir zonas.
export function fmtGeneratedAt(iso: string | null): string {
  if (!iso) return "—";
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return iso;
  return `${fmtDate(`${m[1]}-${m[2]}-${m[3]}`)}, ${m[4]}:${m[5]}`;
}
// La ficha exacta si se conoce; si no, la búsqueda del título en Metacritic.
export function enlaceMetacritic(g: { title: string; metacriticUrl: string | null }): string {
  return g.metacriticUrl ?? `https://www.metacritic.com/search/${encodeURIComponent(g.title.replace(/\//g, " "))}/?category=13`;
}
function metaColor(score: number): string {
  return score >= 75 ? "#66cc33" : score >= 50 ? "#ffcc33" : "#ff0000";
}

export function MetaBadge({ score, url, size = "md" }: { score: number | null; url: string | null; size?: "md" | "lg" }) {
  if (score === null && !url) return null;
  const box = (
    <span
      className={`inline-flex items-center justify-center rounded-md font-mono font-bold text-black ${
        size === "lg" ? "h-11 w-11 text-lg" : "h-8 w-8 text-sm"
      }`}
      style={{ background: score === null ? "#9ca3af" : metaColor(score) }}
      title="Nota de Metacritic"
    >
      {score ?? "—"}
    </span>
  );
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" aria-label={`Ver en Metacritic (nota ${score ?? "sin nota"})`} onClick={(e) => e.stopPropagation()}>
      {box}
    </a>
  ) : (
    box
  );
}

export function Cover({
  game, className, smallPlaceholder = false, priority = false,
}: {
  game: { title: string; coverUrl: string | null };
  className?: string;
  smallPlaceholder?: boolean;
  // Solo la carátula que se está mirando (ficha abierta, última sesión de la
  // portada) carga al momento. Las de las listas esperan a estar cerca de la
  // pantalla (IntersectionObserver con 240 px de margen): el loading="lazy"
  // del navegador descargaba igualmente las 24 carátulas del registro y las
  // 20 del historial aunque estuvieran muy por debajo del pliegue.
  priority?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(priority);
  useEffect(() => {
    if (priority || near || !game.coverUrl) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "240px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [priority, near, game.coverUrl]);

  if (!game.coverUrl) {
    return (
      <span
        className={`relative flex items-center justify-center overflow-hidden bg-[var(--surface2)] ${className ?? ""}`}
        aria-label={`Sin carátula: ${game.title}`}
      >
        <span
          className={`max-w-full break-words text-center font-black uppercase leading-tight text-[var(--dim)] ${
            smallPlaceholder ? "px-0.5 text-[8px]" : "px-2"
          }`}
        >
          {game.title}
        </span>
      </span>
    );
  }
  return (
    <span ref={ref} className={`relative block overflow-hidden ${className ?? ""}`}>
      {near && (
        <img
          src={game.coverUrl}
          alt={`Carátula de ${game.title}`}
          className="absolute inset-0 h-full w-full object-contain object-center"
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "low"}
          decoding="async"
          width={192}
          height={256}
        />
      )}
    </span>
  );
}

export interface FormState {
  title: string;
  status: Status;
  hours: string;
  personalScore: string;
  platform: string;
  genres: string;
  notes: string;
  startedAt: string;
  finishedAt: string;
  lastPlayedAt: string;
  metacriticScore: string;
  metacriticUrl: string;
}
export const emptyForm: FormState = {
  title: "", status: "jugando", hours: "0", personalScore: "", platform: "", genres: "",
  notes: "", startedAt: "", finishedAt: "", lastPlayedAt: "", metacriticScore: "", metacriticUrl: "",
};
export function formFromGame(g: Game): FormState {
  return {
    title: g.title, status: g.status, hours: String(g.hours),
    personalScore: g.personalScore === null ? "" : String(g.personalScore),
    platform: g.platform, genres: g.genres, notes: g.notes,
    startedAt: g.startedAt ?? "", finishedAt: g.finishedAt ?? "", lastPlayedAt: g.lastPlayedAt ?? "",
    metacriticScore: g.metacriticScore === null ? "" : String(g.metacriticScore),
    metacriticUrl: g.metacriticUrl ?? "",
  };
}
export function formPayload(f: FormState) {
  return {
    title: f.title.trim(),
    status: f.status,
    hours: Number(f.hours.replace(",", ".")) || 0,
    personalScore: f.personalScore === "" ? null : Number(f.personalScore.replace(",", ".")),
    platform: f.platform.trim(),
    genres: f.genres.trim(),
    notes: f.notes,
    startedAt: f.startedAt || null,
    finishedAt: f.finishedAt || null,
    lastPlayedAt: f.lastPlayedAt || null,
    metacriticScore: f.metacriticScore === "" ? null : Number(f.metacriticScore),
    metacriticUrl: f.metacriticUrl.trim() || null,
  };
}

export const inputCls =
  "w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";
export const labelCls = "mb-1 block text-xs font-bold uppercase tracking-wide text-[var(--dim)]";

export function eventText(kind: string, detail: string): string {
  switch (kind) {
    case "added": return detail ? `añadido (${detail})` : "añadido al registro";
    case "status": return `→ ${STATUS_META[detail as Status]?.label ?? detail}`;
    case "session": return `sesión de ${detail}`;
    case "playtime": return `tiempo de juego editado: ${detail}`;
    case "hours": return `horas actualizadas a ${detail} h`;
    case "credits": return detail ? `captura de créditos: ${detail}` : "captura de créditos guardada";
    case "cover": return detail || "carátula actualizada";
    case "deleted": return "eliminado del registro";
    case "import": return detail;
    case "cleanup": return detail;
    default: return detail;
  }
}
