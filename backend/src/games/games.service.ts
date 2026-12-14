import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateGameDto } from './dto/create-game.dto';
import { SubmitMoveDto } from './dto/submit-move.dto';
import { SendMessageDto } from './dto/send-message.dto';
import { GameType, GameStatus } from '@prisma/client';

@Injectable()
export class GamesService {
  constructor(private readonly prisma: PrismaService) {}

  async createGame(userId: number, dto: CreateGameDto) {
    const game = await this.prisma.game.create({
      data: {
        gameType: dto.gameType as GameType,
        boardState: JSON.parse(dto.boardState),
        player1Id: userId,
      },
    });

    return {
      gameId: game.id,
      status: game.status,
      message: 'Partida creada. Esperando jugador 2...',
    };
  }

  async joinGame(userId: number, gameId: string) {
    const game = await this.prisma.game.findUnique({
      where: { id: gameId },
    });

    if (!game) {
      throw new NotFoundException('Partida no encontrada');
    }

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

    const updatedGame = await this.prisma.game.update({
      where: { id: gameId },
      data: {
        player2Id: userId,
        status: GameStatus.PLAYING,
      },
    });

    return {
      gameId: updatedGame.id,
      status: updatedGame.status,
      message: '¡Te uniste a la partida!',
    };
  }

  async getGame(gameId: string, userId: number) {
    const game = await this.prisma.game.findUnique({
      where: { id: gameId },
      include: {
        player1: { select: { id: true, username: true } },
        player2: { select: { id: true, username: true } },
      },
    });

    if (!game) {
      throw new NotFoundException('Partida no encontrada');
    }

    const isPlayer1 = game.player1Id === userId;
    const isPlayer2 = game.player2Id === userId;
    if (!isPlayer1 && !isPlayer2) {
      throw new ForbiddenException('No tienes permiso para ver esta partida');
    }

    return {
      gameId: game.id,
      gameType: game.gameType,
      status: game.status,
      boardState: game.boardState,
      currentTurn: game.currentTurn,
      isMyTurn: game.currentTurn === 0 ? isPlayer1 : isPlayer2,
      players: {
        player1: game.player1 ? { id: game.player1.id, username: game.player1.username } : null,
        player2: game.player2 ? { id: game.player2.id, username: game.player2.username } : null,
      },
    };
  }

  async submitMove(userId: number, dto: SubmitMoveDto) {
    const game = await this.prisma.game.findUnique({
      where: { id: dto.gameId },
    });

    if (!game) {
      throw new NotFoundException('Partida no encontrada');
    }

    if (game.status !== GameStatus.PLAYING) {
      throw new BadRequestException('La partida no está en juego');
    }

    const isPlayer1 = game.player1Id === userId;
    const isPlayer2 = game.player2Id === userId;
    if (!isPlayer1 && !isPlayer2) {
      throw new ForbiddenException('No tienes permiso para realizar jugadas en esta partida');
    }

    const expectedPlayerId = game.currentTurn === 0 ? game.player1Id : game.player2Id;
    if (userId !== expectedPlayerId) {
      throw new BadRequestException('No es tu turno');
    }

    const moveData = typeof dto.moveData === 'string' ? JSON.parse(dto.moveData) : dto.moveData;
    const updatedGame = await this.prisma.game.update({
      where: { id: dto.gameId },
      data: {
        boardState: moveData.boardState || game.boardState,
        currentTurn: game.currentTurn === 0 ? 1 : 0,
      },
    });

    return {
      message: 'Jugada registrada con éxito',
      boardState: updatedGame.boardState,
      newTurn: updatedGame.currentTurn === 0 ? 'player1' : 'player2',
    };
  }

  async resignGame(gameId: string, userId: number) {
    const game = await this.prisma.game.findUnique({
      where: { id: gameId },
    });

    if (!game) {
      throw new NotFoundException('Partida no encontrada');
    }

    const isPlayer1 = game.player1Id === userId;
    const isPlayer2 = game.player2Id === userId;

    if (!isPlayer1 && !isPlayer2) {
      throw new ForbiddenException('No tienes permiso para abandonar esta partida');
    }

    await this.prisma.game.update({
      where: { id: gameId },
      data: {
        status: GameStatus.FINISHED,
      },
    });

    const winnerId = isPlayer1 ? game.player2Id : game.player1Id;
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
        OR: [
          { player1Id: userId },
          { player2Id: userId },
        ],
      },
      orderBy: { updatedAt: 'desc' },
    });

    return Promise.all(games.map(async (game) => ({
      gameId: game.id,
      gameType: game.gameType,
      status: game.status,
      isPlayer1: game.player1Id === userId,
      players: {
        player1: await this.playerLabel(game.player1Id, userId),
        player2: await this.playerLabel(game.player2Id, userId),
      },
      updatedAt: game.updatedAt,
    })));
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

  async sendMessage(userId: number, dto: SendMessageDto) {
    const game = await this.prisma.game.findUnique({
      where: { id: dto.gameId },
    });

    if (!game) {
      throw new NotFoundException('Partida no encontrada');
    }

    const isPlayer1 = game.player1Id === userId;
    const isPlayer2 = game.player2Id === userId;
    if (!isPlayer1 && !isPlayer2) {
      throw new ForbiddenException('No tienes permiso para enviar mensajes en esta partida');
    }

    const message = await this.prisma.chatMessage.create({
      data: {
        gameId: dto.gameId,
        userId,
        message: dto.message,
      },
      include: {
        user: {
          select: { id: true, username: true },
        },
      },
    });

    return message;
  }

  async getMessages(gameId: string, userId: number) {
    const game = await this.prisma.game.findUnique({
      where: { id: gameId },
    });

    if (!game) {
      throw new NotFoundException('Partida no encontrada');
    }

    const isPlayer1 = game.player1Id === userId;
    const isPlayer2 = game.player2Id === userId;
    if (!isPlayer1 && !isPlayer2) {
      throw new ForbiddenException('No tienes permiso para ver los mensajes de esta partida');
    }

    return this.prisma.chatMessage.findMany({
      where: { gameId },
      include: {
        user: {
          select: { id: true, username: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }
}