import { useEffect, useState, type ChangeEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Camera,
  ChevronLeft,
  ExternalLink,
  ImagePlus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { api, buscarCaratulas, caratulaMetacritic, subirImagen, urlCaratula, usarCaratula } from "./api";
import {
  Cover,
  MetaBadge,
  STATUS_META,
  STATUS_ORDER,
  TAB_CACHE,
  emptyForm,
  enlaceMetacritic,
  fmtCount,
  fmtDate,
  fmtHours,
  formFromGame,
  formPayload,
  inputCls,
  labelCls,
  type CreditShot,
  type FormState,
  type Game, type Status
} from "./shared";

// Código no inicial (ficha, formulario, capturas y datos de Metacritic):
// se carga con React.lazy al abrir una ficha o añadir un juego, para que el
// arranque solo parsee y ejecute la portada y la navegación.

function GameForm({
  initial, isNew, saving, error, onSave, onCancel,
}: {
  initial: FormState;
  isNew: boolean;
  saving: boolean;
  error: string;
  onSave: (f: FormState) => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState<FormState>(initial);
  const [titleError, setTitleError] = useState("");
  const set = (k: keyof FormState) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((prev) => ({ ...prev, [k]: e.target.value }));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!f.title.trim()) { setTitleError("Escribe el título del juego."); return; }
        onSave(f);
      }}
      className="space-y-4"
    >
      <div>
        <label className={labelCls} htmlFor="gf-title">Título</label>
        <input id="gf-title" className={inputCls} value={f.title} onChange={set("title")} placeholder="Nombre del juego" autoFocus={isNew} />
        {titleError && <p className="mt-1 text-sm text-red-500">{titleError}</p>}
      </div>
      <div>
        <span className={labelCls}>Estado</span>
        <div className="flex flex-wrap gap-2">
          {STATUS_ORDER.map((s) => {
            const meta = STATUS_META[s];
            const Icon = meta.icon;
            const active = f.status === s;
            return (
              <button
                key={s}
                type="button"
                aria-pressed={active}
                onClick={() => setF((p) => ({ ...p, status: s }))}
                className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-bold"
                style={{
                  borderColor: meta.color,
                  background: active ? meta.color : "transparent",
                  color: active ? "#101014" : "var(--text)",
                }}
              >
                <Icon size={15} /> {meta.label}
              </button>
            );
          })}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls} htmlFor="gf-hours">Horas jugadas</label>
          <input type="text" id="gf-hours" className={inputCls} inputMode="decimal" value={f.hours} onChange={set("hours")} />
        </div>
        <div>
          <label className={labelCls} htmlFor="gf-score">Mi nota (0–10)</label>
          <input type="text" id="gf-score" className={inputCls} inputMode="decimal" value={f.personalScore} onChange={set("personalScore")} placeholder="Sin nota" />
        </div>
        <div>
          <label className={labelCls} htmlFor="gf-platform">Plataforma</label>
          <input id="gf-platform" className={inputCls} value={f.platform} onChange={set("platform")} placeholder="PS5, Switch, PC…" />
        </div>
        <div>
          <label className={labelCls} htmlFor="gf-genres">Géneros</label>
          <input id="gf-genres" className={inputCls} value={f.genres} onChange={set("genres")} placeholder="RPG, acción…" />
        </div>
        <div>
          <label className={labelCls} htmlFor="gf-started">Empezado el</label>
          <input id="gf-started" aria-label="Empezado el" type="date" className={inputCls} value={f.startedAt} onChange={set("startedAt")} />
        </div>
        <div>
          <label className={labelCls} htmlFor="gf-finished">Pasado el</label>
          <input id="gf-finished" aria-label="Pasado el" type="date" className={inputCls} value={f.finishedAt} onChange={set("finishedAt")} />
        </div>
        <div>
          <label className={labelCls} htmlFor="gf-last">Última sesión</label>
          <input id="gf-last" aria-label="Última sesión" type="date" className={inputCls} value={f.lastPlayedAt} onChange={set("lastPlayedAt")} />
        </div>
        {!isNew && (
          <div>
            <label className={labelCls} htmlFor="gf-meta">Nota Metacritic (0–100)</label>
            <input type="text" id="gf-meta" className={inputCls} inputMode="numeric" value={f.metacriticScore} onChange={set("metacriticScore")} placeholder="Sin nota" />
          </div>
        )}
      </div>
      {!isNew && (
        <div>
          <label className={labelCls} htmlFor="gf-metaurl">Enlace a Metacritic</label>
          <input id="gf-metaurl" className={inputCls} value={f.metacriticUrl} onChange={set("metacriticUrl")} placeholder="https://www.metacritic.com/game/…" />
        </div>
      )}
      <div>
        <label className={labelCls} htmlFor="gf-notes">Notas</label>
        <textarea id="gf-notes" className={inputCls} rows={3} value={f.notes} onChange={set("notes")} placeholder="Qué te pareció, por dónde vas, qué te falta…" />
      </div>
      {error && <p role="alert" className="text-sm font-semibold text-red-500">{error}</p>}
      <div className="flex gap-2 pb-2">
        <button type="submit" disabled={saving} className="flex-1 rounded-xl bg-[var(--accent)] px-4 py-3 font-black text-[var(--on-accent)] disabled:opacity-50">
          {saving ? "Guardando…" : isNew ? "Añadir juego" : "Guardar cambios"}
        </button>
        <button type="button" onClick={onCancel} className="rounded-xl border border-[var(--border)] px-4 py-3 font-bold">
          Cancelar
        </button>
      </div>
    </form>
  );
}

