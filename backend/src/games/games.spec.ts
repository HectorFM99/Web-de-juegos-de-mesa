import { test } from 'node:test';
import * as assert from 'node:assert';
import 'reflect-metadata';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  NotFoundException,
} from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { GameStatus } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GamesService } from './games.service';
import { GAMES_RATE_LIMIT, GamesController } from './games.controller';
import { GamesModule } from './games.module';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreateGameDto } from './dto/create-game.dto';
import { JoinGameDto } from './dto/join-game.dto';
import { SendMessageDto } from './dto/send-message.dto';
import { SubmitMoveDto } from './dto/submit-move.dto';
import { FindMatchDto } from './dto/find-match.dto';
import { initialBoard } from './game-rules';

const GAME_ID = '11111111-1111-4111-8111-111111111111';

type Game = {
  id: string;
  gameType: string;
  status: GameStatus;
  boardState: unknown;
  currentTurn: number;
  player1Id: number;
  player2Id: number | null;
  updatedAt?: Date;
  winnerId?: number | null;
  player1?: { id: number; username: string } | null;
  player2?: { id: number; username: string } | null;
};

function baseGame(overrides: Partial<Game> = {}): Game {
  return {
    id: GAME_ID,
    gameType: 'TIC_TAC_TOE',
    status: GameStatus.PLAYING,
    boardState: initialBoard('TIC_TAC_TOE'),
    currentTurn: 0,
    player1Id: 1,
    player2Id: 2,
    ...overrides,
  };
}

function makePrisma(
  game: Game | null = baseGame(),
  extra: { games?: Game[]; users?: Record<number, string>; updatedCount?: number | number[] } = {},
) {
  const calls: Record<string, unknown[]> = {};
  const push = (name: string, args: unknown) => {
    calls[name] ??= [];
    calls[name].push(args);
  };
  const users = extra.users ?? { 1: 'ana', 2: 'bob' };
  const prisma = {
    game: {
      create: async (args: { data: Record<string, unknown> }) => {
        push('create', args);
        return { id: GAME_ID, status: GameStatus.WAITING };
      },
      findUnique: async (args: unknown) => {
        push('findUnique', args);
        return game;
      },
      update: async (args: { data: Record<string, unknown> }) => {
        push('update', args);
        return { ...game, ...args.data };
      },
      updateMany: async (args: unknown) => {
        push('updateMany', args);
        const counts = extra.updatedCount;
        return { count: Array.isArray(counts) ? (counts.shift() ?? 1) : (counts ?? 1) };
      },
      findMany: async (args: unknown) => {
        push('findMany', args);
        return extra.games ?? [];
      },
    },
    user: {
      findUnique: async ({ where }: { where: { id: number } }) => {
        push('userFindUnique', where);
        return users[where.id] ? { id: where.id, username: users[where.id] } : null;
      },
    },
    chatMessage: {
      create: async (args: unknown) => {
        push('chatCreate', args);
        return { id: 1, message: 'hola' };
      },
      findMany: async (args: unknown) => {
        push('chatFindMany', args);
        return [{ id: 1 }];
      },
    },
  };
  return { service: new GamesService(prisma as never), calls };
}

async function errorsFor<T extends object>(cls: new () => T, plain: object) {
  const errors = await validate(plainToInstance(cls, plain));
  return errors.map((e) => e.property);
}

test('createGame genera el tablero inicial en el servidor', async () => {
  const { service, calls } = makePrisma();
  const res = await service.createGame(1, { gameType: 'CONNECT_FOUR' } as CreateGameDto);
  assert.deepStrictEqual(res, {
    gameId: GAME_ID,
    gameType: 'CONNECT_FOUR',
    status: GameStatus.WAITING,
    message: 'Partida creada. Esperando jugador 2...',
  });
  assert.deepStrictEqual(calls.create[0], {
    data: { gameType: 'CONNECT_FOUR', isPublic: false, boardState: initialBoard('CONNECT_FOUR'), player1Id: 1 },
  });
});

