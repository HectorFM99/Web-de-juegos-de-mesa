import { IsUUID, IsString, IsNotEmpty } from 'class-validator';

export class SendMessageDto {
  @IsUUID()
  gameId: string;

  @IsString()
  @IsNotEmpty()
  message: string;
}