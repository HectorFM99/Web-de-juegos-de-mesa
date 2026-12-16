import { IsString, Matches, MaxLength } from 'class-validator';

/** Una foto de 128×128 en webp/jpeg ocupa ~10-20 KB. El límite queda por debajo de los 100 KB
 * que acepta Express por defecto en un cuerpo JSON. */
export const MAX_AVATAR_LENGTH = 90_000;

export class UpdateAvatarDto {
  @IsString()
  @MaxLength(MAX_AVATAR_LENGTH, { message: 'La imagen es demasiado grande' })
  @Matches(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/, {
    message: 'La imagen debe ser PNG, JPEG o WebP',
  })
  avatar: string;
}