test('joinGame valida la partida antes de unir al jugador 2', async () => {
  await assert.rejects(makePrisma(null).service.joinGame(3, GAME_ID), NotFoundException);
  await assert.rejects(
    makePrisma(baseGame({ status: GameStatus.FINISHED })).service.joinGame(3, GAME_ID),
    /La partida ya terminó/,
  );
  await assert.rejects(makePrisma().service.joinGame(1, GAME_ID), /Ya eres el jugador 1/);
  await assert.rejects(makePrisma().service.joinGame(2, GAME_ID), /Ya estás unido/);
  await assert.rejects(makePrisma().service.joinGame(3, GAME_ID), /ya tiene jugador 2/);

  const waiting = baseGame({ status: GameStatus.WAITING, player2Id: null });
  const { service, calls } = makePrisma(waiting);
  const res = await service.joinGame(3, GAME_ID);
  assert.deepStrictEqual(calls.updateMany[0], {
    where: { id: GAME_ID, player2Id: null, status: GameStatus.WAITING },
    data: { player2Id: 3, status: GameStatus.PLAYING },
  });
  assert.deepStrictEqual(res, {
    gameId: GAME_ID,
    gameType: 'TIC_TAC_TOE',
    status: GameStatus.PLAYING,
    message: '¡Te uniste a la partida!',
  });

  // Otro usuario ocupó el hueco entre la lectura y la escritura.
  await assert.rejects(makePrisma(waiting, { updatedCount: 0 }).service.joinGame(3, GAME_ID), ConflictException);
});

test('getGame revoca las partidas terminadas salvo para ver el resultado final', async () => {
  const finished = baseGame({ status: GameStatus.FINISHED, winnerId: 1 });
  await assert.rejects(makePrisma(finished).service.getGame(GAME_ID, 1), GoneException);
  await assert.rejects(makePrisma(finished).service.getGame(GAME_ID, 9, true), ForbiddenException);
  const res = await makePrisma(finished).service.getGame(GAME_ID, 2, true);
  assert.deepStrictEqual([res.status, res.isMyTurn, res.winnerId], [GameStatus.FINISHED, false, 1]);
});

test('getGame solo lo ven los jugadores y calcula el turno', async () => {
  await assert.rejects(makePrisma(null).service.getGame(GAME_ID, 1), NotFoundException);
  await assert.rejects(makePrisma().service.getGame(GAME_ID, 9), /No tienes permiso para ver esta partida/);

  const updatedAt = new Date(5);
  const withPlayers = baseGame({
    updatedAt,
    player1: { id: 1, username: 'ana' },
    player2: { id: 2, username: 'bob' },
  });
  const res = await makePrisma(withPlayers).service.getGame(GAME_ID, 1);
  assert.strictEqual(res.isMyTurn, true);
  assert.strictEqual(res.myIndex, 0);
  assert.strictEqual(res.updatedAt, updatedAt);
  assert.deepStrictEqual(res.players, {
    player1: { id: 1, username: 'ana' },
    player2: { id: 2, username: 'bob' },
  });
  assert.strictEqual((await makePrisma(withPlayers).service.getGame(GAME_ID, 2)).isMyTurn, false);

  const turnTwo = baseGame({ currentTurn: 1, player1: null, player2: null });
  const res2 = await makePrisma(turnTwo).service.getGame(GAME_ID, 2);
  assert.strictEqual(res2.isMyTurn, true);
  assert.strictEqual(res2.myIndex, 1);
  assert.deepStrictEqual(res2.players, { player1: null, player2: null });

  // Una partida en espera o terminada nunca es "tu turno".
  const waiting = baseGame({ status: GameStatus.WAITING, player2Id: null });
  assert.strictEqual((await makePrisma(waiting).service.getGame(GAME_ID, 1)).isMyTurn, false);
});

