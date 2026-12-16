# Multijugador online — Setup y pruebas

Tres en raya y Conecta 4 se pueden jugar online entre dos cuentas, con chat.

## Arquitectura

```
Jugador A (navegador)                         Jugador B (navegador)
  │ 1. POST /games/move {gameId, position}        ▲
  ▼                                               │ 4. GET /games/:id
Backend NestJS ── valida turno y jugada,          │    (estado real)
  │               detecta victoria/empate         │
  ▼                                               │
PostgreSQL (Supabase) ◄───────────────────────────┘
  ▲
  │ 2. A avisa por Supabase Realtime (Broadcast)  ──► 3. B recibe "update"
```

- **El backend es la autoridad.** El cliente solo envía la casilla (0-8) o la columna (0-6). Las reglas están en `backend/src/games/game-rules.ts`.
- **Supabase Realtime solo lleva avisos** (`Broadcast` en el canal `game:<uuid>`, eventos `{kind: 'game' | 'chat'}`). El navegador **no lee tablas** de Supabase: el estado siempre se pide al backend con el JWT del usuario.
- **Respaldo por polling.** Si Supabase no carga o el canal falla, el cliente consulta `GET /games/:id` y `GET /games/:id/messages` cada 3 s.
- **Rate limit.** `/games` tiene un límite propio de 120 peticiones/min; el global (10/min) sigue protegiendo login y registro.

Archivos:

| Archivo | Qué hace |
|---|---|
| `backend/src/games/game-rules.ts` | Tablero inicial, aplicar jugada, victoria y empate |
| `backend/src/games/games.service.ts` | Crear, unirse, jugar (con control de concurrencia), abandonar y chat |
| `js/multiplayer.js` | Cliente de la API, canal Broadcast y polling |
| `js/game-online.js` | Panel online: lobby, estado, jugadas, chat y salida |
| `js/game.js` | `window.sobremesaBoard`: render del tablero remoto |

## Configuración de Supabase (una vez)

Las tablas `games` y `chat_messages` las usa **solo el backend** (vía `DATABASE_URL`). Quita el acceso público que se dio antes y sácalas de la publicación de Realtime (SQL Editor):

```sql
REVOKE ALL ON public.games, public.chat_messages FROM anon;
ALTER PUBLICATION supabase_realtime DROP TABLE public.games, public.chat_messages;
```

En **Realtime → Settings**, comprueba que está permitido el acceso público a canales (lo usa Broadcast con la clave publicable). La clave publicable de `js/multiplayer.js` es pública por diseño: con estos cambios ya no da acceso a ningún dato.

## Variables de entorno del backend

```env
DATABASE_URL=postgresql://...   # Supabase o Postgres local
JWT_SECRET=...                  # obligatorio en producción
FRONTEND_URL=https://<usuario>.github.io,http://localhost:8079   # orígenes CORS permitidos
```

## Levantar en local

```bash
cd backend && npm run start:dev      # API en http://localhost:3000
docker compose up frontend           # http://localhost:8079 (con la CSP real de nginx)
# o Live Server en http://127.0.0.1:5500
```

## Prueba manual

1. **Jugador 1** (ventana normal): inicia sesión, abre *Tres en raya*, pulsa **Jugar online → Crear partida** y copia el código.
2. **Jugador 2** (ventana de incógnito, otra cuenta): mismo juego, **Jugar online**, pega el código y pulsa **Unirse**.
3. Jugad por turnos: el tablero del rival se actualiza en menos de 1 s (o unos 3 s con polling). Fuera de turno el tablero está bloqueado.
4. Probad victoria, empate, el chat y **Salir de la partida** (si la partida sigue en juego, cuenta como abandono).
5. Para retomar una partida tras recargar, vuelve a pegar su código y pulsa **Unirse**.
6. En la consola no debe haber errores de CSP. En *Network → WS* debe verse el WebSocket de Supabase.

Repetid con *Conecta 4*.

## API

Todas requieren `Authorization: Bearer <token>`.

| Método | Ruta | Cuerpo |
|---|---|---|
| POST | `/games` | `{ gameType: 'TIC_TAC_TOE' \| 'CONNECT_FOUR' }` |
| POST | `/games/:id/join` | — |
| GET | `/games/:id` | — (`myIndex`, `isMyTurn`, `boardState`, `updatedAt`, `players`) |
| POST | `/games/move` | `{ gameId, position }` |
| PATCH | `/games/:id/resign` | — |
| GET | `/games` | — (partidas en juego del usuario) |
| POST | `/games/:id/messages` | `{ message }` (máx. 500 caracteres) |
| GET | `/games/:id/messages` | — |

## Problemas frecuentes

- **El tablero no se sincroniza al momento.** Mira la consola: si aparece «Realtime no disponible», se está usando polling (3 s). Revisa la opción de canales públicos en Supabase.
- **«Debes iniciar sesión para jugar online».** No hay token en `localStorage`: vuelve a iniciar sesión.
- **Errores de CSP en Docker.** Si cambias el proyecto de Supabase o el servicio de Render, actualiza `connect-src` en `nginx.conf`.
