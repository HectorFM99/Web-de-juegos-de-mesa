# Multijugador online — Setup y pruebas

Tres en raya, Conecta 4, Damas y Ajedrez se pueden jugar online entre dos cuentas, con chat: con un código que se comparte o con **Buscar rival** (matchmaking). Cada cuenta tiene un perfil con su foto y sus victorias, derrotas y empates por juego.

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
- **Matchmaking.** `POST /games/matchmaking` solo ocupa el hueco libre de una partida *pública* en espera cuyo creador sigue conectado: nunca entra en partidas a medias ni terminadas, ni en las privadas con código. Quien espera vuelve a llamar cada 10 s; si deja de hacerlo 30 s, su partida se cancela. Si dos personas buscan a la vez y cada una crea su partida, la más nueva se pasa a la más antigua.
- **Código revocado.** Una partida terminada responde 410 al abrirla por código. Solo quien estaba dentro al terminar ve el resultado (`?final=1`).
- **Estadísticas.** Victoria, derrota o empate por partida terminada con rival. Abandonar cuenta como derrota (y victoria para el rival); cancelar sin rival no cuenta.
- **Rate limit.** `/games` (120/min) y `/users` (60/min) tienen límite propio; el global (10/min) sigue protegiendo login y registro.

Archivos:

| Archivo | Qué hace |
|---|---|
| `backend/src/games/game-rules.ts` | Tablero inicial, aplicar jugada, victoria y empate |
| `backend/src/games/games.service.ts` | Crear, unirse, jugar (con control de concurrencia), abandonar y chat |
| `js/multiplayer.js` | Cliente de la API, canal Broadcast y polling |
| `js/game-online.js` | Panel online: lobby, estado, jugadas, chat y salida |
| `js/game.js` | `window.sobremesaBoard`: render del tablero remoto |
| `js/api.js` | Cliente HTTP compartido (token, JSON, errores con `status`) |
| `js/user-menu.js` | Icono de usuario en la cabecera con su menú |
| `js/profile.js`, `html/perfil.html` | Perfil: foto (recortada a 128×128 en el navegador) y estadísticas |
| `backend/src/users/` | `GET /users/me`, `PUT`/`DELETE /users/me/avatar` |

## Base de datos en Supabase

El deploy de Render **no crea ni migra tablas**: el SQL se ejecuta a mano en el SQL Editor. Es el que genera Prisma (`backend/prisma/migrations/`).

### 1. Tablas de partidas y chat (si aún no existen)

```sql
CREATE TYPE "GameType" AS ENUM ('TIC_TAC_TOE', 'CONNECT_FOUR', 'MEMORY', 'CHECKERS', 'CHESS', 'SOLITAIRE');
CREATE TYPE "GameStatus" AS ENUM ('WAITING', 'PLAYING', 'FINISHED');

CREATE TABLE "games" (
    "id" TEXT NOT NULL,
    "gameType" "GameType" NOT NULL,
    "status" "GameStatus" NOT NULL DEFAULT 'WAITING',
    "currentTurn" INTEGER NOT NULL DEFAULT 0,
    "boardState" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "player1Id" INTEGER NOT NULL,
    "player2Id" INTEGER,
    CONSTRAINT "games_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "chat_messages" (
    "id" SERIAL NOT NULL,
    "gameId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "chat_messages_gameId_idx" ON "chat_messages"("gameId");
ALTER TABLE "games" ADD CONSTRAINT "games_player1Id_fkey" FOREIGN KEY ("player1Id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "games" ADD CONSTRAINT "games_player2Id_fkey" FOREIGN KEY ("player2Id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_gameId_fkey" FOREIGN KEY ("gameId") REFERENCES "games"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
```

### 2. Perfil, estadísticas y matchmaking

El contenido de `backend/prisma/migrations/20261216000000_profile_stats_matchmaking/migration.sql`: añade `users.avatar` y `games.winnerId`, `finishedAt` e `isPublic`, y rellena el ganador de las partidas ya terminadas.

### 3. Sin acceso público a las tablas

