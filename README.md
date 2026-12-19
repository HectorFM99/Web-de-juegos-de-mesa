# La Sobremesa

**La Sobremesa** es una web moderna de juegos de mesa para navegador. Reúne partidas clásicas en un catálogo interactivo con búsqueda y filtros instantáneos, dentro de una interfaz de estilo rústico y acogedor. Cada juego se ejecuta directamente en el navegador de forma fluida y sin dependencias pesadas.

## 🎲 Juegos Disponibles

- **Ajedrez:** Partida para dos personas con reglas completas (jaque, jaque mate, ahogado, enroque, captura al paso y coronación a elección), en local u **online**.
- **Damas:** Partida para dos personas con mecánicas de salto, captura y coronación, en local u **online**.
- **Solitario (Klondike):** Juego de cartas clásico para una persona con gestión de baraja y fundaciones.
- **Tres en Raya:** Partida clásica de estrategia rápida para dos personas, en local u **online**.
- **Conecta 4:** Duelo de fichas en vertical para conectar cuatro en línea, en local u **online**.
- **Memoria:** Reto de concentración para encontrar las 8 parejas ocultas.

## 🎉 Sensación de juego

Al terminar una partida aparece una ventana con el resultado: **lluvia de confeti y fanfarria** para quien gana, una animación más sobria para quien pierde y otra neutra para el empate. Las fichas se animan al jugar (las de Conecta 4 caen, las X/O aparecen con un "pop") y se resalta la línea ganadora. Los sonidos se generan en el navegador (sin archivos de audio) y se pueden silenciar con el botón 🔊 de cada juego. Con "reducir movimiento" activado en el sistema no hay confeti ni animaciones. Todo está en `js/game-feel.js`.

## 🌐 Multijugador online

Tres en Raya, Conecta 4, Damas y Ajedrez tienen un panel **Jugar online**: **Buscar rival** te empareja con alguien que esté buscando partida, o puedes crear una partida y compartir su código. Incluye chat.

Desde el icono de usuario de la cabecera se abre **Mi perfil**, con tu foto y tus victorias, derrotas y empates en cada juego online.

- El **backend** valida cada jugada (turno, casilla, victoria y empate); el navegador solo envía la casilla, la columna o, en damas y ajedrez, la casilla de origen y la de destino (y la pieza de coronación en ajedrez).
- **Supabase Realtime** (Broadcast) avisa al rival al instante. Si no está disponible, el cliente consulta al backend cada 3 s.

Setup y pruebas: [MULTIPLAYER_SETUP.md](MULTIPLAYER_SETUP.md).

## 📁 Estructura del Proyecto

```text
.
├── index.html                 # Página principal y catálogo de juegos
├── html/                      # Una página por juego, login (auth) y panel de administración
├── css/                       # Tokens de diseño, estilos base, catálogo, juegos y tema oscuro
├── js/
│   ├── config.js              # URL de la API según el entorno (local o Render)
│   ├── script.js              # Búsqueda y filtrado de juegos
│   ├── game.js                # Lógica de las partidas locales y render del tablero online
│   ├── multiplayer.js         # Cliente de la API de partidas + Supabase Realtime
│   ├── game-online.js         # Panel online: matchmaking, código, turnos y chat
│   ├── api.js                 # Cliente HTTP compartido con la API
│   ├── user-menu.js           # Icono de usuario y su menú
│   ├── profile.js             # Perfil: foto y estadísticas
│   ├── auth.js / auth-guard.js# Login, registro y protección de páginas
│   └── admin.js, theme.js     # Panel de administración y modo oscuro
├── tests/                     # Tests del frontend (node:test + c8)
├── backend/                   # API NestJS + Prisma (auth, admin, partidas, multijugador)
├── Dockerfile, nginx.conf     # Frontend servido con Nginx y cabeceras de seguridad (CSP)
├── compose.yaml               # Frontend, backend y PostgreSQL
└── sonar-project.properties   # Análisis estático en SonarCloud
```

## 🐳 Uso de Docker y Arquitectura en el Proyecto

En este proyecto, **Docker Compose** orquesta tres servicios principales:
1. **Frontend (`frontend`):** Aplicación web estática servida mediante un contenedor ligero basado en **Nginx (`nginx:alpine`)**.
2. **Backend (`backend`):** API robusta construida con **NestJS** y **TypeScript**, comunicándose mediante **Prisma ORM**.
3. **Base de Datos (`postgres`):** Base de datos relacional **PostgreSQL 16** optimizada y persistente.

- Permite servir el contenido y levantar la API de forma idéntica en cualquier entorno de producción.
- Incorpora políticas de seguridad estrictas, como asegurar que los archivos estáticos tengan permisos de solo lectura y contenedores aislados.
- Se define en `compose.yaml` con límites de recursos (CPU y memoria) y políticas de reinicio automático, garantizando estabilidad y rendimiento.

## 🔍 Análisis de Calidad con SonarQube / SonarCloud

**SonarCloud** se ha integrado en el flujo de trabajo del proyecto para realizar **análisis estáticos de código** automatizados en cada integración continua (CI) mediante GitHub Actions.
- Evalúa de forma continua la calidad del código, detectando posibles *code smells*, duplicidades y vulnerabilidades de seguridad.
- Actúa como puerta de calidad (*Quality Gate*) obligatoria, impidiendo que cambios con deficiencias entren en la rama principal.
- Ayuda a mantener buenas prácticas de desarrollo y un estándar profesional en toda la base de código frontend. 

## 🛠️ Desarrollo

- **Linters:** Validación estricta de HTML (`HTMLHint`) y JavaScript (`ESLint`) ejecutados localmente y en CI (`npm run lint`).
- **Tests:** `npm test` (frontend) y `cd backend && npm test` (backend).
- **Integración Continua:** GitHub Actions automatiza la verificación de linters, pruebas, compilación de contenedores y validación de calidad.
