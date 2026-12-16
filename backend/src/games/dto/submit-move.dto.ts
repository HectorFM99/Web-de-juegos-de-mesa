import { IsInt, IsUUID, Min } from 'class-validator';

export class SubmitMoveDto {
  @IsUUID()
  gameId: string;

  /** Casilla (tres en raya, 0-8) o columna (Conecta 4, 0-6). El servidor valida el rango. */
  @IsInt()
  @Min(0)
  position: number;
}
