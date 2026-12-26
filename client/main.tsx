import { QueryClient, QueryClientProvider, dehydrate, hydrate } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./fonts";
import "./theme.css";

const DIA = 24 * 60 * 60 * 1000;
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

// Apertura instantánea: se pinta lo último que vio el móvil y se pide lo nuevo
// por detrás. La clave cambia si cambia la forma de los datos.
const COPIA = "registro-juegos:v1";
try {
  const { guardado, estado } = JSON.parse(localStorage.getItem(COPIA) ?? "{}");
  if (guardado > Date.now() - 30 * DIA) hydrate(queryClient, estado, { defaultOptions: { queries: { gcTime: DIA } } });
  // Lo guardado solo sirve para pintar ya: al abrir siempre se pide lo nuevo.
  void queryClient.invalidateQueries({ refetchType: "none" });
} catch {
  // Una copia ilegible no impide abrir la web: se pide todo de nuevo.
}
const guardar = () => {
  const estado = dehydrate(queryClient, {
    shouldDehydrateQuery: ({ queryKey: k, state }) =>
      state.status === "success" &&
      (k[0] === "summary" || k[0] === "history" || (k[0] === "games-page" && k.includes(""))),
  });
  for (const q of estado.queries) {
    // De las listas basta la primera tanda.
    const d = q.state.data as { pages?: unknown[]; pageParams?: unknown[] } | undefined;
    if (d?.pages) q.state = { ...q.state, data: { pages: d.pages.slice(0, 1), pageParams: d.pageParams?.slice(0, 1) } };
  }
  try {
    localStorage.setItem(COPIA, JSON.stringify({ guardado: Date.now(), estado }));
  } catch {
    // Sin espacio o en modo privado: la web funciona igual, solo abre más lenta.
  }
};
let espera: ReturnType<typeof setTimeout> | undefined;
queryClient.getQueryCache().subscribe((e) => {
  if (e.type !== "updated" || e.action.type !== "success") return;
  clearTimeout(espera);
  espera = setTimeout(guardar, 500);
});

createRoot(document.querySelector<HTMLElement>("#raiz")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);

if (import.meta.env.PROD && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});
