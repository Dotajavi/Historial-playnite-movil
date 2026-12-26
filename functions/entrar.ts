import { canjear, galleta, type Entorno } from "../server/acceso.ts";

// La invitación va detrás de «#»: el navegador no la manda al abrir el enlace,
// así que no queda en registros ni la gasta la vista previa de un chat.
const PAGINA = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Registro de juegos: acceso</title>
<style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#101014;color:#f2f0e9;font-family:system-ui,sans-serif}
main{padding:2rem;max-width:22rem;text-align:center}button{margin-top:1rem;width:100%;padding:1rem;border:0;border-radius:1rem;background:#c6f24e;color:#1a2405;font:900 1.1rem system-ui}button:disabled{opacity:.5}</style>
<main><h1>Registro de juegos</h1><p id="t">Dar acceso a este dispositivo.</p><button id="b">Entrar</button></main>
<script>
const t=document.getElementById("t"),b=document.getElementById("b"),invitacion=location.hash.slice(1);
history.replaceState(null,"","/entrar");
if(!invitacion){t.textContent="Falta el código: abre el enlace completo.";b.hidden=true}
b.onclick=async()=>{b.disabled=true;t.textContent="Entrando…";
try{const r=await fetch("/entrar",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({invitacion})});
if(r.ok){location.replace("/");return}t.textContent=r.status===403?"Este enlace ya se ha usado o ha caducado. Pide otro.":"La web ha fallado ("+r.status+"). Prueba otra vez.";b.hidden=r.status===403}
catch{t.textContent="No hay conexión. Prueba otra vez."}b.disabled=false}
</script></html>`;

export const onRequestGet: PagesFunction<Entorno> = () =>
  new Response(PAGINA, { headers: {
    "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'",
  } });

export const onRequestPost: PagesFunction<Entorno> = async ({ request, env }) => {
  if (!request.headers.get("content-type")?.startsWith("application/json")) return new Response("Se espera JSON", { status: 415 });
  const cuerpo = (await request.json().catch(() => null)) as { invitacion?: unknown } | null;
  const llave = await canjear(env.DB, cuerpo?.invitacion);
  const headers = new Headers({ "cache-control": "no-store" });
  if (!llave) return Response.json({ error: "Enlace usado, caducado o incorrecto." }, { status: 403, headers });
  headers.set("set-cookie", galleta(llave));
  return Response.json({ data: { ok: true } }, { headers });
};
