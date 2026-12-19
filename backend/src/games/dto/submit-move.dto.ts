import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

export class SubmitMoveDto {
  @IsUUID()
  gameId: string;

  /**
   * Casilla (tres en raya, 0-8), columna (Conecta 4, 0-6) o casilla de destino
   * (damas, 0-63). El servidor valida el rango según el juego.
   */
  @IsInt()
  @Min(0)
  position: number;

  /** Casilla de origen (0-63). Solo en los juegos que mueven fichas (damas). */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(63)
  from?: number;
}
