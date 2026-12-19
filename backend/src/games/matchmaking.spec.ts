import { test } from 'node:test';
import * as assert from 'node:assert';
import { GameStatus } from '@prisma/client';
import { GamesService, MATCHMAKING_STALE_MS } from './games.service';
import { initialBoard } from './game-rules';

type Row = Record<string, any>;

test.afterEach(() => {
  test.mock.timers.reset();
});

/** ¿La fila cumple el `where` de Prisma? Cubre lo que usa GamesService. */
function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === 'OR') return (cond as Row[]).some((sub) => matches(row, sub));
    const value = row[key];
    if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
      if ('lt' in cond) return value < cond.lt;
      if ('not' in cond) return value !== cond.not;
      if ('in' in cond) return cond.in.includes(value);
    }
    return value === cond;
  });
}

/** Base de datos en memoria con la parte de la API de Prisma que usa el servicio. */
function makeDb(rows: Row[] = []) {
  // El servicio usa la hora real: se simula para controlar cuándo caduca una partida.
  test.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  let seq = 0;
  const games: Row[] = rows.map((r) => ({ ...r }));
  const now = () => new Date();
  const prisma = {
    game: {
      create: async ({ data }: { data: Row }) => {
        const row = {
          id: `g${++seq}`,
          status: GameStatus.WAITING,
          currentTurn: 0,
          player2Id: null,
          winnerId: null,
          isPublic: false,
          createdAt: now(),
          updatedAt: now(),
          ...data,
        };
        games.push(row);
        return { ...row };
      },
      findUnique: async ({ where }: { where: Row }) => games.find((g) => g.id === where.id) ?? null,
      findFirst: async ({ where }: { where: Row }) => games.find((g) => matches(g, where)) ?? null,
      findMany: async ({ where, orderBy, take }: { where: Row; orderBy?: Row; take?: number }) => {
        const found = games.filter((g) => matches(g, where));
        if (orderBy?.createdAt === 'asc') found.sort((a, b) => a.createdAt - b.createdAt);
        return found.slice(0, take ?? found.length).map((g) => ({ ...g }));
      },
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = games.find((g) => g.id === where.id)!;
        Object.assign(row, data, { updatedAt: now() });
        return { ...row };
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const hits = games.filter((g) => matches(g, where));
        hits.forEach((g) => Object.assign(g, data, { updatedAt: now() }));
        return { count: hits.length };
      },
    },
  };
  return {
    games,
    service: new GamesService(prisma as never),
    tick: (ms: number) => test.mock.timers.tick(ms),
    byId: (id: string) => games.find((g) => g.id === id)!,
    prisma,
  };
}

test('el primero que busca crea una partida pública y espera', async () => {
  const db = makeDb();
  const res = await db.service.findMatch(1, 'TIC_TAC_TOE');
  assert.deepStrictEqual(res, { gameId: 'g1', gameType: 'TIC_TAC_TOE', status: GameStatus.WAITING, matched: false });
  const row = db.byId('g1');
  assert.deepStrictEqual([row.isPublic, row.player1Id, row.status], [true, 1, GameStatus.WAITING]);
  assert.deepStrictEqual(row.boardState, initialBoard('TIC_TAC_TOE'));
});

test('el segundo que busca se une a la partida en espera', async () => {
  const db = makeDb();
  await db.service.findMatch(1, 'TIC_TAC_TOE');
  db.tick(1000);
  const res = await db.service.findMatch(2, 'TIC_TAC_TOE');
  assert.deepStrictEqual(res, { gameId: 'g1', gameType: 'TIC_TAC_TOE', status: GameStatus.PLAYING, matched: true });
  assert.deepStrictEqual([db.byId('g1').player2Id, db.byId('g1').status], [2, GameStatus.PLAYING]);

  // El que esperaba se entera en su siguiente llamada (aunque su partida ya no esté en espera).
  const again = await db.service.findMatch(1, 'TIC_TAC_TOE', 'g1');
  assert.deepStrictEqual(again, { gameId: 'g1', gameType: 'TIC_TAC_TOE', status: GameStatus.PLAYING, matched: true });
  assert.strictEqual(db.games.length, 1, 'no se crean partidas de más');
});

