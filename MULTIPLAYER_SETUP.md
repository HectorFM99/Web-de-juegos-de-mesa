# Integración de Multijugador - Setup y Pruebas

## Estado General

✅ **Backend** (NestJS + Prisma)
- ✅ Prisma schema con Game, ChatMessage, relaciones
- ✅ GamesService: lógica completa (crear, unir, enviar jugadas, chat)
- ✅ GamesController: endpoints con JWT auth
- ✅ DTO corregido para validación sin destruir moveData
- ✅ TypeScript compila sin errores

✅ **Frontend** (Vanilla JS)
- ✅ `js/multiplayer.js`: cliente Supabase Realtime + polling fallback
- ✅ `js/game-online.js`: integración multijugador + chat
- ✅ `js/game.js`: funciones `renderTicTacToe()` y `renderConnectFour()` para estado remoto
- ✅ HTML actualizado: tres-en-raya.html, conecta-4.html, index.html
- ✅ Tests pasan (npm test)

---

## Setup Requerido Antes de Pruebas

### 1. Base de datos: Crear tablas en Supabase

Accede a https://supabase.com, abre tu proyecto `La_Sobremesa`, y ejecuta este SQL en el SQL Editor:

```sql
-- Crear tabla `games` si no existe (Prisma debería haberla creado)
-- Verificar que exista con:
SELECT table_name FROM information_schema.tables WHERE table_name = 'games';

-- Si no existe, crear:
CREATE TABLE public.games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gameType text NOT NULL,
  status text NOT NULL DEFAULT 'WAITING',
  currentTurn integer DEFAULT 0,
  boardState jsonb,
  createdAt timestamp NOT NULL DEFAULT now(),
  updatedAt timestamp NOT NULL DEFAULT now(),
  player1Id integer NOT NULL REFERENCES public.users(id),
  player2Id integer REFERENCES public.users(id)
);

-- Crear tabla `chat_messages` si no existe
CREATE TABLE public.chat_messages (
  id SERIAL PRIMARY KEY,
  gameId uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  userId integer NOT NULL REFERENCES public.users(id),
  message text NOT NULL,
  createdAt timestamp NOT NULL DEFAULT now()
);

CREATE INDEX idx_chat_messages_gameId ON public.chat_messages(gameId);

-- Habilitar Realtime en las tablas
ALTER PUBLICATION supabase_realtime ADD TABLE public.games;
ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;

-- (Opcional) RLS - permitir a usuarios ver/crear mensajes de sus propias partidas:
-- Por ahora, se valida en el backend (JwtAuthGuard), así que se puede dejar sin RLS.
```

### 2. Backend: Variables de entorno

Archivo `backend/.env` (ya existente):
```env
DATABASE_URL=postgresql://postgres:postgres_dev_password@localhost:5432/lasobremesa?schema=public
JWT_SECRET=super-secure-jwt-secret-key-la-sobremesa-2026
```

**En producción (Render)**: Cambiar `DATABASE_URL` a tu Supabase PostgreSQL connection string:
```
postgresql://postgres:PASSWORD@project.supabase.co:5432/postgres?schema=public
```

### 3. Frontend: Supabase keys (opcional)

Los hardcodeados en `js/multiplayer.js` funcionan para el proyecto `xxeeoephfrtdzuxckbto`:
```javascript
const SUPABASE_URL = 'https://xxeeoephfrtdzuxckbto.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_K5m5VrCCvvG3o0DsYn1sIQ_cjIfpTn7';
```

Si usas otro proyecto, actualiza estas constantes en `js/multiplayer.js` líneas 13-14.

---

## Compilar y Levantar

### Backend
```bash
cd backend
npx tsc --noEmit --skipLibCheck   # Verificar sin errores
npm run start:dev                  # Levantar en puerto 3000
```

### Frontend (option 1: Live Server en VS Code)
1. Abre `index.html`
2. Click derecho → "Open with Live Server"
3. Se abrirá en http://127.0.0.1:5500/

### Frontend (option 2: Docker)
```bash
docker-compose up frontend  # Ver docker-compose.yml
# Accede a http://localhost:8079
```

---

## Pruebas Manuales

### Test 1: Crear una partida online (Tres en raya)

1. **Usuario 1 (Jugador 1):**
   - Accede a http://localhost:5500/html/tres-en-raya.html (o tu Live Server URL)
   - Inicia sesión (email: `player1@test.com`, pass: `Test123!*`)
   - Verás el tablero local + panel "PARTIDA ONLINE" a la derecha
   - Click en botón "Crear"
   - Espera a que el panel muestre el código de partida (ej: `abc123...`)

2. **Usuario 2 (Jugador 2):**
   - Incógnita / otra ventana del navegador
   - Accede a la misma URL
   - Inicia sesión (email: `player2@test.com`, pass: `Test123!*`)
   - Copia el código de partida del Usuario 1
   - Pega en el input "Código de partida"
   - Click en "Unirse"

3. **Tablero sincronizado:**
   - Usuario 1 hace un click (pone X)
   - Tablero en Usuario 2 se actualiza (muestra X) en <2s (Realtime) o <3s (polling)

4. **Chat:**
   - Ambos usuarios escriben mensajes
   - Los mensajes aparecen en ambas ventanas en tiempo real

### Test 2: Conecta 4 online

Repite Test 1 pero con http://localhost:5500/html/conecta-4.html

---

## Endpoints de la API (ya implementados)

### Juegos
- `POST /games` — crear partida
- `POST /games/:gameId/join` — unirse a partida
- `GET /games/:gameId` — obtener estado
- `POST /games/move` — enviar jugada
- `PATCH /games/:gameId/resign` — abandonar
- `GET /games` — partidas activas del usuario

### Chat
- `POST /games/:gameId/messages` — enviar mensaje
- `GET /games/:gameId/messages` — historial

Todas requieren header:
```
Authorization: Bearer <token_jwt>
```

---

## Troubleshooting

### "Supabase no está cargado"
- Verificar que `<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>` esté ANTES de `multiplayer.js` en el HTML
- Verificar conexión a internet (CDN)

### "Database error" al crear partida
- Verificar que `DATABASE_URL` en `backend/.env` apunte a Supabase (o DB local)
- Verificar que las tablas existan en Supabase SQL

### "No es tu turno"
- Backend valida que el turno pertenezca al usuario del JWT
- Si se produce este error en modo local, revisar lógica de turnos en `games.service.ts` línea 120

### Tablero no se sincroniza
- Revisar en DevTools > Network > WebSocket (Supabase Realtime)
- Si no hay WS, fallback a polling (cada 2-3s)
- Revisar console para mensajes de Supabase

### Chat no funciona
- Verificar que `chat_messages` table exista en Supabase
- Verificar que RLS esté deshabilitado O que policies permitan al usuario

---

## Notas importantes

1. **Estado del tablero**: Se guarda como JSON en `boardState` de la partida
2. **Turnos**: `currentTurn` alterna entre 0 (player1) y 1 (player2)
3. **Realtime**: Supabase WebSocket escucha cambios en `UPDATE` de juegos e `INSERT` en mensajes
4. **Polling fallback**: Cada 2s para juego, 3s para chat (si Realtime falla)
5. **JWT**: Guardado en `localStorage.sobremesa_token`, se envía en cada request

---

## Próximas mejoras (after MVP)

- [ ] Integrar Damas y Ajedrez
- [ ] Historial de partidas
- [ ] Ratings / Elo
- [ ] Invitaciones y amigos
- [ ] Notificaciones desktop
- [ ] Mobile responsive para panel online