test('submitMove valida estado, jugador, turno y tipo de juego', async () => {
  const move = { gameId: GAME_ID, position: 4 } as SubmitMoveDto;
  await assert.rejects(makePrisma(null).service.submitMove(1, move), NotFoundException);
  await assert.rejects(makePrisma().service.submitMove(9, move), ForbiddenException);
  await assert.rejects(
    makePrisma(baseGame({ status: GameStatus.WAITING })).service.submitMove(1, move),
    /no está en juego/,
  );
  await assert.rejects(makePrisma().service.submitMove(2, move), /No es tu turno/);
  await assert.rejects(
    makePrisma(baseGame({ gameType: 'SOLITAIRE' })).service.submitMove(1, move),
    /no tiene modo online/,
  );
  const occupied = baseGame({ boardState: { ...initialBoard('TIC_TAC_TOE'), cells: ['', '', '', '', 'O', '', '', '', ''] } });
  await assert.rejects(makePrisma(occupied).service.submitMove(1, move), BadRequestException);
});

test('submitMove aplica la jugada en el servidor y pasa el turno', async () => {
  const { service, calls } = makePrisma();
  const res = await service.submitMove(1, { gameId: GAME_ID, position: 4 } as SubmitMoveDto);
  const expectedBoard = { cells: ['', '', '', '', 'X', '', '', '', ''], turn: 'O', done: false, winner: null };
  assert.deepStrictEqual(calls.updateMany[0], {
    where: { id: GAME_ID, currentTurn: 0, status: GameStatus.PLAYING },
    data: { boardState: expectedBoard, currentTurn: 1, status: GameStatus.PLAYING },
  });
  assert.deepStrictEqual(res, {
    message: 'Jugada registrada con éxito',
    boardState: expectedBoard,
    status: GameStatus.PLAYING,
    isMyTurn: false,
  });
});

test('submitMove cierra la partida cuando alguien gana', async () => {
  const almost = baseGame({
    gameType: 'CONNECT_FOUR',
    currentTurn: 1,
    boardState: {
      ...initialBoard('CONNECT_FOUR'),
      turn: 'yellow',
      cells: [
        ['', '', '', '', '', '', ''],
        ['', '', '', '', '', '', ''],
        ['', '', '', '', '', '', ''],
        ['yellow', '', '', '', '', '', ''],
        ['yellow', '', '', '', '', '', ''],
        ['yellow', 'red', 'red', 'red', '', '', ''],
      ],
    },
  });
  const { service, calls } = makePrisma(almost);
  const res = await service.submitMove(2, { gameId: GAME_ID, position: 0 } as SubmitMoveDto);
  assert.strictEqual(res.status, GameStatus.FINISHED);
  assert.strictEqual((res.boardState as { winner: string }).winner, 'yellow');
  const update = calls.updateMany[0] as {
    data: { currentTurn: number; status: GameStatus; winnerId: number | null; finishedAt: Date };
  };
  assert.strictEqual(update.data.status, GameStatus.FINISHED);
  assert.strictEqual(update.data.currentTurn, 1);
  assert.strictEqual(update.data.winnerId, 2);
  assert.ok(update.data.finishedAt instanceof Date);
});

test('submitMove guarda el empate sin ganador', async () => {
  // X O X / X O O / O X _  → X juega en 8 y empata
  const board = { ...initialBoard('TIC_TAC_TOE'), cells: ['X', 'O', 'X', 'X', 'O', 'O', 'O', 'X', ''] };
  const { service, calls } = makePrisma(baseGame({ boardState: board }));
  const res = await service.submitMove(1, { gameId: GAME_ID, position: 8 } as SubmitMoveDto);
  assert.strictEqual(res.status, GameStatus.FINISHED);
  const update = calls.updateMany[0] as { data: { winnerId: number | null } };
  assert.strictEqual(update.data.winnerId, null);
});

test('submitMove en damas: la captura en cadena mantiene el turno', async () => {
  // Roja en 45 salta la negra de 36 (cae en 27) y aún puede saltar la de 20 (cae en 13).
  const cells: Array<{ side: string; king: boolean } | null> = new Array(64).fill(null);
  cells[45] = { side: 'red', king: false };
  cells[36] = { side: 'black', king: false };
  cells[20] = { side: 'black', king: false };
  cells[0] = { side: 'black', king: false };
  const game = baseGame({ gameType: 'CHECKERS', boardState: { ...initialBoard('CHECKERS'), cells } });
  const { service, calls } = makePrisma(game);
  const res = await service.submitMove(1, { gameId: GAME_ID, position: 27, from: 45 } as SubmitMoveDto);
  const update = calls.updateMany[0] as { data: { currentTurn: number; status: GameStatus } };
  assert.strictEqual(update.data.currentTurn, 0);
  assert.strictEqual(update.data.status, GameStatus.PLAYING);
  assert.strictEqual(res.isMyTurn, true);
  assert.strictEqual((res.boardState as { chainFrom: number }).chainFrom, 27);

  await assert.rejects(
    makePrisma(game).service.submitMove(1, { gameId: GAME_ID, position: 27 } as SubmitMoveDto),
    /casilla de origen/,
  );
});