test('volver a buscar mientras se espera mantiene viva la misma partida', async () => {
  const db = makeDb();
  await db.service.findMatch(1, 'CONNECT_FOUR');
  db.tick(MATCHMAKING_STALE_MS - 5000);
  const res = await db.service.findMatch(1, 'CONNECT_FOUR', 'g1');
  assert.deepStrictEqual([res.gameId, res.matched], ['g1', false]);
  db.tick(MATCHMAKING_STALE_MS - 5000);
  assert.strictEqual((await db.service.findMatch(2, 'CONNECT_FOUR')).gameId, 'g1', 'sigue siendo emparejable');
});

test('nunca entra en partidas a medias, terminadas, privadas, de otro juego o propias', async () => {
  const base = { gameType: 'TIC_TAC_TOE', isPublic: true, createdAt: new Date(1), updatedAt: new Date(1_000_000) };
  const db = makeDb([
    { ...base, id: 'playing', status: GameStatus.PLAYING, player1Id: 3, player2Id: 4 },
    { ...base, id: 'finished', status: GameStatus.FINISHED, player1Id: 3, player2Id: null },
    { ...base, id: 'private', status: GameStatus.WAITING, isPublic: false, player1Id: 3, player2Id: null },
    { ...base, id: 'other-game', status: GameStatus.WAITING, gameType: 'CONNECT_FOUR', player1Id: 3, player2Id: null },
  ]);
  const res = await db.service.findMatch(5, 'TIC_TAC_TOE');
  assert.strictEqual(res.matched, false);
  assert.ok(!['playing', 'finished', 'private', 'other-game'].includes(res.gameId));
  assert.strictEqual(db.byId('playing').player2Id, 4);
  assert.strictEqual(db.byId('finished').player2Id, null);
});

test('las partidas en espera abandonadas se cancelan y no se emparejan', async () => {
  const db = makeDb();
  await db.service.findMatch(1, 'TIC_TAC_TOE');
  db.tick(MATCHMAKING_STALE_MS + 1);
  const res = await db.service.findMatch(2, 'TIC_TAC_TOE');
  assert.deepStrictEqual([res.gameId, res.matched], ['g2', false]);
  assert.strictEqual(db.byId('g1').status, GameStatus.FINISHED);
  assert.strictEqual(db.byId('g1').winnerId, null);
  assert.ok(db.byId('g1').finishedAt instanceof Date);
});

test('si su partida caducó mientras esperaba, el cliente recibe una nueva', async () => {
  const db = makeDb();
  await db.service.findMatch(1, 'TIC_TAC_TOE');
  db.tick(MATCHMAKING_STALE_MS + 1);
  const res = await db.service.findMatch(1, 'TIC_TAC_TOE', 'g1');
  assert.deepStrictEqual([res.gameId, res.status], ['g2', GameStatus.WAITING]);
});

test('dos personas que buscan a la vez acaban en la misma partida (la más antigua)', async () => {
  const db = makeDb();
  // Las dos llamadas llegan antes de que exista ninguna partida: cada una crea la suya.
  const [a, b] = await Promise.all([db.service.findMatch(1, 'TIC_TAC_TOE'), db.service.findMatch(2, 'TIC_TAC_TOE')]);
  // Para el test, el orden de creación lo decide el reloj.
  db.byId(b.gameId).createdAt = new Date(db.byId(a.gameId).createdAt.getTime() + 1);
  db.tick(3000);

  // La de la partida más antigua (1) sigue esperando...
  assert.strictEqual((await db.service.findMatch(1, 'TIC_TAC_TOE', a.gameId)).matched, false);
  // ...y la de la más nueva (2) cancela la suya y se une a la de 1.
  const res = await db.service.findMatch(2, 'TIC_TAC_TOE', b.gameId);
  assert.deepStrictEqual([res.gameId, res.matched], [a.gameId, true]);
  assert.strictEqual(db.byId(b.gameId).status, GameStatus.FINISHED);
  assert.deepStrictEqual([db.byId(a.gameId).player2Id, db.byId(a.gameId).status], [2, GameStatus.PLAYING]);
});

