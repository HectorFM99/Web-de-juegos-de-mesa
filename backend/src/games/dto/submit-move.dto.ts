import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { PROMOTION_PIECES, PromotionPiece } from '../chess-rules';

export class SubmitMoveDto {
  @IsUUID()
  gameId: string;

  /**
   * Casilla (tres en raya, 0-8), columna (Conecta 4, 0-6) o casilla de destino
   * (damas y ajedrez, 0-63). El servidor valida el rango según el juego.
   */
  @IsInt()
  @Min(0)
  position: number;

  /** Casilla de origen (0-63). Solo en los juegos que mueven fichas (damas y ajedrez). */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(63)
  from?: number;

  /** Pieza a la que corona un peón en ajedrez: dama, torre, alfil o caballo (por defecto, dama). */
  @IsOptional()
  @IsIn(PROMOTION_PIECES)
  promotion?: PromotionPiece;
}