function Sheet({
  title, onClose, children, layerClassName = "z-40",
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  layerClassName?: string;
}) {
  return (
    <div className={`fixed inset-0 ${layerClassName} flex items-end justify-center bg-black/60 sm:items-center`} role="dialog" aria-modal="true" aria-label={title}>
      <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-[var(--surface)] p-5 pb-safe sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-xl font-black">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-full border border-[var(--border)] p-2">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function CreditViewer({
  gameTitle, shot, onClose,
}: {
  gameTitle: string;
  shot: CreditShot;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/95 text-white"
      role="dialog"
      aria-modal="true"
      aria-label={`Captura de finalización de ${gameTitle}`}
      onClick={onClose}
    >
      <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-4">
        <div className="min-w-0">
          <p className="truncate font-black">{shot.caption || `Captura de ${gameTitle}`}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar captura"
          className="shrink-0 rounded-full border border-white/40 p-2"
        >
          <X size={20} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center px-3 pb-safe">
        <img
          src={shot.url}
          alt={shot.caption || `Captura de finalización de ${gameTitle}`}
          className="max-h-full w-full object-contain object-center"
          onClick={(e) => e.stopPropagation()}
        />
      </div>
    </div>
  );
}

// Cuadrícula de carátulas para elegir una tocándola.
function OtrasCaratulas({ juego, titulo, onGuardado }: { juego: number; titulo: string; onGuardado: () => void }) {
  const [texto, setTexto] = useState(titulo);
  const [buscado, setBuscado] = useState(titulo);
  const q = useQuery({ queryKey: ["caratulas", buscado], queryFn: () => buscarCaratulas(buscado), retry: false, staleTime: 10 * 60_000 });
  const elegir = useMutation({ mutationFn: (url: string) => usarCaratula(juego, url), onSuccess: onGuardado });
  return (
    <div className="mt-4 border-t border-[var(--border)] pt-3">
      <form onSubmit={(e) => { e.preventDefault(); if (texto.trim()) setBuscado(texto.trim()); }}>
        <label className={labelCls} htmlFor="car-texto">Elige una carátula (mejor con el título en inglés)</label>
        <div className="flex gap-2">
          <input id="car-texto" className={inputCls} value={texto} onChange={(e) => setTexto(e.target.value)} />
          <button type="submit" className="shrink-0 rounded-xl border border-[var(--border)] px-4 py-2.5 font-black">Buscar</button>
        </div>
      </form>
      {q.isFetching ? <p role="status" className="mt-3 text-sm text-[var(--dim)]">Buscando…</p>
      : q.isError ? <p role="alert" className="mt-3 text-sm font-semibold text-red-500">{q.error.message}.</p>
      : !q.data?.length ? <p className="mt-3 text-sm">No hay carátulas con ese título.</p>
      : (
        <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
          {q.data.map((o) => (
            <li key={o.url}>
              <button type="button" disabled={elegir.isPending} onClick={() => elegir.mutate(o.url)} className="block w-full text-left disabled:opacity-50">
                <img src={o.url} alt={`Usar la carátula de ${o.titulo}`} loading="lazy" className="aspect-[3/4] w-full rounded-lg bg-[var(--surface2)] object-contain" />
                <span className="mt-1 line-clamp-2 block text-xs text-[var(--dim)]">{elegir.isPending && elegir.variables === o.url ? "Guardando…" : o.titulo}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {elegir.isError && <p role="alert" className="mt-2 text-sm font-semibold text-red-500">No se pudo guardar: {elegir.error.message}.</p>}
    </div>
  );
}

// Busca el juego en Metacritic y, si es el correcto, rellena la ficha.
function DatosMetacritic({ game, alEmpezar, onGuardado }: { game: Game; alEmpezar: boolean; onGuardado: (aviso: string) => void }) {
  const [abierto, setAbierto] = useState(alEmpezar);
  const [enlace, setEnlace] = useState("");
  const [pegado, setPegado] = useState<string | null>(null);
  const [otras, setOtras] = useState(false);
  const [apaisada, setApaisada] = useState<string | null>(null);
  const buscarQ = useQuery({
    queryKey: ["metacritic", game.id, pegado],
    queryFn: () => api.metacriticBuscar({ id: game.id, url: pegado }),
    enabled: abierto, retry: false, staleTime: 5 * 60_000, gcTime: 0,
  });
  const hallada = buscarQ.data?.ficha ?? null;
  // Una imagen apaisada no es la carátula: se usan solo los datos.
  const ficha = hallada && hallada.caratula === apaisada ? { ...hallada, caratula: null } : hallada;
  const usar = useMutation({
    mutationFn: async (conCaratula: boolean) => {
      const { caratula, ...datos } = ficha!;
      await api.metacriticAplicar({ id: game.id, ...datos });
      if (conCaratula && caratula) await caratulaMetacritic(game.id, caratula);
    },
    onSuccess: (_r, conCaratula) => {
      // Si aún falta la carátula, se queda abierto para elegir otra.
      if ((conCaratula && ficha?.caratula) || game.coverUrl) setAbierto(false); else setOtras(true);
      setPegado(null); setEnlace("");
      onGuardado(`Datos de Metacritic guardados para «${game.title}».`);
    },
  });
  if (!abierto) {
    return (
      <button type="button" onClick={() => { usar.reset(); setAbierto(true); }} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2.5 font-bold">
        <Search size={16} /> {game.metacriticUrl ? "Actualizar desde Metacritic" : "Buscar carátula y datos"}
      </button>
    );
  }
  const boton = "rounded-xl px-4 py-2.5 font-black disabled:opacity-50";
  return (
    <section aria-label="Datos de Metacritic" className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-black">Metacritic</h3>
        <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar Metacritic" className="rounded-full border border-[var(--border)] p-1.5"><X size={15} /></button>
      </div>
      {buscarQ.isFetching ? <p role="status" className="mt-2 text-sm text-[var(--dim)]">Buscando…</p>
      : buscarQ.isError ? <p role="alert" className="mt-2 text-sm font-semibold text-red-500">{buscarQ.error.message}</p>
      : ficha ? (
        <>
          <div className="mt-3 flex gap-3">
            {ficha.caratula && <img src={urlCaratula(ficha.caratula)} alt={`Carátula de ${ficha.titulo} en Metacritic`} className="w-24 shrink-0 self-start rounded-lg"
              onLoad={(e) => { if (e.currentTarget.naturalWidth > e.currentTarget.naturalHeight * 1.1) setApaisada(ficha.caratula); }} />}
            <div className="min-w-0 text-sm">
              <p className="text-base font-black">{ficha.titulo}</p>
              <p className="mt-1 text-[var(--dim)]">{[ficha.anio, ...ficha.plataformas].filter(Boolean).join(" · ")}</p>
              {ficha.generos.length > 0 && <p className="mt-1 text-[var(--dim)]">{ficha.generos.join(", ")}</p>}
              <p className="mt-1 font-bold">{ficha.nota === null ? "Sin nota" : `Nota: ${ficha.nota}`}</p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={usar.isPending} onClick={() => usar.mutate(true)} className={`${boton} bg-[var(--accent)] text-[var(--on-accent)]`}>
              {usar.isPending ? "Guardando…" : ficha.caratula ? "Usar datos y carátula" : "Usar estos datos"}
            </button>
            {game.coverUrl && ficha.caratula && (
              <button type="button" disabled={usar.isPending} onClick={() => usar.mutate(false)} className={`${boton} border border-[var(--border)]`}>Solo los datos</button>
            )}
          </div>
          {usar.isError && <p role="alert" className="mt-2 text-sm font-semibold text-red-500">No se pudo guardar todo: {usar.error.message}.</p>}
        </>
      ) : <p className="mt-2 text-sm">No lo encuentro con ese título. Suele pasar con títulos en español o abreviados.</p>}
      {!buscarQ.isFetching && (
        <form className="mt-4 border-t border-[var(--border)] pt-3" onSubmit={(e) => { e.preventDefault(); if (enlace.trim()) { usar.reset(); setPegado(enlace.trim()); } }}>
          <label className={labelCls} htmlFor="mc-enlace">{ficha ? "¿No es este? Pega su enlace" : "Pega su enlace de Metacritic"}</label>
          <div className="flex gap-2">
            <input id="mc-enlace" type="url" className={inputCls} value={enlace} onChange={(e) => setEnlace(e.target.value)} placeholder="https://www.metacritic.com/game/…" />
            <button type="submit" className={`${boton} shrink-0 border border-[var(--border)]`}>Ver</button>
          </div>
          <a href={enlaceMetacritic({ ...game, metacriticUrl: null })} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-[var(--accent)] underline">
            Buscarlo en Metacritic <ExternalLink size={13} />
          </a>
        </form>
      )}
      {otras ? (
        <OtrasCaratulas juego={game.id} titulo={hallada?.titulo ?? game.title} onGuardado={() => { setAbierto(false); setOtras(false); onGuardado(`Carátula guardada para «${game.title}».`); }} />
      ) : !buscarQ.isFetching && (
        <button type="button" onClick={() => setOtras(true)} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2.5 font-bold">
          <ImagePlus size={16} /> Elegir otra carátula
        </button>
      )}
    </section>
  );
}

export function GameDetail({
  game, buscarFicha = false, onClose, invalidate, setNotice,
}: {
  game: Game;
  buscarFicha?: boolean;
  onClose: () => void;
  invalidate: (keys?: (string | (string | number)[])[]) => void;
  setNotice: (s: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [playHours, setPlayHours] = useState(String(game.hours).replace(".", ","));
  const [lastSession, setLastSession] = useState(game.lastPlayedAt ?? "");
  const [playtimeError, setPlaytimeError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [caption, setCaption] = useState("");
  const [selectedShot, setSelectedShot] = useState<CreditShot | null>(null);
  const meta = STATUS_META[game.status];

  const creditsQ = useQuery({
    queryKey: ["credits", game.id],
    queryFn: () => api.listCredits({ gameId: game.id }),
    ...TAB_CACHE,
  });

  const avisar = (e: Error) => setNotice(`«${game.title}»: no se pudo guardar el cambio. ${e.message}`);
  const update = useMutation({
    mutationFn: (f: FormState) =>
      api.updateGame({
        id: game.id,
        ...formPayload(f),
      }),
    onSuccess: () => { setEditing(false); invalidate([["game", game.id], "summary", "games-page", "history"]); },
    onError: avisar,
  });
  const playtime = useMutation({
    mutationFn: (hours: number) =>
      api.updatePlaytime({ id: game.id, hours, lastPlayedAt: lastSession || null }),
    onSuccess: (res) => {
      setPlayHours(String(res.hours).replace(".", ","));
      setLastSession(res.lastPlayedAt ?? "");
      setPlaytimeError("");
      setNotice(
        `«${game.title}»: ${fmtHours(res.hours)} de juego, última sesión ${res.lastPlayedAt ? fmtDate(res.lastPlayedAt) : "sin fecha"}.`,
      );
      invalidate([["game", game.id], "summary", "games-page", "history"]);
    },
    onError: (e) => setPlaytimeError(`No se pudo guardar: ${e.message}`),
  });
  const setStatus = useMutation({
    mutationFn: (status: Status) => api.setStatus({ id: game.id, status }),
    onSuccess: () => {
      invalidate([["game", game.id], "summary", "games-page", "history"]);
    },
    onError: avisar,
  });
  const remove = useMutation({
    mutationFn: () => api.deleteGame({ id: game.id }),
    onSuccess: () => { onClose(); setNotice(`«${game.title}» eliminado del registro.`); invalidate([["game", game.id], "summary", "games-page", "history"]); },
    onError: avisar,
  });
  const addCredit = useMutation({
    mutationFn: (file: File) => subirImagen("captura", game.id, file, caption.trim()),
    onSuccess: () => { setCaption(""); invalidate([["credits", game.id], ["game", game.id], "games-page"]); },
    onError: avisar,
  });
  const deleteCredit = useMutation({
    mutationFn: (id: number) => api.deleteCredit({ id }),
    onSuccess: () => { invalidate([["credits", game.id], ["game", game.id], "games-page"]); },
    onError: avisar,
  });
  const uploadCover = useMutation({
    mutationFn: (file: File) => subirImagen("caratula", game.id, file),
    onSuccess: () => { setNotice(`Carátula propia guardada para «${game.title}».`); invalidate([["game", game.id], "summary", "games-page", "history"]); },
    onError: avisar,
  });

  if (editing) {
    return (
      <Sheet title={`Editar: ${game.title}`} onClose={() => setEditing(false)}>
        <GameForm
          initial={formFromGame(game)}
          isNew={false}
          saving={update.isPending}
          error={update.isError ? `No se pudo guardar. ${update.error.message}` : ""}
          onSave={(f) => update.mutate(f)}
          onCancel={() => setEditing(false)}
        />
      </Sheet>
    );
  }

  return (
    <>
    <Sheet title={game.title} onClose={onClose}>
      <div className="flex gap-4">
        <a href={enlaceMetacritic(game)} target="_blank" rel="noreferrer" aria-label={`Ver ${game.title} en Metacritic`} className="w-32 shrink-0 self-start sm:w-40">
          <Cover game={game} priority className="flex aspect-[3/4] w-full rounded-2xl bg-[var(--surface2)] object-contain object-center" />
        </a>
        <div className="min-w-0 flex-1">
          <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-black text-black" style={{ background: meta.color }}>
            <meta.icon size={12} /> {meta.label}
          </span>
          <dl className="mt-3 space-y-1.5 text-sm">
            <div className="flex justify-between gap-2"><dt className="text-[var(--dim)]">Horas</dt><dd className="font-mono font-bold">{fmtHours(game.hours)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-[var(--dim)]">Mi nota</dt><dd className="font-mono font-bold">{game.personalScore === null ? "—" : String(game.personalScore).replace(".", ",")}</dd></div>
            {game.platform && <div className="flex justify-between gap-2"><dt className="text-[var(--dim)]">Fuente</dt><dd className="text-right font-semibold">{game.platform}</dd></div>}
            {game.platforms && <div className="flex justify-between gap-2"><dt className="text-[var(--dim)]">Plataformas</dt><dd className="text-right font-semibold">{game.platforms}</dd></div>}
            {game.genres && <div className="flex justify-between gap-2"><dt className="text-[var(--dim)]">Géneros</dt><dd className="text-right font-semibold">{game.genres}</dd></div>}
            {game.releaseYear && <div className="flex justify-between gap-2"><dt className="text-[var(--dim)]">Año</dt><dd className="font-mono font-bold">{game.releaseYear}</dd></div>}
            {game.timesPlayed > 0 && <div className="flex justify-between gap-2"><dt className="text-[var(--dim)]">Veces jugado</dt><dd className="font-mono font-bold">{fmtCount(game.timesPlayed)}</dd></div>}
            {(game.favorite || game.installed || game.hidden) > 0 && (
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--dim)]">En Playnite</dt>
                <dd className="text-right font-semibold">
                  {[game.favorite ? "Favorito" : null, game.installed ? "Instalado" : null, game.hidden ? "Oculto" : null]
                    .filter(Boolean)
                    .join(" · ")}
                </dd>
              </div>
            )}
            <div className="flex justify-between gap-2"><dt className="text-[var(--dim)]">Empezado</dt><dd className="font-semibold">{fmtDate(game.startedAt)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-[var(--dim)]">Pasado</dt><dd className="font-semibold">{fmtDate(game.finishedAt)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-[var(--dim)]">Última sesión</dt><dd className="font-semibold">{fmtDate(game.lastPlayedAt)}</dd></div>
          </dl>
          <div className="mt-3 flex items-center gap-2">
            <MetaBadge score={game.metacriticScore} url={game.metacriticUrl} size="lg" />
            <div className="text-sm">
              <p className="font-bold">Metacritic</p>
              <a href={enlaceMetacritic(game)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] underline">
                {game.metacriticUrl ? "Ver ficha" : "Buscar en Metacritic"} <ExternalLink size={13} />
              </a>
            </div>
          </div>
        </div>
      </div>

      <DatosMetacritic
        game={game}
        alEmpezar={buscarFicha}
        onGuardado={(aviso) => { setNotice(aviso); invalidate([["game", game.id], "summary", "games-page", "history"]); }}
      />

      {game.notes && <p className="mt-4 whitespace-pre-wrap rounded-xl bg-[var(--bg)] px-4 py-3 text-sm">{game.notes}</p>}

      {/* Estado rápido */}
      <div className="mt-5">
        <span className={labelCls}>Cambiar estado</span>
        <div className="flex flex-wrap gap-2">
          {STATUS_ORDER.map((s) => {
            const m = STATUS_META[s];
            const Icon = m.icon;
            const active = game.status === s;
            return (
              <button
                key={s}
                type="button"
                aria-pressed={active}
                disabled={setStatus.isPending}
                onClick={() => setStatus.mutate(s)}
                className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-bold disabled:opacity-50"
                style={{ borderColor: m.color, background: active ? m.color : "transparent", color: active ? "#101014" : "var(--text)" }}
              >
                <Icon size={15} /> {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tiempo de juego y última sesión */}
      <form
        className="mt-5"
        onSubmit={(e) => {
          e.preventDefault();
          const hours = Number(playHours.replace(",", "."));
          if (playHours.trim() === "" || !Number.isFinite(hours) || hours < 0 || hours > 100000) {
            setPlaytimeError("Escribe el tiempo de juego total en horas (por ejemplo, 12,5).");
            return;
          }
          setPlaytimeError("");
          playtime.mutate(hours);
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls} htmlFor="play-hours">Tiempo de juego (horas)</label>
            <input
                           type="text"
              id="play-hours"
              className={inputCls}
              inputMode="decimal"
              value={playHours}
              onChange={(e) => setPlayHours(e.target.value)}
              placeholder="12,5"
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="last-session">Día de la última sesión</label>
            <input
              id="last-session"
              aria-label="Día de la última sesión"
              type="date"
              className={inputCls}
              value={lastSession}
              onChange={(e) => setLastSession(e.target.value)}
            />
          </div>
        </div>
        {playtimeError && <p role="alert" className="mt-2 text-sm font-semibold text-red-500">{playtimeError}</p>}
        <button
          type="submit"
          disabled={playtime.isPending}
          className="mt-3 w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 font-black text-[var(--on-accent)] disabled:opacity-50 sm:w-auto"
        >
          {playtime.isPending ? "Guardando…" : "Guardar tiempo y última sesión"}
        </button>
      </form>

      {/* Créditos */}
      <section aria-label="Capturas de créditos" className="mt-7">
        <h3 className="flex items-center gap-2 text-base font-black"><Camera size={18} /> Capturas de créditos</h3>
        {creditsQ.isPending && <p className="mt-2 text-sm text-[var(--dim)]">Cargando capturas…</p>}
        {creditsQ.data && creditsQ.data.shots.length === 0 && (
          <p className="mt-2 text-sm text-[var(--dim)]">Guarda aquí la captura de los créditos cuando te lo pases.</p>
        )}
        <ul className="mt-3 grid grid-cols-2 gap-3">
          {(creditsQ.data?.shots ?? []).map((shot) => (
            <li key={shot.id} className="relative">
              <button
                type="button"
                onClick={() => setSelectedShot(shot)}
                aria-label={`Ver captura de finalización de ${game.title}${shot.caption ? `: ${shot.caption}` : ""}`}
                className="block w-full"
              >
                <img
                  src={shot.url}
                  alt={shot.caption || `Captura de finalización de ${game.title}`}
                  className="aspect-[4/3] w-full rounded-xl bg-black/20 object-contain object-center"
                  loading="lazy"
                />
              </button>
              {shot.caption && <p className="mt-1 text-sm font-semibold">{shot.caption}</p>}
              <button
                type="button"
                aria-label="Eliminar captura de créditos"
                onClick={() => deleteCredit.mutate(shot.id)}
                className="absolute right-2 top-2 rounded-full bg-black/75 p-1.5 text-white"
              >
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
                       aria-label="Pie de la captura"
            className={`${inputCls} flex-1`}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Pie opcional: «Créditos, 24 dic»"
          />
          <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2.5 font-bold">
            <ImagePlus size={17} /> {addCredit.isPending ? "Subiendo…" : "Subir captura"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              aria-label="Subir captura de créditos"
              onChange={(e) => { const file = e.target.files?.[0]; if (file) addCredit.mutate(file); e.target.value = ""; }}
            />
          </label>
        </div>
        {addCredit.isError && <p role="alert" className="mt-2 text-sm font-semibold text-red-500">No se pudo subir la captura: {addCredit.error.message}.</p>}
      </section>

      {/* Acciones */}
      {(setStatus.error ?? remove.error ?? uploadCover.error ?? deleteCredit.error) && (
        <p role="alert" className="mt-4 text-sm font-semibold text-red-500">
          No se pudo guardar el cambio: {(setStatus.error ?? remove.error ?? uploadCover.error ?? deleteCredit.error)?.message}
        </p>
      )}
      <div className="mt-7 flex flex-wrap gap-2 border-t border-[var(--border)] pt-4">
        <button type="button" onClick={() => setEditing(true)} className="rounded-xl bg-[var(--text)] px-4 py-2.5 font-black text-[var(--bg)]">
          Editar datos
        </button>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--border)] px-4 py-2.5 font-bold">
          <ImagePlus size={15} /> {uploadCover.isPending ? "Subiendo…" : "Carátula propia"}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            aria-label="Subir carátula propia"
            onChange={(e) => { const file = e.target.files?.[0]; if (file) uploadCover.mutate(file); e.target.value = ""; }}
          />
        </label>
        {!confirmDelete ? (
          <button type="button" onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/50 px-4 py-2.5 font-bold text-red-500">
            <Trash2 size={15} /> Eliminar
          </button>
        ) : (
          <>
            <p className="w-full text-sm font-semibold">
              Se borran también sus notas, capturas y partidas. Solo volverá a aparecer si lo juegas otra vez. No se puede deshacer.
            </p>
            <button type="button" onClick={() => remove.mutate()} disabled={remove.isPending} className="rounded-xl bg-red-600 px-4 py-2.5 font-black text-white disabled:opacity-50">
              Sí, eliminar
            </button>
            <button type="button" onClick={() => setConfirmDelete(false)} className="inline-flex items-center gap-1 rounded-xl border border-[var(--border)] px-4 py-2.5 font-bold">
              <ChevronLeft size={15} /> No
            </button>
          </>
        )}
      </div>
    </Sheet>
    {selectedShot && (
      <CreditViewer gameTitle={game.title} shot={selectedShot} onClose={() => setSelectedShot(null)} />
    )}
    </>
  );
}

export function AddGameSheet({
  saving, error, onSave, onClose,
}: {
  saving: boolean;
  error: string;
  onSave: (f: FormState) => void;
  onClose: () => void;
}) {
  return (
    <Sheet title="Añadir juego" onClose={onClose}>
      <GameForm
        initial={emptyForm}
        isNew
        saving={saving}
        error={error}
        onSave={onSave}
        onCancel={onClose}
      />
    </Sheet>
  );
}

export function LoadingSheet({
  title, onClose, children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Sheet title={title} onClose={onClose}>
      {children}
    </Sheet>
  );
}
