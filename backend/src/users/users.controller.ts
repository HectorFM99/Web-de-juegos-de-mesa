import { Body, Controller, Delete, Get, Put, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UsersService } from './users.service';
import { UpdateAvatarDto } from './dto/update-avatar.dto';

/** El menú de usuario consulta /users/me en cada página: el límite global (10/min) se queda corto. */
export const USERS_RATE_LIMIT = { default: { limit: 60, ttl: 60000 } };

@Throttle(USERS_RATE_LIMIT)
@UseGuards(JwtAuthGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  async getProfile(@Req() req: any) {
    return this.usersService.getProfile(req.user.id);
  }

  @Put('me/avatar')
  async setAvatar(@Req() req: any, @Body() dto: UpdateAvatarDto) {
    return this.usersService.setAvatar(req.user.id, dto.avatar);
  }

  @Delete('me/avatar')
  async removeAvatar(@Req() req: any) {
    return this.usersService.setAvatar(req.user.id, null);
  }
}
