import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { ONLINE_GAME_TYPES, OnlineGameType } from '../game-rules';

export class FindMatchDto {
  @IsIn(ONLINE_GAME_TYPES)
  gameType: OnlineGameType;

  /** Partida pública en la que el cliente ya está esperando (para mantenerla viva). */
  @IsOptional()
  @IsUUID()
  waitingGameId?: string;
}