test('submitMove en ajedrez: valida en el servidor, corona y cierra la partida con mate', async () => {
  // Blancas: peón en a7 que corona; negras: rey en h8 y peón en h7 para que no sea ahogado.
  const cells: string[] = new Array(64).fill('');
  cells[8] = 'P'; // a7
  cells[63] = 'K'; // h1
  cells[7] = 'k'; // h8
  cells[15] = 'p'; // h7
  cells[14] = 'p'; // g7
  const board = { ...initialBoard('CHESS'), cells, castling: { K: false, Q: false, k: false, q: false } };
  const game = baseGame({ gameType: 'CHESS', boardState: board });

  const { service, calls } = makePrisma(game);
  const res = await service.submitMove(1, { gameId: GAME_ID, position: 0, from: 8, promotion: 'r' } as SubmitMoveDto);
  const after = res.boardState as { cells: string[]; reason: string; winner: string };
  assert.strictEqual(after.cells[0], 'R');
  assert.strictEqual(after.reason, 'checkmate', 'mate del pasillo');
  assert.strictEqual(res.status, GameStatus.FINISHED);
  const update = calls.updateMany[0] as { data: { winnerId: number | null } };
  assert.strictEqual(update.data.winnerId, 1);

  await assert.rejects(
    makePrisma(game).service.submitMove(1, { gameId: GAME_ID, position: 0 } as SubmitMoveDto),
    /casilla de origen/,
  );
  await assert.rejects(
    makePrisma(game).service.submitMove(1, { gameId: GAME_ID, position: 16, from: 63 } as SubmitMoveDto),
    BadRequestException,
  );
});

test('submitMove no pisa una jugada concurrente', async () => {
  const { service } = makePrisma(baseGame(), { updatedCount: 0 });
  await assert.rejects(service.submitMove(1, { gameId: GAME_ID, position: 0 } as SubmitMoveDto), ConflictException);
});

test('resignGame da la victoria al rival y guarda el ganador', async () => {
  await assert.rejects(makePrisma(null).service.resignGame(GAME_ID, 1), NotFoundException);
  await assert.rejects(makePrisma().service.resignGame(GAME_ID, 9), ForbiddenException);
  await assert.rejects(
    makePrisma(baseGame({ status: GameStatus.FINISHED })).service.resignGame(GAME_ID, 1),
    /ya terminó/,
  );

  const { service, calls } = makePrisma();
  assert.deepStrictEqual(await service.resignGame(GAME_ID, 1), {
    message: 'Partida finalizada por abandono',
    winner: 'bob',
  });
  const update = calls.updateMany[0] as { where: unknown; data: { status: GameStatus; winnerId: number } };
  assert.deepStrictEqual(update.where, { id: GAME_ID, status: GameStatus.PLAYING });
  assert.deepStrictEqual([update.data.status, update.data.winnerId], [GameStatus.FINISHED, 2]);

  assert.strictEqual((await makePrisma().service.resignGame(GAME_ID, 2)).winner, 'ana');
  const ghost = makePrisma(baseGame(), { users: {} });
  assert.strictEqual((await ghost.service.resignGame(GAME_ID, 1)).winner, null);
  await assert.rejects(makePrisma(baseGame(), { updatedCount: 0 }).service.resignGame(GAME_ID, 1), ConflictException);
});