Supabase da acceso a `anon` a las tablas nuevas por defecto. Las tablas solo las usa el backend (que se conecta como `postgres`):

```sql
REVOKE ALL ON public.games, public.chat_messages FROM anon, authenticated;
ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
```

En **Realtime → Settings**, comprueba que está permitido el acceso público a canales (lo usa Broadcast con la clave publicable). La clave publicable de `js/multiplayer.js` es pública por diseño: no da acceso a ningún dato.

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

**Con matchmaking:** las dos cuentas abren el mismo juego, pulsan **Jugar online → Buscar rival** y quedan emparejadas. Cancelar la búsqueda no cuenta en las estadísticas.

**Con código:**

1. **Jugador 1** (ventana normal): inicia sesión, abre *Tres en raya*, pulsa **Jugar online → Crear partida con código** y copia el código.
2. **Jugador 2** (ventana de incógnito, otra cuenta): mismo juego, **Jugar online**, pega el código y pulsa **Unirse**.
3. Jugad por turnos: el tablero del rival se actualiza en menos de 1 s (o unos 3 s con polling). Fuera de turno el tablero está bloqueado.
4. Probad victoria, empate, el chat y **Salir de la partida** (si la partida sigue en juego, cuenta como abandono).
5. Para retomar una partida en curso tras recargar, vuelve a pegar su código y pulsa **Unirse**. Una partida terminada ya no se puede abrir.
6. En **Mi perfil** (icono de la cabecera) deben verse las victorias, derrotas y empates de cada juego. Sube una foto: aparece también en el icono.
7. En la consola no debe haber errores de CSP. En *Network → WS* debe verse el WebSocket de Supabase.

Repetid con *Conecta 4* y con *Damas* (en damas: pulsa una ficha tuya y luego la casilla marcada; si puedes capturar es obligatorio y, si la ficha puede seguir capturando, el turno sigue siendo tuyo) y con *Ajedrez* (pulsa una pieza tuya y luego una casilla marcada; al coronar se elige la pieza en la barra de estado; probad jaque mate, enroque, captura al paso y unas tablas por ahogado).

## API

Todas requieren `Authorization: Bearer <token>`.

| Método | Ruta | Cuerpo |
|---|---|---|
| POST | `/games` | `{ gameType: 'TIC_TAC_TOE' \| 'CONNECT_FOUR' \| 'CHECKERS' \| 'CHESS' }` |
| POST | `/games/:id/join` | — |
| GET | `/games/:id` | — (`myIndex`, `isMyTurn`, `boardState`, `winnerId`, `players`). 410 si terminó, salvo `?final=1` |
| POST | `/games/move` | `{ gameId, position, from?, promotion? }` (`from`: casilla de origen, damas y ajedrez; `promotion`: `q`, `r`, `b` o `n`, solo ajedrez) |
| PATCH | `/games/:id/resign` | — |
| GET | `/games` | — (partidas en juego del usuario) |
| POST | `/games/matchmaking` | `{ gameType, waitingGameId? }` → `{ gameId, status, matched }` |
| GET | `/games/stats` | — (`{ TIC_TAC_TOE: { wins, losses, draws }, CONNECT_FOUR: {…}, CHECKERS: {…}, CHESS: {…} }`) |
| GET | `/users/me` | — (perfil con `avatar`) |
| PUT | `/users/me/avatar` | `{ avatar: 'data:image/webp;base64,…' }` (PNG/JPEG/WebP, máx. 90 000 caracteres) |
| DELETE | `/users/me/avatar` | — |
| POST | `/games/:id/messages` | `{ message }` (máx. 500 caracteres) |
| GET | `/games/:id/messages` | — |

## Problemas frecuentes

- **El tablero no se sincroniza al momento.** Mira la consola: si aparece «Realtime no disponible», se está usando polling (3 s). Revisa la opción de canales públicos en Supabase.
- **«Debes iniciar sesión para jugar online».** No hay token en `localStorage`: vuelve a iniciar sesión.
- **Errores de CSP en Docker.** Si cambias el proyecto de Supabase o el servicio de Render, actualiza `connect-src` en `nginx.conf`.
