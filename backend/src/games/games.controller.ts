import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { GamesService } from './games.service';
import { CreateGameDto } from './dto/create-game.dto';
import { SubmitMoveDto } from './dto/submit-move.dto';
import { SendMessageDto } from './dto/send-message.dto';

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

  @Get()
  async getActiveGames(@Req() req: any) {
    return this.gamesService.getActiveGames(req.user.id);
  }

  @Post(':gameId/join')
  async joinGame(@Req() req: any, @Param('gameId', ParseUUIDPipe) gameId: string) {
    return this.gamesService.joinGame(req.user.id, gameId);
  }

  @Get(':gameId')
  async getGame(@Req() req: any, @Param('gameId', ParseUUIDPipe) gameId: string) {
    return this.gamesService.getGame(gameId, req.user.id);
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
