import { test } from 'node:test';
import * as assert from 'node:assert';
import 'reflect-metadata';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { GameStatus } from '@prisma/client';
import { GamesService } from './games.service';
import { GamesController } from './games.controller';
import { GamesModule } from './games.module';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreateGameDto } from './dto/create-game.dto';
import { JoinGameDto } from './dto/join-game.dto';
import { SendMessageDto } from './dto/send-message.dto';
import { SubmitMoveDto } from './dto/submit-move.dto';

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
  player1?: { id: number; username: string } | null;
  player2?: { id: number; username: string } | null;
};

function baseGame(overrides: Partial<Game> = {}): Game {
  return {
    id: GAME_ID,
    gameType: 'TIC_TAC_TOE',
    status: GameStatus.PLAYING,
    boardState: { cells: [] },
    currentTurn: 0,
    player1Id: 1,
    player2Id: 2,
    ...overrides,
  };
}

function makePrisma(game: Game | null = baseGame(), extra: { games?: Game[]; users?: Record<number, string> } = {}) {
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

test('createGame guarda la partida con el tablero parseado', async () => {
  const { service, calls } = makePrisma();
  const res = await service.createGame(1, { gameType: 'TIC_TAC_TOE', boardState: '{"cells":[]}' } as CreateGameDto);
  assert.deepStrictEqual(res, {
    gameId: GAME_ID,
    status: GameStatus.WAITING,
    message: 'Partida creada. Esperando jugador 2...',
  });
  assert.deepStrictEqual(calls.create[0], {
    data: { gameType: 'TIC_TAC_TOE', boardState: { cells: [] }, player1Id: 1 },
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

  const { service, calls } = makePrisma(baseGame({ status: GameStatus.WAITING, player2Id: null }));
  const res = await service.joinGame(3, GAME_ID);
  assert.deepStrictEqual(calls.update[0], {
    where: { id: GAME_ID },
    data: { player2Id: 3, status: GameStatus.PLAYING },
  });
  assert.strictEqual(res.status, GameStatus.PLAYING);
});

test('getGame solo lo ven los jugadores y calcula el turno', async () => {
  await assert.rejects(makePrisma(null).service.getGame(GAME_ID, 1), NotFoundException);
  await assert.rejects(makePrisma().service.getGame(GAME_ID, 9), ForbiddenException);

  const withPlayers = baseGame({ player1: { id: 1, username: 'ana' }, player2: { id: 2, username: 'bob' } });
  const res = await makePrisma(withPlayers).service.getGame(GAME_ID, 1);
  assert.strictEqual(res.isMyTurn, true);
  assert.deepStrictEqual(res.players, {
    player1: { id: 1, username: 'ana' },
    player2: { id: 2, username: 'bob' },
  });

  const turnTwo = baseGame({ currentTurn: 1, player1: null, player2: null });
  const res2 = await makePrisma(turnTwo).service.getGame(GAME_ID, 2);
  assert.strictEqual(res2.isMyTurn, true);
  assert.deepStrictEqual(res2.players, { player1: null, player2: null });
});

test('submitMove valida estado, jugador y turno', async () => {
  const move = { gameId: GAME_ID, moveData: { boardState: { cells: ['X'] } } } as SubmitMoveDto;
  await assert.rejects(makePrisma(null).service.submitMove(1, move), NotFoundException);
  await assert.rejects(
    makePrisma(baseGame({ status: GameStatus.WAITING })).service.submitMove(1, move),
    BadRequestException,
  );
  await assert.rejects(makePrisma().service.submitMove(9, move), ForbiddenException);
  await assert.rejects(makePrisma().service.submitMove(2, move), /No es tu turno/);
});

test('submitMove guarda el tablero y pasa el turno', async () => {
  const { service, calls } = makePrisma();
  const res = await service.submitMove(1, {
    gameId: GAME_ID,
    moveData: '{"boardState":{"cells":["X"]}}',
  } as SubmitMoveDto);
  assert.deepStrictEqual(calls.update[0], {
    where: { id: GAME_ID },
    data: { boardState: { cells: ['X'] }, currentTurn: 1 },
  });
  assert.deepStrictEqual(res, {
    message: 'Jugada registrada con éxito',
    boardState: { cells: ['X'] },
    newTurn: 'player2',
  });

  const second = makePrisma(baseGame({ currentTurn: 1 }));
  const res2 = await second.service.submitMove(2, { gameId: GAME_ID, moveData: {} } as SubmitMoveDto);
  assert.deepStrictEqual(second.calls.update[0], {
    where: { id: GAME_ID },
    data: { boardState: { cells: [] }, currentTurn: 0 },
  });
  assert.strictEqual(res2.newTurn, 'player1');
});

test('resignGame termina la partida y devuelve el ganador', async () => {
  await assert.rejects(makePrisma(null).service.resignGame(GAME_ID, 1), NotFoundException);
  await assert.rejects(makePrisma().service.resignGame(GAME_ID, 9), ForbiddenException);

  const { service, calls } = makePrisma();
  assert.deepStrictEqual(await service.resignGame(GAME_ID, 1), {
    message: 'Partida finalizada por abandono',
    winner: 'bob',
  });
  assert.deepStrictEqual(calls.update[0], { where: { id: GAME_ID }, data: { status: GameStatus.FINISHED } });

  assert.strictEqual((await makePrisma().service.resignGame(GAME_ID, 2)).winner, 'ana');
  const alone = makePrisma(baseGame({ player2Id: null }));
  assert.strictEqual((await alone.service.resignGame(GAME_ID, 1)).winner, null);
  const ghost = makePrisma(baseGame(), { users: {} });
  assert.strictEqual((await ghost.service.resignGame(GAME_ID, 1)).winner, null);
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

test('sendMessage solo lo pueden usar los jugadores', async () => {
  const dto = { gameId: GAME_ID, message: 'hola' } as SendMessageDto;
  await assert.rejects(makePrisma(null).service.sendMessage(1, dto), NotFoundException);
  await assert.rejects(makePrisma().service.sendMessage(9, dto), ForbiddenException);

  const { service, calls } = makePrisma();
  assert.deepStrictEqual(await service.sendMessage(2, dto), { id: 1, message: 'hola' });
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
  };
  const controller = new GamesController(service as never);
  const req = { user: { id: 4 } };
  const create = { gameType: 'TIC_TAC_TOE', boardState: '{}' } as CreateGameDto;
  const move = { gameId: GAME_ID, moveData: {} } as SubmitMoveDto;

  assert.strictEqual(await controller.createGame(req, create), 'createGame');
  assert.deepStrictEqual(calls.createGame, [4, create]);
  await controller.joinGame(req, GAME_ID);
  assert.deepStrictEqual(calls.joinGame, [4, GAME_ID]);
  await controller.getGame(req, GAME_ID);
  assert.deepStrictEqual(calls.getGame, [GAME_ID, 4]);
  await controller.submitMove(req, move);
  assert.deepStrictEqual(calls.submitMove, [4, move]);
  await controller.resignGame(req, GAME_ID);
  assert.deepStrictEqual(calls.resignGame, [GAME_ID, 4]);
  await controller.getActiveGames(req);
  assert.deepStrictEqual(calls.getActiveGames, [4]);
  await controller.sendMessage(req, GAME_ID, { message: 'hola' } as SendMessageDto);
  assert.deepStrictEqual(calls.sendMessage, [4, { message: 'hola', gameId: GAME_ID }]);
  await controller.getMessages(req, GAME_ID);
  assert.deepStrictEqual(calls.getMessages, [GAME_ID, 4]);
});

test('GamesController está protegido con JwtAuthGuard', () => {
  assert.deepStrictEqual(Reflect.getMetadata(GUARDS_METADATA, GamesController), [JwtAuthGuard]);
});

test('GamesModule registra controlador y servicio', () => {
  assert.deepStrictEqual(Reflect.getMetadata('controllers', GamesModule), [GamesController]);
  assert.deepStrictEqual(Reflect.getMetadata('providers', GamesModule), [GamesService]);
});

test('los DTO se pueden instanciar', () => {
  assert.ok(new CreateGameDto());
  assert.ok(new JoinGameDto());
  assert.ok(new SendMessageDto());
  assert.ok(new SubmitMoveDto());
});