test('resignGame sin rival cancela la partida sin ganador', async () => {
  const alone = makePrisma(baseGame({ status: GameStatus.WAITING, player2Id: null }));
  assert.deepStrictEqual(await alone.service.resignGame(GAME_ID, 1), { message: 'Partida cancelada', winner: null });
  const update = alone.calls.updateMany[0] as { data: { winnerId: number | null } };
  assert.strictEqual(update.data.winnerId, null);
});

test('getActiveGames etiqueta a los jugadores', async () => {
  const updatedAt = new Date(0);
  const games = [
    baseGame({ id: 'a', player1Id: 1, player2Id: 2, updatedAt }),
    baseGame({ id: 'b', player1Id: 3, player2Id: 1, updatedAt }),
    baseGame({ id: 'c', player1Id: 1, player2Id: null, updatedAt }),
  ];
  const { service, calls } = makePrisma(null, { games, users: { 2: 'bob', 3: 'carla' } });
  const res = await service.getActiveGames(1);
  assert.deepStrictEqual(calls.findMany[0], {
    where: { status: GameStatus.PLAYING, OR: [{ player1Id: 1 }, { player2Id: 1 }] },
    orderBy: { updatedAt: 'desc' },
  });
  assert.deepStrictEqual(
    res.map((g) => [g.gameId, g.isPlayer1, g.players]),
    [
      ['a', true, { player1: 'Tú', player2: 'bob' }],
      ['b', false, { player1: 'carla', player2: 'Tú' }],
      ['c', true, { player1: 'Tú', player2: 'Esperando...' }],
    ],
  );
});

test('sendMessage solo lo pueden usar los jugadores y recorta el texto', async () => {
  const dto = { message: '  hola  ' } as SendMessageDto;
  await assert.rejects(makePrisma(null).service.sendMessage(1, GAME_ID, dto), NotFoundException);
  await assert.rejects(makePrisma().service.sendMessage(9, GAME_ID, dto), ForbiddenException);
  await assert.rejects(
    makePrisma().service.sendMessage(1, GAME_ID, { message: '   ' } as SendMessageDto),
    /El mensaje está vacío/,
  );

  const { service, calls } = makePrisma();
  assert.deepStrictEqual(await service.sendMessage(2, GAME_ID, dto), { id: 1, message: 'hola' });
  assert.deepStrictEqual(calls.chatCreate[0], {
    data: { gameId: GAME_ID, userId: 2, message: 'hola' },
    include: { user: { select: { id: true, username: true } } },
  });
});

test('getMessages solo lo pueden ver los jugadores', async () => {
  await assert.rejects(makePrisma(null).service.getMessages(GAME_ID, 1), NotFoundException);
  await assert.rejects(makePrisma().service.getMessages(GAME_ID, 9), ForbiddenException);

  const { service, calls } = makePrisma();
  assert.deepStrictEqual(await service.getMessages(GAME_ID, 1), [{ id: 1 }]);
  assert.deepStrictEqual(calls.chatFindMany[0], {
    where: { gameId: GAME_ID },
    include: { user: { select: { id: true, username: true } } },
    orderBy: { createdAt: 'asc' },
  });
});

