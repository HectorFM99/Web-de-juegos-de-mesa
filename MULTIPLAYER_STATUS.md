# Multijugador online — Estado

Setup, arquitectura y pruebas: ver [MULTIPLAYER_SETUP.md](MULTIPLAYER_SETUP.md).

## Hecho

- [x] Tablas `games` y `chat_messages` (Prisma) y endpoints `/games` con JWT
- [x] Reglas en el servidor: el cliente envía casilla o columna; el backend valida turno, casilla/columna, victoria y empate, y cierra la partida
- [x] Control de concurrencia (`updateMany` condicionado al turno y al hueco libre)
- [x] Realtime por Supabase Broadcast (solo avisos) + polling de respaldo cada 3 s
- [x] Panel online en Tres en raya, Conecta 4 y Damas: crear, unirse o retomar con código, copiar código, abandonar y chat
- [x] Sin `onclick` ni `style=""` en las páginas de juego; la CSP de nginx permite el CDN de supabase-js, Supabase (https/wss) y Render
- [x] Chat sin `innerHTML` (todo por `textContent`) y con un máximo de 500 caracteres
- [x] Rate limit propio para `/games` (120/min)
- [x] Eliminada la página antigua `html/multiplayer.html`
- [x] Matchmaking («Buscar rival») sin entrar nunca en partidas a medias, terminadas o privadas
- [x] Código revocado al terminar la partida (410)
- [x] Perfil con foto (128×128, en la base de datos) y estadísticas por juego; icono de usuario con menú en todas las páginas de juego y en la portada
- [x] Damas online: el cliente envía origen y destino (`from` + `position`); el servidor aplica captura obligatoria, capturas en cadena (el turno no cambia hasta terminar la cadena), coronación y victoria cuando el rival se queda sin movimientos
- [x] Tests: frontend (`npm test`) y backend (`cd backend && npm test`)

## Pendiente

- [ ] Supabase: ejecutar la migración `20261216000000_profile_stats_matchmaking` (ver setup)
- [ ] Redeploy del backend en Render tras mergear
- [ ] Prueba con dos cuentas: buscar rival, jugar, ver el perfil y subir una foto
- [ ] Prueba de Damas online con dos cuentas (código y matchmaking, captura en cadena, coronación)

## Ideas futuras

- Ajedrez online (añadir sus reglas en `game-rules.ts`; ya se admite `from` en `/games/move` y el turno lo decide el tablero)
- Lista de «mis partidas» en el panel (el endpoint `GET /games` ya existe)
- Menú de usuario también en `admin.html` (ahora tiene su propio botón de cerrar sesión)
- Revancha con un clic, historial y ranking
