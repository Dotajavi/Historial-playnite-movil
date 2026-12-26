# Registro de juegos

Tu biblioteca de Playnite en una web propia, rápida, gratuita y privada, pensada para el móvil: qué estás jugando, horas, historial de partidas, notas, carátulas y enlace a Metacritic.

- **Automática:** al cerrar un juego en Playnite, tu PC manda la partida a la web.
- **Privada:** sin una llave tuya no se ve nada. Cada dispositivo entra con un código QR de un solo uso.
- **Gratis:** funciona con el plan gratuito de Cloudflare, sin tarjeta.

Para montarla: **[INSTALAR.md](INSTALAR.md)**.

## Órdenes

```powershell
npm run web                            # la web en este PC: http://localhost:8788
npm run importar                       # lleva Playnite a la web de este PC
npm run importar -- --publicada        # lleva Playnite a la web publicada, ahora
npm run comprobar                      # tipos y pruebas
npm run publicar                       # comprueba, compila y publica
npm run llave -- dispositivo "Móvil"   # código QR para otro dispositivo (vale una hora)
npm run llave -- ver                   # quién tiene acceso
npm run llave -- quitar 3              # quita el acceso número 3 (tarda un minuto como mucho)
```

## Cómo está hecha

- `client/`: interfaz (React). `functions/` y `server/`: API en Cloudflare Pages con base de datos D1. `scripts/`: lo que se ejecuta en el PC. `pc/`: lo que lanza Playnite.
- Las llaves, la lista de juegos y el registro de envíos (`importar.log`) están en `%USERPROFILE%\.registro-juegos`, nunca en el proyecto.
- La llave del PC solo sirve para importar: no puede borrar juegos ni abrir la web.
- La importación nunca cambia tu estado, tu nota, tus textos, tus capturas ni una carátula puesta a mano. Única excepción: un juego de la biblioteca que juegas pasa a «jugado». Repetirla no duplica nada.
- Las horas salen de Playnite; las partidas de GameActivity alimentan la portada y el historial. Las fechas van en hora de Madrid (`server/comun.ts`).
- Si un juego se llama distinto en Playnite y en tu web, añádelo a `ALIAS` en `server/playnite.ts`.
- Metacritic: 25 juegos por importación, a uno por segundo. Si no se encuentra la ficha, la web enlaza a la búsqueda.
