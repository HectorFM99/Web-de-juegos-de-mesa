import { IsIn } from 'class-validator';
import { ONLINE_GAME_TYPES, OnlineGameType } from '../game-rules';

export class CreateGameDto {
  /** Solo los juegos con modo online. El tablero inicial lo genera el servidor. */
  @IsIn(ONLINE_GAME_TYPES)
  gameType: OnlineGameType;
}
