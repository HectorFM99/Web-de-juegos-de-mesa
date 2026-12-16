import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { GamesService } from './games.service';
import { CreateGameDto } from './dto/create-game.dto';
import { SubmitMoveDto } from './dto/submit-move.dto';
import { SendMessageDto } from './dto/send-message.dto';
import { FindMatchDto } from './dto/find-match.dto';

/**
 * El límite global (10 peticiones/min) protege login y registro, pero una partida online
 * necesita más: cada jugada refresca el tablero y, sin Realtime, se consulta cada 3 s.
 */
export const GAMES_RATE_LIMIT = { default: { limit: 120, ttl: 60000 } };

@Throttle(GAMES_RATE_LIMIT)
@UseGuards(JwtAuthGuard)
@Controller('games')
export class GamesController {
  constructor(private readonly gamesService: GamesService) {}

  @Post()
  async createGame(@Req() req: any, @Body() dto: CreateGameDto) {
    return this.gamesService.createGame(req.user.id, dto);
  }

  @Post('move')
  async submitMove(@Req() req: any, @Body() dto: SubmitMoveDto) {
    return this.gamesService.submitMove(req.user.id, dto);
  }

  /** Busca rival; mientras se espera, el cliente vuelve a llamar cada pocos segundos. */
  @Post('matchmaking')
  async findMatch(@Req() req: any, @Body() dto: FindMatchDto) {
    return this.gamesService.findMatch(req.user.id, dto.gameType, dto.waitingGameId);
  }

  @Get('stats')
  async getStats(@Req() req: any) {
    return this.gamesService.getStats(req.user.id);
  }

  @Get()
  async getActiveGames(@Req() req: any) {
    return this.gamesService.getActiveGames(req.user.id);
  }

  @Post(':gameId/join')
  async joinGame(@Req() req: any, @Param('gameId', ParseUUIDPipe) gameId: string) {
    return this.gamesService.joinGame(req.user.id, gameId);
  }

  @Get(':gameId')
  async getGame(
    @Req() req: any,
    @Param('gameId', ParseUUIDPipe) gameId: string,
    @Query('final') final?: string,
  ) {
    return this.gamesService.getGame(gameId, req.user.id, final === '1');
  }

  @Patch(':gameId/resign')
  async resignGame(@Req() req: any, @Param('gameId', ParseUUIDPipe) gameId: string) {
    return this.gamesService.resignGame(gameId, req.user.id);
  }

  @Post(':gameId/messages')
  async sendMessage(
    @Req() req: any,
    @Param('gameId', ParseUUIDPipe) gameId: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.gamesService.sendMessage(req.user.id, gameId, dto);
  }

  @Get(':gameId/messages')
  async getMessages(@Req() req: any, @Param('gameId', ParseUUIDPipe) gameId: string) {
    return this.gamesService.getMessages(gameId, req.user.id);
  }
}
