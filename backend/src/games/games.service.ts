import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Game, GameStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateGameDto } from './dto/create-game.dto';
import { SubmitMoveDto } from './dto/submit-move.dto';
import { SendMessageDto } from './dto/send-message.dto';
import { applyMove, initialBoard, isOnlineGameType, OnlineBoard } from './game-rules';

const USER_SUMMARY = { select: { id: true, username: true } } as const;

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

  async createGame(userId: number, dto: CreateGameDto) {
    const game = await this.prisma.game.create({
      data: {
        gameType: dto.gameType,
        boardState: initialBoard(dto.gameType) as unknown as Prisma.InputJsonValue,
        player1Id: userId,
      },
    });

    return {
      gameId: game.id,
      gameType: dto.gameType,
      status: game.status,
      message: 'Partida creada. Esperando jugador 2...',
    };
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

    // Solo se une si sigue libre: evita que dos usuarios ocupen el mismo hueco a la vez.
    const { count } = await this.prisma.game.updateMany({
      where: { id: gameId, player2Id: null, status: GameStatus.WAITING },
      data: { player2Id: userId, status: GameStatus.PLAYING },
    });
    if (count === 0) {
      throw new ConflictException('La partida ya tiene jugador 2');
    }

    return {
      gameId,
      gameType: game.gameType,
      status: GameStatus.PLAYING,
      message: '¡Te uniste a la partida!',
    };
  }

  async getGame(gameId: string, userId: number) {
    const game = await this.prisma.game.findUnique({
      where: { id: gameId },
      include: { player1: USER_SUMMARY, player2: USER_SUMMARY },
    });

    if (!game) {
      throw new NotFoundException('Partida no encontrada');
    }

    const myIndex = this.playerIndex(game, userId, 'ver');

    return {
      gameId: game.id,
      gameType: game.gameType,
      status: game.status,
      boardState: game.boardState,
      currentTurn: game.currentTurn,
      myIndex,
      isMyTurn: game.status === GameStatus.PLAYING && game.currentTurn === myIndex,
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

    const board = applyMove(game.gameType, game.boardState as unknown as OnlineBoard, dto.position, myIndex);
    const nextTurn = myIndex === 0 ? 1 : 0;

    // Actualización condicionada al turno leído: si otra petición se adelantó, no se pisa.
    const { count } = await this.prisma.game.updateMany({
      where: { id: game.id, currentTurn: myIndex, status: GameStatus.PLAYING },
      data: {
        boardState: board as unknown as Prisma.InputJsonValue,
        currentTurn: board.done ? myIndex : nextTurn,
        status: board.done ? GameStatus.FINISHED : GameStatus.PLAYING,
      },
    });
    if (count === 0) {
      throw new ConflictException('La partida cambió mientras jugabas. Vuelve a intentarlo.');
    }

    return {
      message: 'Jugada registrada con éxito',
      boardState: board,
      status: board.done ? GameStatus.FINISHED : GameStatus.PLAYING,
      isMyTurn: false,
    };
  }

  async resignGame(gameId: string, userId: number) {
    const game = await this.findGame(gameId);
    const myIndex = this.playerIndex(game, userId, 'abandonar');

    await this.prisma.game.update({
      where: { id: gameId },
      data: { status: GameStatus.FINISHED },
    });

    const winnerId = myIndex === 0 ? game.player2Id : game.player1Id;
    const winner = winnerId ? await this.prisma.user.findUnique({ where: { id: winnerId } }) : null;

    return {
      message: 'Partida finalizada por abandono',
      winner: winner?.username || null,
    };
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
