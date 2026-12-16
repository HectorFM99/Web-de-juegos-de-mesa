import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** Datos del perfil que se pueden mostrar al propio usuario (nunca la contraseña). */
const PROFILE_FIELDS = {
  id: true,
  username: true,
  email: true,
  role: true,
  createdAt: true,
  avatar: true,
} as const;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async getProfile(userId: number) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: PROFILE_FIELDS });
    if (!user) {
      throw new NotFoundException('Usuario no encontrado');
    }
    return user;
  }

  async setAvatar(userId: number, avatar: string | null) {
    return this.prisma.user.update({ where: { id: userId }, data: { avatar }, select: PROFILE_FIELDS });
  }
}