test('GamesController delega en el servicio con el usuario autenticado', async () => {
  const calls: Record<string, unknown[]> = {};
  const record = (name: string) => async (...args: unknown[]) => {
    calls[name] = args;
    return name;
  };
  const service = {
    createGame: record('createGame'),
    joinGame: record('joinGame'),
    getGame: record('getGame'),
    submitMove: record('submitMove'),
    resignGame: record('resignGame'),
    getActiveGames: record('getActiveGames'),
    sendMessage: record('sendMessage'),
    getMessages: record('getMessages'),
    findMatch: record('findMatch'),
    getStats: record('getStats'),
  };
  const controller = new GamesController(service as never);
  const req = { user: { id: 4 } };
  const create = { gameType: 'TIC_TAC_TOE' } as CreateGameDto;
  const move = { gameId: GAME_ID, position: 3 } as SubmitMoveDto;
  const message = { message: 'hola' } as SendMessageDto;

  assert.strictEqual(await controller.createGame(req, create), 'createGame');
  assert.deepStrictEqual(calls.createGame, [4, create]);
  await controller.joinGame(req, GAME_ID);
  assert.deepStrictEqual(calls.joinGame, [4, GAME_ID]);
  await controller.getGame(req, GAME_ID);
  assert.deepStrictEqual(calls.getGame, [GAME_ID, 4, false]);
  await controller.getGame(req, GAME_ID, '1');
  assert.deepStrictEqual(calls.getGame, [GAME_ID, 4, true]);
  await controller.findMatch(req, { gameType: 'CONNECT_FOUR', waitingGameId: GAME_ID } as FindMatchDto);
  assert.deepStrictEqual(calls.findMatch, [4, 'CONNECT_FOUR', GAME_ID]);
  await controller.getStats(req);
  assert.deepStrictEqual(calls.getStats, [4]);
  await controller.submitMove(req, move);
  assert.deepStrictEqual(calls.submitMove, [4, move]);
  await controller.resignGame(req, GAME_ID);
  assert.deepStrictEqual(calls.resignGame, [GAME_ID, 4]);
  await controller.getActiveGames(req);
  assert.deepStrictEqual(calls.getActiveGames, [4]);
  await controller.sendMessage(req, GAME_ID, message);
  assert.deepStrictEqual(calls.sendMessage, [4, GAME_ID, message]);
  await controller.getMessages(req, GAME_ID);
  assert.deepStrictEqual(calls.getMessages, [GAME_ID, 4]);
});

test('GamesController está protegido con JwtAuthGuard', () => {
  assert.deepStrictEqual(Reflect.getMetadata(GUARDS_METADATA, GamesController), [JwtAuthGuard]);
});

test('GamesController tiene un límite de peticiones propio, más alto que el global', () => {
  assert.strictEqual(Reflect.getMetadata('THROTTLER:LIMITdefault', GamesController), GAMES_RATE_LIMIT.default.limit);
  assert.strictEqual(Reflect.getMetadata('THROTTLER:TTLdefault', GamesController), GAMES_RATE_LIMIT.default.ttl);
});

test('GamesModule registra controlador y servicio', () => {
  assert.deepStrictEqual(Reflect.getMetadata('controllers', GamesModule), [GamesController]);
  assert.deepStrictEqual(Reflect.getMetadata('providers', GamesModule), [GamesService]);
});

test('los DTO validan la entrada', async () => {
  assert.ok(new JoinGameDto());
  assert.deepStrictEqual(await errorsFor(CreateGameDto, { gameType: 'TIC_TAC_TOE' }), []);
  assert.deepStrictEqual(await errorsFor(CreateGameDto, { gameType: 'CHESS' }), []);
  assert.deepStrictEqual(await errorsFor(CreateGameDto, { gameType: 'MEMORY' }), ['gameType']);

  assert.deepStrictEqual(await errorsFor(SubmitMoveDto, { gameId: GAME_ID, position: 0 }), []);
  assert.deepStrictEqual(await errorsFor(SubmitMoveDto, { gameId: 'x', position: -1 }), ['gameId', 'position']);
  assert.deepStrictEqual(await errorsFor(SubmitMoveDto, { gameId: GAME_ID, position: 1.5 }), ['position']);
  assert.deepStrictEqual(await errorsFor(SubmitMoveDto, { gameId: GAME_ID, position: 0, from: 8, promotion: 'n' }), []);
  assert.deepStrictEqual(await errorsFor(SubmitMoveDto, { gameId: GAME_ID, position: 0, from: 64, promotion: 'k' }), [
    'from',
    'promotion',
  ]);

  assert.deepStrictEqual(await errorsFor(FindMatchDto, { gameType: 'CONNECT_FOUR' }), []);
  assert.deepStrictEqual(await errorsFor(FindMatchDto, { gameType: 'SOLITAIRE', waitingGameId: 'x' }), [
    'gameType',
    'waitingGameId',
  ]);

  assert.deepStrictEqual(await errorsFor(SendMessageDto, { message: 'hola' }), []);
  assert.deepStrictEqual(await errorsFor(SendMessageDto, { message: '' }), ['message']);
  assert.deepStrictEqual(await errorsFor(SendMessageDto, { message: 'a'.repeat(501) }), ['message']);
});
