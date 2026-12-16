# Multijugador online — Estado

Setup, arquitectura y pruebas: ver [MULTIPLAYER_SETUP.md](MULTIPLAYER_SETUP.md).

## Hecho

- [x] Tablas `games` y `chat_messages` (Prisma) y endpoints `/games` con JWT
- [x] Reglas en el servidor: el cliente envía casilla o columna; el backend valida turno, casilla/columna, victoria y empate, y cierra la partida
- [x] Control de concurrencia (`updateMany` condicionado al turno y al hueco libre)
- [x] Realtime por Supabase Broadcast (solo avisos) + polling de respaldo cada 3 s
- [x] Panel online en Tres en raya y Conecta 4: crear, unirse o retomar con código, copiar código, abandonar y chat
- [x] Sin `onclick` ni `style=""` en las páginas de juego; la CSP de nginx permite el CDN de supabase-js, Supabase (https/wss) y Render
- [x] Chat sin `innerHTML` (todo por `textContent`) y con un máximo de 500 caracteres
- [x] Rate limit propio para `/games` (120/min)
- [x] Eliminada la página antigua `html/multiplayer.html`
- [x] Tests: frontend (`npm test`) y backend (`cd backend && npm test`)

## Pendiente

- [ ] Supabase: ejecutar el `REVOKE` / `DROP TABLE` de la publicación (ver setup) y revisar la opción de canales públicos
- [ ] Desplegar el backend en Render (`DATABASE_URL`, `JWT_SECRET`, `FRONTEND_URL`)
- [ ] Prueba de extremo a extremo en producción con dos cuentas

## Ideas futuras

- Damas y Ajedrez online (añadir sus reglas en `game-rules.ts`)
- Lista de «mis partidas» en el panel (el endpoint `GET /games` ya existe)
- Revancha con un clic, historial y ranking
