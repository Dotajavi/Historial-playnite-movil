// Guarda el armazón de la web para que abra aunque la red vaya lenta o falle.
// Los datos no pasan por aquí: los guarda la propia interfaz.
const CACHE = "armazon-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname === "/entrar") return;
  if (url.pathname.startsWith("/assets/")) {
    // El nombre lleva el hash del contenido: lo guardado siempre vale.
    e.respondWith(caches.open(CACHE).then(async (c) => {
      const guardado = await c.match(e.request);
      if (guardado) return guardado;
      const res = await fetch(e.request);
      if (res.ok) void c.put(e.request, res.clone());
      return res;
    }));
  } else if (e.request.mode === "navigate") {
    e.respondWith(caches.open(CACHE).then(async (c) => {
      try {
        const res = await fetch(e.request);
        if (res.ok && !res.redirected) {
          // Versión nueva: se tiran los ficheros de la anterior.
          const html = await res.clone().text();
          for (const k of await c.keys()) {
            const ruta = new URL(k.url).pathname;
            if (ruta.startsWith("/assets/index-") && !html.includes(ruta)) void c.delete(k);
          }
          void c.put("/", res.clone());
        }
        return res;
      } catch {
        return (await c.match("/")) ?? Response.error();
      }
    }));
  }
});
