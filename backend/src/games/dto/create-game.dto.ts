import { IsEnum, IsNotEmpty, IsString, IsNumber } from 'class-validator';
import { GameType } from '@prisma/client';

export class CreateGameDto {
  @IsEnum(GameType)
  gameType: GameType;

  @IsString()
  @IsNotEmpty()
  boardState: string; // JSON string
}