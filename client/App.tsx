import { Suspense, lazy, memo, useCallback, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  CalendarDays,
  Camera,
  Clock,
  Gamepad2,
  History,
  Library,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { api, type Respuesta } from "./api";
import {
  Cover,
  LastSessionDuration,
  MetaBadge,
  REGISTRO_ORDER,
  SEARCH_CACHE,
  STATUS_META,
  TAB_CACHE,
  eventText,
  fmtCount,
  fmtDate,
  fmtDateTime,
  fmtDayShort,
  fmtGeneratedAt,
  fmtHours,
  fmtMinutes,
  fmtMinutesShort,
  fmtRange,
  fmtTime,
  formPayload,
  inputCls,
  type FormState,
  type GameListItem,
  type Status,
  type View,
} from "./shared";

// Solo la tanda visible: en móvil se ven unas 4 tarjetas del registro (la
// cabecera, Playnite y los filtros ocupan la primera pantalla) y unas 6
// filas de biblioteca. «Mostrar más» añade la siguiente tanda sin repedir.
// Antes: 24 tarjetas con 24 carátulas y 48 filas de biblioteca de golpe.
const REGISTRO_PAGE = 12;
const BIBLIOTECA_PAGE = 24;

// Código de pestañas y fichas no iniciales, diferido con React.lazy: el
// arranque solo parsea y ejecuta portada + navegación. Se adelanta la carga
// al tocar el botón que lo va a abrir (pointerdown), igual que las peticiones.
const GameDetail = lazy(() => import("./detail").then((m) => ({ default: m.GameDetail })));
const AddGameSheet = lazy(() => import("./detail").then((m) => ({ default: m.AddGameSheet })));
const LoadingSheet = lazy(() => import("./detail").then((m) => ({ default: m.LoadingSheet })));
const preloadDetail = () => { void import("./detail"); };

// La búsqueda espera a que dejes de teclear: antes cada tecla pedía una
// página nueva al servidor.
function useDebounced(value: string, ms = 300): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

type Summary = Respuesta<"getSummary">;

// index.html dispara getSummary en el <head>, en paralelo a la descarga y el
// parseo del JS: la primera petición ya no espera en serie a que React
// arranque. Aquí se consume esa promesa una sola vez; si falló o caducó, se
// pide por el cliente normal (con su refresco de sesión si hiciera falta).
async function loadSummary(): Promise<Summary> {
  const w = window as unknown as {
    __registroSummaryPrefetch?: { startedAt: number; promise: Promise<Summary> };
  };
  const prefetch = w.__registroSummaryPrefetch;
  if (prefetch) {
    delete w.__registroSummaryPrefetch;
    if (Date.now() - prefetch.startedAt < 60_000) {
      try {
        return await prefetch.promise;
      } catch {
        // Se reintenta por el cliente normal de acciones.
      }
    }
  }
  return api.getSummary({});
}

// Tarjeta del registro y fila de biblioteca memoizadas: teclear en el
// buscador o cambiar cualquier estado de la página ya no repinta las decenas
// de filas cargadas (antes la lista entera se volvía a renderizar por tecla).
// content-visibility deja que el navegador se salte el pintado de lo que está
// fuera de pantalla aunque haya muchas tandas cargadas.
const GameCard = memo(function GameCard({
  game, onOpen,
}: {
  game: GameListItem;
  onOpen: (id: number) => void;
}) {
  const meta = STATUS_META[game.status];
  const Icon = meta.icon;
  return (
    <li className="[content-visibility:auto] [contain-intrinsic-size:auto_340px]">
      <button
        type="button"
        onClick={() => onOpen(game.id)}
        aria-label={`Abrir ${game.title}, ${meta.label}, ${fmtHours(game.hours)}`}
        className="block w-full text-left"
      >
        <span className="relative block overflow-hidden rounded-2xl border border-[var(--border)]">
          <Cover game={game} className="aspect-[3/4] w-full bg-[var(--surface2)] object-contain object-center" />
          <span className="absolute left-2 top-2">
            <MetaBadge score={game.metacriticScore} url={null} />
          </span>
          {game.personalScore !== null && (
            <span className="absolute right-2 top-2 rounded-md bg-black/75 px-2 py-1 font-mono text-sm font-bold text-white" title="Mi nota">
              {String(game.personalScore).replace(".", ",")}
            </span>
          )}
          <span
            className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-black text-black"
            style={{ background: meta.color }}
          >
            <Icon size={12} /> {meta.label}
          </span>
          {game.creditCount > 0 && (
            <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-xs font-bold text-white" title="Capturas de créditos">
              <Camera size={12} /> {game.creditCount}
            </span>
          )}
        </span>
        <span className="mt-2 block font-black leading-tight">{game.title}</span>
        <span className="mt-0.5 flex items-center gap-2 text-sm text-[var(--dim)]">
          <span className="inline-flex items-center gap-1 font-mono"><Clock size={13} /> {fmtHours(game.hours)}</span>
          {game.platform && <span>{game.platform}</span>}
        </span>
      </button>
    </li>
  );
});

const BibliotecaRow = memo(function BibliotecaRow({
  game, onOpen,
}: {
  game: GameListItem;
  onOpen: (id: number) => void;
}) {
  return (
    <li className="[content-visibility:auto] [contain-intrinsic-size:auto_85px]">
      <button
        type="button"
        onClick={() => onOpen(game.id)}
        className="flex w-full items-center gap-3 py-2.5 text-left"
        aria-label={`Abrir ${game.title}, en biblioteca${game.platform ? `, ${game.platform}` : ""}`}
      >
        <Cover game={game} smallPlaceholder className="aspect-[3/4] w-12 shrink-0 rounded-lg bg-[var(--surface2)]" />
        <span className="min-w-0 flex-1">
          <span className="block font-bold leading-tight">{game.title}</span>
          <span className="text-sm text-[var(--dim)]">
            {game.platform || "Sin fuente"}{game.hours > 0 ? ` · ${fmtHours(game.hours)}` : ""}
          </span>
        </span>
        <span
          className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-black text-black"
          style={{ background: STATUS_META.biblioteca.color }}
        >
          <Library size={12} /> Biblioteca
        </span>
      </button>
    </li>
  );
});

// Portada visual aprobada: última sesión registrada, resumen del último día
// con actividad, semana por días tipo GameActivity (barras como los pasos) y
// cifras principales etiquetadas con su periodo. Solo actividad real de
// Playnite: un día sin sesiones va a cero y las horas totales se etiquetan
// como acumulado histórico, nunca se reparten por días.
const PERIODO_TEXTO = { historico: "Histórico", anio: "Último año", mes: "Último mes", semana: "Última semana" } as const;
type PeriodoElegido = keyof typeof PERIODO_TEXTO;
const GUARDA_PERIODO = "registro-periodo";
function periodoGuardado(): PeriodoElegido {
  try {
    const p = localStorage.getItem(GUARDA_PERIODO) ?? "";
    return Object.hasOwn(PERIODO_TEXTO, p) ? (p as PeriodoElegido) : "historico";
  } catch { return "historico"; }
}

type PortadaStats = {
  totalHours: number;
  registroHours: number;
  bibliotecaHours: number;
  registro: number;
  biblioteca: number;
  playing: number;
  paused: number;
  beaten: number;
};

function Portada({
  data, loading, stats, playniteCheckedAt, updatingPlaynite, onUpdatePlaynite, onOpenGame, onOpenBiblioteca,
}: {
  data: Summary["portada"] | null;
  loading: boolean;
  stats: PortadaStats;
  playniteCheckedAt: number | null;
  updatingPlaynite: boolean;
  onUpdatePlaynite: () => void;
  onOpenGame: (id: number) => void;
  onOpenBiblioteca: () => void;
}) {
  const maxWeek = Math.max(1, ...(data?.week.map((d) => d.minutes) ?? [1]));
  const maxLastDay = Math.max(1, ...(data?.lastDay?.games.map((g) => g.minutes) ?? [1]));
  const week = data?.weekSummary ?? null;
  const lastDay = data?.lastDay ?? null;

  const [periodo, setPeriodo] = useState(periodoGuardado);
  const elegirPeriodo = (p: PeriodoElegido) => {
    setPeriodo(p);
    try { localStorage.setItem(GUARDA_PERIODO, p); } catch { /* sin guardar: vuelve a histórico */ }
  };
  const parcial = periodo === "historico" ? null : data?.periodos?.[periodo];
  const primera = data?.firstSessionDate;

  const cifras: { periodo: string; valor: string; detalle: string; elegible?: boolean }[] = [
    {
      periodo: lastDay ? `Último día · ${fmtDayShort(lastDay.date)}` : "Último día con juego",
      valor: lastDay ? fmtMinutes(lastDay.minutes) : "—",
      detalle: lastDay
        ? `${lastDay.games.length} ${lastDay.games.length === 1 ? "juego" : "juegos"} · ${lastDay.sessions} ${lastDay.sessions === 1 ? "sesión" : "sesiones"}`
        : "Sin sesiones importadas",
    },
    {
      periodo: week ? `Últimos 7 días · ${fmtRange(week.startDate, week.endDate)}` : "Últimos 7 días",
      valor: week ? fmtMinutes(week.minutes) : "—",
      detalle: week
        ? `${week.activeDays} ${week.activeDays === 1 ? "día" : "días"} con juego · ${week.games} ${week.games === 1 ? "juego" : "juegos"}`
        : "Sin sesiones importadas",
    },
    {
      periodo: "Horas totales",
      elegible: true,
      valor: periodo === "historico" ? fmtHours(Math.round(stats.totalHours * 10) / 10) : parcial ? fmtMinutes(parcial.minutes) : "—",
      detalle: periodo !== "historico"
        ? parcial
          ? `${fmtCount(parcial.games)} ${parcial.games === 1 ? "juego" : "juegos"} · ${fmtCount(parcial.sessions)} ${parcial.sessions === 1 ? "sesión" : "sesiones"}${primera && primera > parcial.startDate ? `. Hay sesiones con fecha desde el ${fmtDate(primera)}` : ""}`
          : "Sin sesiones importadas"
        : `Todos los juegos: ${fmtHours(Math.round(stats.registroHours * 10) / 10)} en el registro y ${fmtHours(Math.round(stats.bibliotecaHours * 10) / 10)} en biblioteca`,
    },
    {
      periodo: "Pasados · total",
      valor: fmtCount(stats.beaten),
      detalle: `Completados y al 100 % · ${fmtCount(stats.registro)} en el registro ahora`,
    },
  ];

  return (
    <section aria-label="Portada" className="mt-5">
      {loading && !data && <p className="py-10 text-center text-[var(--dim)]">Cargando tu actividad…</p>}

      {!loading && data && !data.lastSession && (
        <div className="rounded-3xl bg-[var(--surface)] px-5 py-8 text-center">
          <Gamepad2 size={36} className="mx-auto text-[var(--dim)]" />
          <h2 className="mt-3 text-xl font-black">Todavía no hay sesiones registradas</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">
            Cuando Playnite importe actividad, aquí verás tu última sesión, el último día con juego y la
            semana por días. Sin sesiones no se inventa actividad.
          </p>
          <button
            type="button"
            onClick={onUpdatePlaynite}
            disabled={updatingPlaynite}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2.5 font-black text-[var(--on-accent)] disabled:opacity-50"
          >
            <RefreshCw size={15} /> {updatingPlaynite ? "Actualizando…" : "Actualizar ahora"}
          </button>
        </div>
      )}

      {data?.lastSession && (
        <>
          {/* Última sesión registrada */}
          <button
            type="button"
            onClick={() => onOpenGame(data.lastSession!.gameId)}
            aria-label={`Última sesión registrada: ${data.lastSession.title}, ${fmtDate(data.lastSession.localDate)} a las ${fmtTime(data.lastSession.sessionAt)}, ${fmtMinutes(data.lastSession.minutes)}. Abrir ficha`}
            className="flex w-full items-stretch gap-4 rounded-3xl bg-[var(--text)] p-4 text-left text-[var(--bg)] sm:gap-5 sm:p-5"
          >
            <Cover
              game={data.lastSession}
              smallPlaceholder
              priority
              className="aspect-[3/4] w-24 shrink-0 self-center rounded-2xl bg-[var(--surface2)] object-contain object-center sm:w-32"
            />
            <span className="flex min-w-0 flex-1 flex-col justify-center">
              <span className="text-[11px] font-black uppercase tracking-widest opacity-70">
                Última sesión registrada
              </span>
              <span className="mt-1 line-clamp-3 text-[22px] font-black leading-tight sm:line-clamp-2 sm:text-3xl">
                {data.lastSession.title}
              </span>
              <span className="mt-1.5 text-sm font-semibold opacity-80">
                {fmtDayShort(data.lastSession.localDate)} · {fmtTime(data.lastSession.sessionAt)}
              </span>
              <span className="mt-3 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-1.5 font-mono text-base font-black text-[var(--on-accent)]">
                  <Clock size={16} /> {fmtMinutes(data.lastSession.minutes)}
                </span>
                <span
                  className="inline-flex items-center gap-1.5 rounded-full border border-current px-3 py-1.5 text-xs font-black uppercase tracking-wide opacity-90"
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ background: STATUS_META[data.lastSession.status].color }}
                  />
                  {STATUS_META[data.lastSession.status].label}
                </span>
              </span>
            </span>
          </button>

          {/* Cifras principales, cada una con su periodo */}
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {cifras.map((c) => (
              <div key={c.periodo} className="rounded-2xl bg-[var(--surface)] px-4 py-3.5">
                <p className="text-[11px] font-black uppercase tracking-wide text-[var(--dim)]">{c.periodo}</p>
                {c.elegible && (
                  <select
                    aria-label="Periodo de las horas totales"
                    value={periodo}
                    onChange={(e) => elegirPeriodo(e.target.value as PeriodoElegido)}
                    className="my-1.5 block w-full rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2 py-2 text-sm font-bold text-[var(--text)]"
                  >
                    {Object.entries(PERIODO_TEXTO).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                )}
                <p className="mt-1 whitespace-nowrap font-mono text-xl font-bold leading-none sm:text-3xl">{c.valor}</p>
                <p className="mt-1.5 text-xs font-semibold leading-snug text-[var(--dim)]">{c.detalle}</p>
              </div>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap gap-2" aria-label="Estado ahora">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-3 py-1.5 text-sm font-bold">
              <span className="h-2 w-2 rounded-full" style={{ background: STATUS_META.jugando.color }} />
              Jugando ahora: {stats.playing}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-3 py-1.5 text-sm font-bold">
              <span className="h-2 w-2 rounded-full" style={{ background: STATUS_META.pausado.color }} />
              Pausados: {stats.paused}
            </span>
            <button
              type="button"
              onClick={onOpenBiblioteca}
              aria-label={`Ir a la biblioteca: ${stats.biblioteca} juegos sin jugar`}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-3 py-1.5 text-sm font-bold"
            >
              <span className="h-2 w-2 rounded-full" style={{ background: STATUS_META.biblioteca.color }} />
              En biblioteca: {fmtCount(stats.biblioteca)}
            </button>
          </div>

          {/* Semana por días, barras tipo pasos */}
          {data.week.length > 0 && week && (
            <div className="mt-7 rounded-3xl bg-[var(--surface)] px-4 pb-4 pt-4 sm:px-5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3 className="flex items-center gap-2 text-base font-black">
                  <BarChart3 size={18} /> Semana por días
                </h3>
                <p className="text-sm font-semibold text-[var(--dim)]">
                  {fmtRange(week.startDate, week.endDate)} · {fmtMinutes(week.minutes)} en total
                </p>
              </div>
              <div
                className="mt-4 flex items-end gap-1.5 sm:gap-2.5"
                role="img"
                aria-label={`Tiempo jugado por día, últimos 7 días hasta el ${fmtDate(week.endDate)}: ${data.week
                  .map((d) => `${fmtDayShort(d.date)} ${d.minutes > 0 ? fmtMinutes(d.minutes) : "0 min"}`)
                  .join(", ")}`}
              >
                {data.week.map((d) => {
                  const isLastDay = lastDay !== null && d.date === lastDay.date;
                  return (
                    <div key={d.date} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                      <span
                        className={`whitespace-nowrap font-mono text-[11px] font-bold sm:text-xs ${
                          d.minutes > 0 ? "" : "text-[var(--dim)]"
                        }`}
                      >
                        {d.minutes > 0 ? fmtMinutesShort(d.minutes) : "0 min"}
                      </span>
                      <div className="mx-auto flex h-32 w-full max-w-11 items-end rounded-full bg-[var(--surface2)] sm:h-40 sm:max-w-14">
                        {d.minutes > 0 && (
                          <div
                            className={`w-full rounded-full bg-[var(--accent)] ${isLastDay ? "ring-2 ring-[var(--text)] ring-inset" : ""}`}
                            style={{ height: `${Math.max(7, (d.minutes / maxWeek) * 100)}%` }}
                          />
                        )}
                      </div>
                      <span
                        className={`text-[11px] font-black uppercase ${
                          isLastDay ? "" : "text-[var(--dim)]"
                        }`}
                      >
                        {new Date(`${d.date}T00:00:00`)
                          .toLocaleDateString("es-ES", { weekday: "short" })
                          .replace(".", "")}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--dim)]">
                        {d.date.slice(8, 10)}/{d.date.slice(5, 7)}
                      </span>
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 text-xs font-semibold text-[var(--dim)]">
                Barras por minutos jugados cada día; el día enmarcado es el último con juego y los días sin
                sesiones van a 0 min.
              </p>
            </div>
          )}

          {/* Resumen del último día con actividad */}
          {lastDay && (
            <>
              <h3 className="mt-7 flex flex-wrap items-center gap-x-2 gap-y-1 text-base font-black">
                <CalendarDays size={18} />
                Último día con juego: {fmtDayShort(lastDay.date)}
                <span className="font-mono text-sm font-bold text-[var(--dim)]">
                  {fmtMinutes(lastDay.minutes)} · {lastDay.games.length}{" "}
                  {lastDay.games.length === 1 ? "juego" : "juegos"} · {lastDay.sessions}{" "}
                  {lastDay.sessions === 1 ? "sesión" : "sesiones"}
                </span>
              </h3>
              <ul className="mt-2 divide-y divide-[var(--border)] rounded-3xl bg-[var(--surface)] px-4">
                {lastDay.games.map((g) => (
                  <li key={g.gameId}>
                    <button
                      type="button"
                      onClick={() => onOpenGame(g.gameId)}
                      aria-label={`Abrir ${g.title}: ${fmtMinutes(g.minutes)} ese día`}
                      className="flex w-full items-center gap-3 py-3 text-left"
                    >
                      <Cover
                        game={g}
                        smallPlaceholder
                        className="aspect-[3/4] w-10 shrink-0 rounded-md bg-[var(--surface2)] object-contain object-center"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-bold">{g.title}</span>
                        <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-[var(--surface2)]">
                          <span
                            className="block h-full rounded-full bg-[var(--accent)]"
                            style={{ width: `${Math.max(4, (g.minutes / maxLastDay) * 100)}%` }}
                          />
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block font-mono text-sm font-black">{fmtMinutes(g.minutes)}</span>
                        {g.sessions > 1 && (
                          <span className="block text-xs font-semibold text-[var(--dim)]">
                            {g.sessions} sesiones
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {/* Alcance de los datos y actualización */}
          <div className="mt-7 flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-[var(--surface)] px-4 py-3.5">
            <p className="min-w-0 max-w-xl text-xs font-semibold leading-relaxed text-[var(--dim)]">
              Actividad diaria solo de sesiones reales de Playnite: {fmtCount(data.countedSessions)}{" "}
              {data.countedSessions === 1 ? "sesión importada" : "sesiones importadas"}
              {data.firstSessionDate ? ` desde el ${fmtDate(data.firstSessionDate)}` : ""} (
              {fmtMinutes(data.importedMinutes)}). El desglose por días anterior no existe en el registro y
              las horas totales son el acumulado histórico, no un periodo.
              {playniteCheckedAt ? ` Última revisión: ${fmtDateTime(playniteCheckedAt)}.` : ""}
            </p>
            <button
              type="button"
              onClick={onUpdatePlaynite}
              disabled={updatingPlaynite}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2.5 font-black text-[var(--on-accent)] disabled:opacity-50"
            >
              <RefreshCw size={15} /> {updatingPlaynite ? "Actualizando…" : "Actualizar ahora"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>("portada");
  const [filter, setFilter] = useState<Status | "todos">("todos");
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounced(query.trim());
  const [sort, setSort] = useState<"reciente" | "horas" | "nota" | "titulo">("reciente");
  const [bibQuery, setBibQuery] = useState("");
  const debouncedBibQuery = useDebounced(bibQuery.trim());
  const [bibSort, setBibSort] = useState<"titulo" | "fuente" | "horas">("titulo");
  const [adding, setAdding] = useState(false);
  const [recienAnadido, setRecienAnadido] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  // Movimientos del historial pintados de inicio (actividad y ediciones por
  // separado): antes se pintaban los 80 de golpe con sus tarjetas.
  const [historyShown, setHistoryShown] = useState(15);

  // Carga inicial ligera: la portada es la principal y pide una sola cosa,
  // el resumen (con el estado de Playnite y la actividad de la portada
  // dentro). Antes eran dos peticiones y cada una pagaba la latencia móvil.
  // registro, biblioteca e historial se piden al entrar en
  // cada pestaña —o al tocar su botón, que adelanta la petición— y quedan
  // en caché al volver. La biblioteca no se precarga: al abrirla se consulta
  // la base de datos y solo viaja la tanda visible.
  const summaryQ = useQuery({
    queryKey: ["summary"],
    queryFn: loadSummary,
    ...TAB_CACHE,
  });
  // Tandas con offset: «Mostrar más» añade la siguiente sin repedir ni
  // volver a pintar las fichas (y carátulas) ya cargadas.
  const registroQ = useInfiniteQuery({
    queryKey: ["games-page", "registro", filter, debouncedQuery, sort],
    queryFn: ({ pageParam }) =>
      api.listGamesPage({ scope: "registro", status: filter, query: debouncedQuery, sort, limit: REGISTRO_PAGE, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((n, page) => n + page.games.length, 0);
      return loaded < lastPage.total ? loaded : undefined;
    },
    enabled: view === "registro",
    ...SEARCH_CACHE,
    placeholderData: keepPreviousData,
  });
  const bibliotecaQ = useInfiniteQuery({
    queryKey: ["games-page", "biblioteca", debouncedBibQuery, bibSort],
    queryFn: ({ pageParam }) =>
      api.listGamesPage({ scope: "biblioteca", status: "todos", query: debouncedBibQuery, sort: bibSort, limit: BIBLIOTECA_PAGE, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((n, page) => n + page.games.length, 0);
      return loaded < lastPage.total ? loaded : undefined;
    },
    enabled: view === "biblioteca",
    ...SEARCH_CACHE,
    placeholderData: keepPreviousData,
  });
  const historyQ = useQuery({
    queryKey: ["history"],
    queryFn: () => api.listHistory({}),
    enabled: view === "historial",
    ...TAB_CACHE,
  });
  // Al tocar el botón de una pestaña se adelanta su petición; si ya está en
  // caché fresca no se pide nada. La primera carga no paga las demás.
  const prefetchView = (v: View) => {
    if (v === "historial") {
      void queryClient.prefetchQuery({ queryKey: ["history"], queryFn: () => api.listHistory({}), ...TAB_CACHE });
    } else if (v === "registro") {
      void queryClient.prefetchInfiniteQuery({
        queryKey: ["games-page", "registro", filter, debouncedQuery, sort],
        queryFn: ({ pageParam }) =>
          api.listGamesPage({ scope: "registro", status: filter, query: debouncedQuery, sort, limit: REGISTRO_PAGE, offset: pageParam }),
        initialPageParam: 0,
        ...SEARCH_CACHE,
      });
    } else if (v === "biblioteca") {
      void queryClient.prefetchInfiniteQuery({
        queryKey: ["games-page", "biblioteca", debouncedBibQuery, bibSort],
        queryFn: ({ pageParam }) =>
          api.listGamesPage({ scope: "biblioteca", status: "todos", query: debouncedBibQuery, sort: bibSort, limit: BIBLIOTECA_PAGE, offset: pageParam }),
        initialPageParam: 0,
        ...SEARCH_CACHE,
      });
    }
  };

  // Invalidación acotada: editar una ficha ya no tira la caché de todas las
  // pestañas ni refetcha todas las fichas y capturas abiertas. Por defecto se
  // refresca lo que un cambio de juego afecta (resumen con portada, listas e
  // historial); la ficha y sus capturas se invalidan por su id.
  const invalidate = useCallback(
    (keys: (string | (string | number)[])[] = ["summary", "games-page", "history"]) => {
      for (const key of keys) {
        void queryClient.invalidateQueries({ queryKey: Array.isArray(key) ? key : [key] });
      }
    },
    [queryClient],
  );
  const openGame = useCallback((id: number) => { preloadDetail(); setSelectedId(id); }, []);

  const visible = useMemo(
    () => registroQ.data?.pages.flatMap((page) => page.games) ?? [],
    [registroQ.data],
  );
  const visibleTotal = registroQ.data?.pages[0]?.total ?? 0;
  const bibVisible = useMemo(
    () => bibliotecaQ.data?.pages.flatMap((page) => page.games) ?? [],
    [bibliotecaQ.data],
  );
  const bibTotal = bibliotecaQ.data?.pages[0]?.total ?? 0;
  const actividadEvents = useMemo(
    () => historyQ.data?.actividad ?? [],
    [historyQ.data],
  );
  const edicionEvents = useMemo(
    () => historyQ.data?.ediciones ?? [],
    [historyQ.data],
  );
  const counts = summaryQ.data?.counts;
  const stats = {
    total: summaryQ.data?.registro ?? 0,
    biblioteca: counts?.biblioteca ?? 0,
    hours: summaryQ.data?.totalHours ?? 0,
    registroHours: summaryQ.data?.registroHours ?? 0,
    bibliotecaHours: summaryQ.data?.bibliotecaHours ?? 0,
    playing: counts?.jugando ?? 0,
    paused: counts?.pausado ?? 0,
    beaten: (counts?.completado ?? 0) + (counts?.cien ?? 0),
  };
  const playnite = summaryQ.data?.playnite;

  // La ficha completa se pide sola al abrirla (capturas en su componente);
  // mientras llega se pinta el adelanto ligero de la lista (carátula, título,
  // estado y horas), sin editar sobre datos incompletos.
  const pageGame =
    visible.find((g) => g.id === selectedId) ?? bibVisible.find((g) => g.id === selectedId) ?? null;
  const selectedQ = useQuery({
    queryKey: ["game", selectedId],
    queryFn: () => api.getGame({ id: selectedId ?? 0 }),
    enabled: selectedId !== null,
    ...TAB_CACHE,
  });
  const selected = selectedId !== null ? selectedQ.data?.game ?? null : null;

  const addGame = useMutation({
    mutationFn: (f: FormState) => api.addGame(formPayload(f)),
    onSuccess: ({ id }, f) => {
      setAdding(false);
      setRecienAnadido(id);
      setSelectedId(id);
      setNotice(`«${f.title}» añadido.`);
      invalidate();
    },
    onError: () => {},
  });

  // Por la vía de Drive, pide a Google que lo mire ahora; después vuelve a leer lo que haya llegado.
  const recargar = useMutation({
    mutationFn: async () => {
      setNotice("");
      try {
        const { estado } = await api.actualizarAhora({});
        if (estado === "igual") setNotice("No hay partidas nuevas en Drive. Si acabas de cerrar un juego, espera un minuto y prueba otra vez.");
      } finally {
        // También tras un fallo: puede haber llegado algo, y la causa está en el resumen.
        await queryClient.refetchQueries({ queryKey: ["summary"] }, { throwOnError: true });
        invalidate(["games-page", "history"]);
      }
    },
    onError: (e) => setNotice(`No se pudo actualizar: ${e.message}.`),
  });

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <main className="mx-auto w-full max-w-5xl px-4 pb-28 pt-4">
        {/* Resumen: en la portada las cifras van con su periodo dentro de
            la propia portada, así que la tira general solo sale en el resto
            de pestañas para no duplicar datos en bruto. */}
        {view !== "portada" && (
        <section aria-label="Resumen" className="flex flex-wrap items-end gap-x-6 gap-y-2">
          <div>
            <p className="font-mono text-4xl font-bold leading-none">{stats.total}</p>
            <p className="mt-1 text-xs font-bold uppercase tracking-wide text-[var(--dim)]">En el registro</p>
          </div>
          <div>
            <p className="font-mono text-4xl font-bold leading-none">{fmtHours(Math.round(stats.hours * 10) / 10)}</p>
            <p className="mt-1 text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Horas acumuladas</p>
            <p className="text-xs text-[var(--dim)]">Total de todos los juegos, no solo el último año</p>
          </div>
          <div>
            <p className="font-mono text-4xl font-bold leading-none" style={{ color: STATUS_META.jugando.color }}>{stats.playing}</p>
            <p className="mt-1 text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Jugando</p>
          </div>
          <div>
            <p className="font-mono text-4xl font-bold leading-none" style={{ color: STATUS_META.pausado.color }}>{stats.paused}</p>
            <p className="mt-1 text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Pausados</p>
          </div>
          <div>
            <p className="font-mono text-4xl font-bold leading-none" style={{ color: STATUS_META.completado.color }}>{stats.beaten}</p>
            <p className="mt-1 text-xs font-bold uppercase tracking-wide text-[var(--dim)]">Pasados</p>
          </div>
          <button type="button" onPointerDown={() => prefetchView("biblioteca")} onClick={() => setView("biblioteca")} className="text-left" aria-label={`Ir a la biblioteca: ${stats.biblioteca} juegos sin jugar`}>
            <p className="font-mono text-4xl font-bold leading-none" style={{ color: STATUS_META.biblioteca.color }}>{stats.biblioteca}</p>
            <p className="mt-1 text-xs font-bold uppercase tracking-wide text-[var(--dim)]">En biblioteca</p>
          </button>
        </section>
        )}

        {/* Navegación */}
        <nav aria-label="Secciones" className={`${view === "portada" ? "" : "mt-5"} flex gap-2`}>
          {(
            [
              ["portada", "Portada", "Portada", BarChart3],
              ["registro", "Registro", "Registro", Gamepad2],
              ["biblioteca", "Biblioteca", "Biblio", Library],
              ["historial", "Historial", "Hist.", History],
            ] as const
          ).map(([v, label, shortLabel, Icon]) => (
            <button
              key={v}
              type="button"
              aria-label={label}
              aria-pressed={view === v}
              onPointerDown={() => prefetchView(v)}
              onClick={() => setView(v)}
              className={`inline-flex min-w-0 flex-1 items-center justify-center gap-1 rounded-xl px-1 py-2.5 text-[11px] font-black sm:gap-1.5 sm:px-3 sm:text-sm ${
                view === v ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              <Icon size={16} className="hidden shrink-0 sm:block" />
              <span className="truncate sm:hidden" aria-hidden="true">{shortLabel}</span>
              <span className="hidden truncate sm:inline" aria-hidden="true">{label}</span>
            </button>
          ))}
        </nav>

        {notice && (
          <p role="status" className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm font-semibold">
            {notice}{" "}
            <button type="button" className="font-black underline" onClick={() => setNotice("")}>Vale</button>
          </p>
        )}

        {summaryQ.isError && (
          <p role="alert" className="mt-4 rounded-xl border border-red-500/50 bg-[var(--surface)] px-4 py-3 text-sm font-semibold">
            {summaryQ.data
              ? `No se han podido actualizar los datos: ${summaryQ.error.message}. Ves los del ${fmtDateTime(summaryQ.dataUpdatedAt)}.`
              : `No se han podido cargar los datos: ${summaryQ.error.message}.`}
          </p>
        )}
        {playnite?.error && (
          <p role="alert" className="mt-4 rounded-xl border border-red-500/50 bg-[var(--surface)] px-4 py-3 text-sm font-semibold">
            Fallo en la última actualización{playnite.errorAt ? ` (${fmtDateTime(playnite.errorAt)})` : ""}: {playnite.error}
          </p>
        )}

        {view === "portada" && (
          <Portada
            data={summaryQ.data?.portada ?? null}
            loading={summaryQ.isPending}
            stats={{
              totalHours: stats.hours,
              registroHours: stats.registroHours,
              bibliotecaHours: stats.bibliotecaHours,
              registro: stats.total,
              biblioteca: stats.biblioteca,
              playing: stats.playing,
              paused: stats.paused,
              beaten: stats.beaten,
            }}
            playniteCheckedAt={playnite?.checkedAt ?? null}
            updatingPlaynite={recargar.isPending}
            onUpdatePlaynite={() => recargar.mutate()}
            onOpenGame={openGame}
            onOpenBiblioteca={() => { prefetchView("biblioteca"); setView("biblioteca"); }}
          />
        )}

        {view === "registro" && (
          <>
            <section
              aria-label="Actividad de Playnite"
              className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3"
            >
              <div className="min-w-0 max-w-xl">
                <h2 className="font-black">Playnite</h2>
                <p className="mt-0.5 text-sm text-[var(--dim)]">
                  Las partidas llegan solas después de cerrar cada juego en Playnite. Las horas solo suben y repetir no duplica nada; tus estados, notas,
                  carátulas y capturas no se tocan.
                </p>
                {playnite?.checkedAt && (
                  <p className="mt-1 text-xs font-semibold text-[var(--dim)]">
                    Última actualización: {fmtDateTime(playnite.checkedAt)}, con datos de Playnite del{" "}
                    {fmtGeneratedAt(playnite.generatedAt)}. {playnite.message}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => recargar.mutate()}
                disabled={recargar.isPending}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2.5 font-black text-[var(--on-accent)] disabled:opacity-50"
              >
                <RefreshCw size={15} /> {recargar.isPending ? "Actualizando…" : "Actualizar ahora"}
              </button>
            </section>

            <div className="mt-5 flex flex-col gap-3">
              <div className="flex gap-2">
                <label className="relative flex-1">
                  <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--dim)]" />
                  <input
                    aria-label="Buscar en el registro"
                    className={`${inputCls} pl-10`}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar por título, plataforma o género…"
                  />
                </label>
                <select aria-label="Ordenar por" className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 font-semibold" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
                  <option value="reciente">Recientes</option>
                  <option value="horas">Más horas</option>
                  <option value="nota">Mi nota</option>
                  <option value="titulo">Título</option>
                </select>
              </div>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por estado">
                <button
                  type="button"
                  aria-pressed={filter === "todos"}
                  onClick={() => setFilter("todos")}
                  className={`rounded-full border px-3 py-1.5 text-sm font-bold ${filter === "todos" ? "bg-[var(--text)] text-[var(--bg)]" : "border-[var(--border)] bg-[var(--surface)]"}`}
                >
                  Todos ({stats.total})
                </button>
                {REGISTRO_ORDER.map((s) => {
                  const meta = STATUS_META[s];
                  const count = counts?.[s] ?? 0;
                  return (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={filter === s}
                      onClick={() => setFilter(s)}
                      className="rounded-full border px-3 py-1.5 text-sm font-bold"
                      style={{
                        borderColor: meta.color,
                        background: filter === s ? meta.color : "var(--surface)",
                        color: filter === s ? "#101014" : "var(--text)",
                      }}
                    >
                      {meta.label} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            {registroQ.isPending && <p className="mt-10 text-center text-[var(--dim)]">Cargando tu registro…</p>}
            {registroQ.isError && <p className="mt-10 text-center font-semibold text-red-500">No se pudo cargar el registro. Recarga la página.</p>}
            {!registroQ.isPending && stats.total === 0 && (
              <div className="mt-12 text-center">
                <Gamepad2 size={48} className="mx-auto text-[var(--dim)]" />
                <p className="mt-4 text-lg font-black">Aún no hay juegos registrados</p>
                <p className="mx-auto mt-1 max-w-sm text-[var(--dim)]">
                  Añade el primero o importa Playnite desde el PC.
                </p>
              </div>
            )}
            {!registroQ.isPending && stats.total > 0 && visible.length === 0 && (
              <p className="mt-10 text-center text-[var(--dim)]">Ningún juego encaja con ese filtro o búsqueda.</p>
            )}

            <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {visible.map((g) => (
                <GameCard key={g.id} game={g} onOpen={openGame} />
              ))}
            </ul>
            {visibleTotal > visible.length && (
              <div className="mt-6 text-center">
                <button
                  type="button"
                  onClick={() => void registroQ.fetchNextPage()}
                  disabled={registroQ.isFetchingNextPage}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-2.5 font-black disabled:opacity-50"
                >
                  {registroQ.isFetchingNextPage
                    ? "Cargando…"
                    : `Mostrar más (${visibleTotal - visible.length} restantes)`}
                </button>
              </div>
            )}
          </>
        )}

        {view === "biblioteca" && (
          <section className="mt-5">
            <p className="text-sm text-[var(--dim)]">
              Juegos que tienes sin jugar ({stats.biblioteca}). Cuando empieces uno, ábrelo y cámbialo a «Jugando».
            </p>
            <div className="mt-4 flex gap-2">
              <label className="relative flex-1">
                <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--dim)]" />
                <input
                  aria-label="Buscar en la biblioteca"
                  className={`${inputCls} pl-10`}
                  value={bibQuery}
                  onChange={(e) => setBibQuery(e.target.value)}
                  placeholder="Buscar por título o fuente (Steam, Epic, GOG…)…"
                />
              </label>
              <select
                aria-label="Ordenar la biblioteca por"
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 font-semibold"
                value={bibSort}
                onChange={(e) => setBibSort(e.target.value as typeof bibSort)}
              >
                <option value="titulo">Título</option>
                <option value="fuente">Fuente</option>
                <option value="horas">Más horas</option>
              </select>
            </div>

            {bibliotecaQ.isPending && <p className="mt-10 text-center text-[var(--dim)]">Cargando tu biblioteca…</p>}
            {!bibliotecaQ.isPending && stats.biblioteca === 0 && (
              <div className="mt-12 text-center">
                <Library size={48} className="mx-auto text-[var(--dim)]" />
                <p className="mt-4 text-lg font-black">La biblioteca está vacía</p>
                <p className="mx-auto mt-1 max-w-sm text-[var(--dim)]">
                  Aquí van los juegos que tienes sin jugar, apartados del registro y el historial.
                </p>
              </div>
            )}
            {!bibliotecaQ.isPending && stats.biblioteca > 0 && bibVisible.length === 0 && (
              <p className="mt-10 text-center text-[var(--dim)]">Ningún juego de la biblioteca encaja con esa búsqueda.</p>
            )}
            {bibTotal > 0 && (
              <p className="mt-4 text-sm font-semibold text-[var(--dim)]" role="status">
                {bibTotal} juego{bibTotal === 1 ? "" : "s"}{bibQuery.trim() ? ` para «${bibQuery.trim()}»` : " en la biblioteca"}
              </p>
            )}
            <ul className="mt-2 divide-y divide-[var(--border)]">
              {bibVisible.map((g) => (
                <BibliotecaRow key={g.id} game={g} onOpen={openGame} />
              ))}
            </ul>
            {bibTotal > bibVisible.length && (
              <div className="mt-6 text-center">
                <button
                  type="button"
                  onClick={() => void bibliotecaQ.fetchNextPage()}
                  disabled={bibliotecaQ.isFetchingNextPage}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-2.5 font-black disabled:opacity-50"
                >
                  {bibliotecaQ.isFetchingNextPage
                    ? "Cargando…"
                    : `Mostrar más (${bibTotal - bibVisible.length} restantes)`}
                </button>
              </div>
            )}

          </section>
        )}

        {view === "historial" && (
          <section className="mt-5">
            <h2 className="text-lg font-black">Últimos juegos jugados</h2>
            <p className="mt-1 text-sm text-[var(--dim)]">Por fecha y hora de la última sesión real: dentro del mismo día manda la hora. Editar una ficha (estado, nota, carátula o captura) no la sube aquí.</p>
            {historyQ.isPending && <p className="mt-4 text-[var(--dim)]">Cargando historial…</p>}
            {historyQ.data && historyQ.data.recentPlayed.length === 0 && (
              <p className="mt-3 text-[var(--dim)]">Todavía no hay sesiones registradas. Al editar el tiempo de juego y el día de la última sesión, aparecerán aquí.</p>
            )}
            <ul className="mt-3 divide-y divide-[var(--border)]">
              {(historyQ.data?.recentPlayed ?? []).map((g) => {
                const meta = STATUS_META[g.status];
                const Icon = meta.icon;
                return (
                  <li key={g.id} className="[content-visibility:auto] [contain-intrinsic-size:auto_113px]">
                    <button type="button" onClick={() => { setView("registro"); setSelectedId(g.id); }} className="flex w-full items-center gap-3 py-3 text-left" aria-label={`Abrir ${g.title}`}>
                      <Cover game={g} smallPlaceholder className="aspect-[3/4] w-12 shrink-0 rounded-lg bg-[var(--surface2)] object-contain object-center" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-black">{g.title}</span>
                        <span className="block text-sm text-[var(--dim)]">
                          {fmtDate(g.playDate)}
                          {g.lastSessionAt ? ` · ${fmtTime(g.lastSessionAt)}` : ""} · {fmtHours(g.hours)} acumuladas
                        </span>
                        <LastSessionDuration minutes={g.lastSessionMinutes} />
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-black text-black" style={{ background: meta.color }}>
                        <Icon size={12} /> {meta.label}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <h2 className="mt-8 text-lg font-black">Actividad real</h2>
            <p className="mt-1 text-sm text-[var(--dim)]">Sesiones de Playnite y última sesión apuntada a mano, por fecha y hora de juego.</p>
            {historyQ.data && actividadEvents.length === 0 && (
              <p className="mt-3 text-[var(--dim)]">Sin sesiones registradas todavía.</p>
            )}
            <ul className="mt-3 space-y-2">
              {actividadEvents.slice(0, historyShown).map((e) => (
                <li key={e.id} className="flex items-start justify-between gap-3 rounded-xl bg-[var(--surface)] px-4 py-3 [content-visibility:auto] [contain-intrinsic-size:auto_72px]">
                  <span className="min-w-0 text-sm">
                    <strong>{e.gameTitle}</strong>{" "}
                    <span className="text-[var(--dim)]">
                      {e.kind === "session" ? "sesión de Playnite" : eventText(e.kind, e.detail)}
                    </span>
                    <LastSessionDuration minutes={e.minutes} />
                  </span>
                  <span className="shrink-0 pt-0.5 font-mono text-xs text-[var(--dim)]" title="Fecha y hora de juego">
                    {e.playDate ? fmtDate(e.playDate) : "—"}
                    {e.playAt ? ` · ${fmtTime(e.playAt)}` : ""}
                  </span>
                </li>
              ))}
            </ul>

            <h2 className="mt-8 text-lg font-black">Ediciones</h2>
            <p className="mt-1 text-sm text-[var(--dim)]">
              Cambios en las fichas, por fecha de edición. No cuentan como haber jugado ni mueven el historial.
            </p>
            {historyQ.data && edicionEvents.length === 0 && (
              <p className="mt-3 text-[var(--dim)]">Sin ediciones todavía.</p>
            )}
            <ul className="mt-3 space-y-2">
              {edicionEvents.slice(0, historyShown).map((e) => (
                <li key={e.id} className="flex items-baseline justify-between gap-3 rounded-xl bg-[var(--surface)] px-4 py-3 [content-visibility:auto] [contain-intrinsic-size:auto_52px]">
                  <span className="text-sm">
                    <span className="mr-2 rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] font-black uppercase tracking-wide text-[var(--dim)]">
                      Edición
                    </span>
                    <strong>{e.gameTitle}</strong>{" "}
                    <span className="break-words text-[var(--dim)]">{eventText(e.kind, e.detail)}</span>
                  </span>
                  <span className="shrink-0 font-mono text-xs text-[var(--dim)]" title="Fecha de edición">
                    {new Date(e.createdAt).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" })}
                  </span>
                </li>
              ))}
            </ul>
            {(actividadEvents.length > historyShown || edicionEvents.length > historyShown) && (
              <div className="mt-6 text-center">
                <button
                  type="button"
                  onClick={() => setHistoryShown((n) => n + 30)}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-2.5 font-black"
                >
                  Mostrar más movimientos
                </button>
              </div>
            )}
          </section>
        )}

      </main>

      {/* Botón añadir */}
      <div className="fixed inset-x-0 bottom-0 z-30 pb-safe">
        <div className="mx-auto flex w-full max-w-5xl justify-end px-4 pb-4">
          <button
            type="button"
            onPointerDown={preloadDetail}
            onClick={() => setAdding(true)}
            className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-5 py-3.5 font-black text-[var(--on-accent)] shadow-lg"
          >
            <Plus size={20} /> Añadir juego
          </button>
        </div>
      </div>

      {adding && (
        <Suspense fallback={null}>
          <AddGameSheet
            saving={addGame.isPending}
            error={addGame.isError ? `No se pudo guardar. ${addGame.error.message}` : ""}
            onSave={(f) => addGame.mutate(f)}
            onClose={() => setAdding(false)}
          />
        </Suspense>
      )}

      {selectedId !== null && !selected && (
        <Suspense fallback={null}>
        <LoadingSheet title={pageGame?.title ?? "Cargando ficha"} onClose={() => setSelectedId(null)}>
          {pageGame && !selectedQ.isError ? (
            <div className="flex gap-4">
              <Cover game={pageGame} priority className="aspect-[3/4] w-32 shrink-0 rounded-2xl bg-[var(--surface2)] object-contain object-center sm:w-40" />
              <div className="min-w-0 flex-1">
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-black text-black"
                  style={{ background: STATUS_META[pageGame.status].color }}
                >
                  {STATUS_META[pageGame.status].label}
                </span>
                <p className="mt-3 font-mono font-bold">{fmtHours(pageGame.hours)}</p>
                {pageGame.platform && <p className="mt-1 text-sm text-[var(--dim)]">{pageGame.platform}</p>}
                <p className="mt-4 text-sm text-[var(--dim)]">Cargando la ficha completa…</p>
              </div>
            </div>
          ) : (
            <p className="py-6 text-center text-[var(--dim)]">
              {selectedQ.isError ? "No se pudo cargar esa ficha." : "Cargando la ficha…"}
            </p>
          )}
        </LoadingSheet>
        </Suspense>
      )}

      {selected && (
        <Suspense fallback={null}>
        <GameDetail
          key={selected.id}
          game={selected}
          buscarFicha={selected.id === recienAnadido && !selected.coverUrl}
          onClose={() => setSelectedId(null)}
          invalidate={invalidate}
          setNotice={setNotice}
        />
        </Suspense>
      )}
    </div>
  );
}