test('si alguien entra en la propia partida justo al cancelarla, se queda en ella', async () => {
  // 5 espera en 'mine'; alguien la ocupa en el instante en que 5 iba a cancelarla por 'old'.
  const db2 = makeDb([
    { id: 'old', gameType: 'TIC_TAC_TOE', isPublic: true, status: GameStatus.WAITING, player1Id: 6, player2Id: null, createdAt: new Date(1), updatedAt: new Date(1_000_000) },
    { id: 'mine', gameType: 'TIC_TAC_TOE', isPublic: true, status: GameStatus.WAITING, player1Id: 5, player2Id: null, createdAt: new Date(2), updatedAt: new Date(1_000_000) },
  ]);
  const realUpdateMany = db2.prisma.game.updateMany;
  db2.prisma.game.updateMany = async (args: { where: Row; data: Row }) => {
    if (args.where.id === 'mine') {
      Object.assign(db2.byId('mine'), { player2Id: 7, status: GameStatus.PLAYING });
    }
    return realUpdateMany(args);
  };
  const res = await db2.service.findMatch(5, 'TIC_TAC_TOE', 'mine');
  assert.deepStrictEqual([res.gameId, res.matched], ['mine', true]);
  assert.strictEqual(db2.byId('old').player2Id, null, 'no ocupa una segunda partida');
});

test('si otro ocupa el hueco antes, prueba con la siguiente partida', async () => {
  const waiting = (id: string, player1Id: number, createdAt: number) => ({
    id,
    gameType: 'TIC_TAC_TOE',
    isPublic: true,
    status: GameStatus.WAITING,
    player1Id,
    player2Id: null,
    createdAt: new Date(createdAt),
    updatedAt: new Date(1_000_000),
  });
  const db = makeDb([waiting('a', 1, 1), waiting('b', 2, 2)]);
  const realUpdateMany = db.prisma.game.updateMany;
  db.prisma.game.updateMany = async (args: { where: Row; data: Row }) => {
    if (args.where.id === 'a') Object.assign(db.byId('a'), { player2Id: 99, status: GameStatus.PLAYING });
    return realUpdateMany(args);
  };
  const res = await db.service.findMatch(3, 'TIC_TAC_TOE');
  assert.deepStrictEqual([res.gameId, res.matched], ['b', true]);
});

test('getStats cuenta victorias, derrotas y empates por juego', async () => {
  const finished = (gameType: string, player1Id: number, player2Id: number | null, winnerId: number | null, done = true) => ({
    gameType,
    status: GameStatus.FINISHED,
    player1Id,
    player2Id,
    winnerId,
    boardState: { done },
  });
  const db = makeDb([
    finished('TIC_TAC_TOE', 1, 2, 1), // victoria
    finished('TIC_TAC_TOE', 2, 1, 1), // victoria como jugador 2
    finished('TIC_TAC_TOE', 1, 2, 2, false), // derrota por abandono
    finished('TIC_TAC_TOE', 1, 2, null), // empate
    finished('CONNECT_FOUR', 1, 3, 3), // derrota
    finished('CONNECT_FOUR', 1, null, null, false), // cancelada sin rival: no cuenta
    finished('CONNECT_FOUR', 1, 3, null, false), // abandono antiguo sin ganador: no cuenta
    finished('CHECKERS', 2, 1, 1), // victoria en damas
    finished('CHESS', 1, 2, null), // tablas en ajedrez
    finished('TIC_TAC_TOE', 2, 3, 2), // no es mía
    { gameType: 'TIC_TAC_TOE', status: GameStatus.PLAYING, player1Id: 1, player2Id: 2, winnerId: null, boardState: { done: false } },
  ]);
  assert.deepStrictEqual(await db.service.getStats(1), {
    TIC_TAC_TOE: { wins: 2, losses: 1, draws: 1 },
    CONNECT_FOUR: { wins: 0, losses: 1, draws: 0 },
    CHECKERS: { wins: 1, losses: 0, draws: 0 },
    CHESS: { wins: 0, losses: 0, draws: 1 },
  });
  assert.deepStrictEqual(await db.service.getStats(42), {
    TIC_TAC_TOE: { wins: 0, losses: 0, draws: 0 },
    CONNECT_FOUR: { wins: 0, losses: 0, draws: 0 },
    CHECKERS: { wins: 0, losses: 0, draws: 0 },
    CHESS: { wins: 0, losses: 0, draws: 0 },
  });
});
