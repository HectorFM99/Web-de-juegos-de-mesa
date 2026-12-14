import { IsUUID, IsOptional, IsNumber, Allow } from 'class-validator';

export class SubmitMoveDto {
  @IsUUID()
  gameId: string;

  @IsOptional()
  @IsNumber()
  playerId?: number;

  /**
   * Estado del tablero tras la jugada. Llega como string JSON o como objeto.
   * @Allow() lo mantiene a salvo del `whitelist` del ValidationPipe global,
   * que elimina las propiedades sin decorador.
   */
  @Allow()
  moveData: Record<string, unknown> | string;
}
