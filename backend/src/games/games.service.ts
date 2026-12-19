import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Game, GameStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateGameDto } from './dto/create-game.dto';
import { SubmitMoveDto } from './dto/submit-move.dto';
import { SendMessageDto } from './dto/send-message.dto';
import {
  applyMove,
  initialBoard,
  isOnlineGameType,
  ONLINE_GAME_TYPES,
  OnlineBoard,
  OnlineGameType,
  turnIndex,
} from './game-rules';

const USER_SUMMARY = { select: { id: true, username: true } } as const;

/**
 * Una partida pública en espera se considera abandonada si su creador no ha dado
 * señales de vida (volver a llamar a matchmaking) en este tiempo.
 */
export const MATCHMAKING_STALE_MS = 30_000;
/** Cuántas partidas en espera se intentan antes de crear una nueva. */
const MATCHMAKING_CANDIDATES = 3;

export type GameStats = Record<OnlineGameType, { wins: number; losses: number; draws: number }>;

@Injectable()
export class GamesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Busca la partida o lanza 404. */
  private async findGame(gameId: string): Promise<Game> {
    const game = await this.prisma.game.findUnique({ where: { id: gameId } });
    if (!game) {
      throw new NotFoundException('Partida no encontrada');
    }
    return game;
  }

  /** Devuelve 0 (jugador 1) o 1 (jugador 2), o lanza 403 si el usuario no juega la partida. */
  private playerIndex(game: Pick<Game, 'player1Id' | 'player2Id'>, userId: number, action: string): 0 | 1 {
    if (game.player1Id === userId) return 0;
    if (game.player2Id === userId) return 1;
    throw new ForbiddenException(`No tienes permiso para ${action} esta partida`);
  }

  private newGameData(userId: number, gameType: OnlineGameType, isPublic: boolean) {
    return {
      gameType,
      isPublic,
      boardState: initialBoard(gameType) as unknown as Prisma.InputJsonValue,
      player1Id: userId,
    };
  }

  async createGame(userId: number, dto: CreateGameDto) {
    const game = await this.prisma.game.create({ data: this.newGameData(userId, dto.gameType, false) });

    return {
      gameId: game.id,
      gameType: dto.gameType,
      status: game.status,
      message: 'Partida creada. Esperando jugador 2...',
    };
  }

  /** Ocupa el hueco del jugador 2 solo si sigue libre. Devuelve true si lo consiguió. */
  private async claimSeat(gameId: string, userId: number): Promise<boolean> {
    const { count } = await this.prisma.game.updateMany({
      where: { id: gameId, player2Id: null, status: GameStatus.WAITING },
      data: { player2Id: userId, status: GameStatus.PLAYING },
    });
    return count > 0;
  }

  async joinGame(userId: number, gameId: string) {
    const game = await this.findGame(gameId);

    if (game.status === GameStatus.FINISHED) {
      throw new BadRequestException('La partida ya terminó');
    }
    if (game.player1Id === userId) {
      throw new BadRequestException('Ya eres el jugador 1 de esta partida');
    }
    if (game.player2Id === userId) {
      throw new BadRequestException('Ya estás unido a esta partida');
    }
    if (game.player2Id) {
      throw new BadRequestException('La partida ya tiene jugador 2');
    }

    if (!(await this.claimSeat(gameId, userId))) {
      throw new ConflictException('La partida ya tiene jugador 2');
    }

    return {
      gameId,
      gameType: game.gameType,
      status: GameStatus.PLAYING,
      message: '¡Te uniste a la partida!',
    };
  }

  /**
   * Busca rival. Nunca entra en una partida a medias ni terminada: solo ocupa el hueco libre
   * de una partida pública en espera cuyo creador sigue conectado. Si no hay ninguna, crea
   * una y el cliente vuelve a llamar cada pocos segundos (eso la mantiene viva). Si mientras
   * espera aparece otra partida en espera más antigua, cancela la suya y se une a esa, para
   * que dos personas que buscan a la vez no se queden esperando cada una en su partida.
   */
  async findMatch(userId: number, gameType: OnlineGameType, waitingGameId?: string) {
    const now = new Date();

    // Si alguien se unió a la partida en la que esperaba, ya hay emparejamiento.
    if (waitingGameId) {
      const waiting = await this.prisma.game.findUnique({ where: { id: waitingGameId } });
      if (waiting?.player1Id === userId && waiting.isPublic && waiting.status === GameStatus.PLAYING) {
        return { gameId: waiting.id, gameType, status: GameStatus.PLAYING, matched: true };
      }
    }

    // Las partidas públicas en espera sin señales de vida se cancelan (no cuentan en estadísticas).
    await this.prisma.game.updateMany({
      where: {
        status: GameStatus.WAITING,
        isPublic: true,
        updatedAt: { lt: new Date(now.getTime() - MATCHMAKING_STALE_MS) },
      },
      data: { status: GameStatus.FINISHED, finishedAt: now },
    });

    let mine = await this.prisma.game.findFirst({
      where: { player1Id: userId, gameType, isPublic: true, status: GameStatus.WAITING },
    });

    const candidates = await this.prisma.game.findMany({
      where: {
        gameType,
        isPublic: true,
        status: GameStatus.WAITING,
        player2Id: null,
        player1Id: { not: userId },
        ...(mine ? { createdAt: { lt: mine.createdAt } } : {}),
      },
      orderBy: { createdAt: 'asc' },
      take: MATCHMAKING_CANDIDATES,
    });

    if (mine && candidates.length > 0) {
      // Se cancela la propia antes de unirse a otra. Si no se puede, alguien acaba de unirse a ella.
      const { count } = await this.prisma.game.updateMany({
        where: { id: mine.id, status: GameStatus.WAITING, player2Id: null },
        data: { status: GameStatus.FINISHED, finishedAt: now },
      });
      if (count === 0) {
        return { gameId: mine.id, gameType, status: GameStatus.PLAYING, matched: true };
      }
      mine = null;
    }

    for (const candidate of candidates) {
      if (await this.claimSeat(candidate.id, userId)) {
        return { gameId: candidate.id, gameType, status: GameStatus.PLAYING, matched: true };
      }
    }

    if (mine) {
      // Sigue esperando: se renueva updatedAt para que no se considere abandonada.
      const touched = await this.prisma.game.update({ where: { id: mine.id }, data: { isPublic: true } });
      const matched = touched.status === GameStatus.PLAYING;
      return { gameId: mine.id, gameType, status: touched.status, matched };
    }

    const created = await this.prisma.game.create({ data: this.newGameData(userId, gameType, true) });
    return { gameId: created.id, gameType, status: GameStatus.WAITING, matched: false };
  }

  /**
   * Estado de la partida. Una partida terminada ya no se puede abrir por código (410):
   * solo se devuelve con `final = true`, que usa quien estaba dentro al terminar.
   */
  async getGame(gameId: string, userId: number, final = false) {
    const game = await this.prisma.game.findUnique({
      where: { id: gameId },
      include: { player1: USER_SUMMARY, player2: USER_SUMMARY },
    });

    if (!game) {
      throw new NotFoundException('Partida no encontrada');
    }

    const myIndex = this.playerIndex(game, userId, 'ver');

    if (game.status === GameStatus.FINISHED && !final) {
      throw new GoneException('La partida ya terminó');
    }

    return {
      gameId: game.id,
      gameType: game.gameType,
      status: game.status,
      isPublic: game.isPublic,
      boardState: game.boardState,
      currentTurn: game.currentTurn,
      myIndex,
      isMyTurn: game.status === GameStatus.PLAYING && game.currentTurn === myIndex,
      winnerId: game.winnerId,
      updatedAt: game.updatedAt,
      players: {
        player1: game.player1 ? { id: game.player1.id, username: game.player1.username } : null,
        player2: game.player2 ? { id: game.player2.id, username: game.player2.username } : null,
      },
    };
  }

  async submitMove(userId: number, dto: SubmitMoveDto) {
    const game = await this.findGame(dto.gameId);
    const myIndex = this.playerIndex(game, userId, 'realizar jugadas en');

    if (game.status !== GameStatus.PLAYING) {
      throw new BadRequestException('La partida no está en juego');
    }
    if (game.currentTurn !== myIndex) {
      throw new BadRequestException('No es tu turno');
    }
    if (!isOnlineGameType(game.gameType)) {
      throw new BadRequestException('Este juego no tiene modo online');
    }

    const board = applyMove(game.gameType, game.boardState as unknown as OnlineBoard, dto.position, myIndex, dto.from, dto.promotion);
    // Normalmente pasa al rival, pero en damas una captura en cadena mantiene el turno.
    const nextTurn = board.done ? myIndex : turnIndex(game.gameType, board);

    // Actualización condicionada al turno leído: si otra petición se adelantó, no se pisa.
    const { count } = await this.prisma.game.updateMany({
      where: { id: game.id, currentTurn: myIndex, status: GameStatus.PLAYING },
      data: {
        boardState: board as unknown as Prisma.InputJsonValue,
        currentTurn: nextTurn,
        status: board.done ? GameStatus.FINISHED : GameStatus.PLAYING,
        ...(board.done ? { winnerId: board.winner ? userId : null, finishedAt: new Date() } : {}),
      },
    });
    if (count === 0) {
      throw new ConflictException('La partida cambió mientras jugabas. Vuelve a intentarlo.');
    }

    return {
      message: 'Jugada registrada con éxito',
      boardState: board,
      status: board.done ? GameStatus.FINISHED : GameStatus.PLAYING,
      isMyTurn: !board.done && nextTurn === myIndex,
    };
  }

  /**
   * Abandonar. Con la partida en juego, gana el rival. Si aún nadie se había unido,
   * la partida se cancela sin ganador y no cuenta en las estadísticas.
   */
  async resignGame(gameId: string, userId: number) {
    const game = await this.findGame(gameId);
    const myIndex = this.playerIndex(game, userId, 'abandonar');

    if (game.status === GameStatus.FINISHED) {
      throw new BadRequestException('La partida ya terminó');
    }

    const winnerId = myIndex === 0 ? game.player2Id : game.player1Id;
    const { count } = await this.prisma.game.updateMany({
      where: { id: gameId, status: game.status },
      data: { status: GameStatus.FINISHED, winnerId, finishedAt: new Date() },
    });
    if (count === 0) {
      throw new ConflictException('La partida cambió mientras salías. Vuelve a intentarlo.');
    }

    const winner = winnerId ? await this.prisma.user.findUnique({ where: { id: winnerId } }) : null;

    return {
      message: winnerId ? 'Partida finalizada por abandono' : 'Partida cancelada',
      winner: winner?.username || null,
    };
  }

  /**
   * Victorias, derrotas y empates por juego online. Solo cuentan las partidas terminadas
   * con rival. Empate = sin ganador y tablero terminado (las canceladas no cuentan).
   */
  async getStats(userId: number): Promise<GameStats> {
    const stats = Object.fromEntries(
      ONLINE_GAME_TYPES.map((type) => [type, { wins: 0, losses: 0, draws: 0 }]),
    ) as GameStats;

    const games = await this.prisma.game.findMany({
      where: {
        status: GameStatus.FINISHED,
        player2Id: { not: null },
        gameType: { in: [...ONLINE_GAME_TYPES] },
        OR: [{ player1Id: userId }, { player2Id: userId }],
      },
      select: { gameType: true, winnerId: true, boardState: true },
    });

    for (const game of games) {
      const entry = stats[game.gameType as OnlineGameType];
      const board = game.boardState as { done?: boolean } | null;
      if (game.winnerId === userId) entry.wins++;
      else if (game.winnerId) entry.losses++;
      else if (board?.done) entry.draws++;
    }

    return stats;
  }

  async getActiveGames(userId: number) {
    const games = await this.prisma.game.findMany({
      where: {
        status: GameStatus.PLAYING,
        OR: [{ player1Id: userId }, { player2Id: userId }],
      },
      orderBy: { updatedAt: 'desc' },
    });

    return Promise.all(
      games.map(async (game) => ({
        gameId: game.id,
        gameType: game.gameType,
        status: game.status,
        isPlayer1: game.player1Id === userId,
        players: {
          player1: await this.playerLabel(game.player1Id, userId),
          player2: await this.playerLabel(game.player2Id, userId),
        },
        updatedAt: game.updatedAt,
      })),
    );
  }

  private async playerLabel(playerId: number | null, userId: number) {
    if (playerId === userId) {
      return 'Tú';
    }
    if (!playerId) {
      return 'Esperando...';
    }
    const player = await this.prisma.user.findUnique({ where: { id: playerId } });
    return player?.username;
  }

  async sendMessage(userId: number, gameId: string, dto: SendMessageDto) {
    const game = await this.findGame(gameId);
    this.playerIndex(game, userId, 'enviar mensajes en');

    const message = dto.message.trim();
    if (!message) {
      throw new BadRequestException('El mensaje está vacío');
    }

    return this.prisma.chatMessage.create({
      data: { gameId, userId, message },
      include: { user: USER_SUMMARY },
    });
  }

  async getMessages(gameId: string, userId: number) {
    const game = await this.findGame(gameId);
    this.playerIndex(game, userId, 'ver los mensajes de');

    return this.prisma.chatMessage.findMany({
      where: { gameId },
      include: { user: USER_SUMMARY },
      orderBy: { createdAt: 'asc' },
    });
  }
}
