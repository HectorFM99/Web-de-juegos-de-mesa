import { Controller, Post, Get, Body, Param, Req, UseGuards, Patch } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { GamesService } from './games.service';
import { CreateGameDto } from './dto/create-game.dto';
import { SubmitMoveDto } from './dto/submit-move.dto';
import { SendMessageDto } from './dto/send-message.dto';

@UseGuards(JwtAuthGuard)
@Controller('games')
export class GamesController {
  constructor(private readonly gamesService: GamesService) {}

  @Post()
  async createGame(@Req() req: any, @Body() dto: CreateGameDto) {
    return this.gamesService.createGame(req.user.id, dto);
  }

  @Post(':gameId/join')
  async joinGame(@Req() req: any, @Param('gameId') gameId: string) {
    return this.gamesService.joinGame(req.user.id, gameId);
  }

  @Get(':gameId')
  async getGame(@Req() req: any, @Param('gameId') gameId: string) {
    return this.gamesService.getGame(gameId, req.user.id);
  }

  @Post('move')
  async submitMove(@Req() req: any, @Body() dto: SubmitMoveDto) {
    return this.gamesService.submitMove(req.user.id, dto);
  }

  @Patch(':gameId/resign')
  async resignGame(@Req() req: any, @Param('gameId') gameId: string) {
    return this.gamesService.resignGame(gameId, req.user.id);
  }

  @Get()
  async getActiveGames(@Req() req: any) {
    return this.gamesService.getActiveGames(req.user.id);
  }

  @Post(':gameId/messages')
  async sendMessage(@Req() req: any, @Param('gameId') gameId: string, @Body() dto: SendMessageDto) {
    return this.gamesService.sendMessage(req.user.id, { ...dto, gameId });
  }

  @Get(':gameId/messages')
  async getMessages(@Req() req: any, @Param('gameId') gameId: string) {
    return this.gamesService.getMessages(gameId, req.user.id);
  }
}