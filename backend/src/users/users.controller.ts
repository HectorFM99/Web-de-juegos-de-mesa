import { Body, Controller, Delete, Get, Put, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UsersService } from './users.service';
import { UpdateAvatarDto } from './dto/update-avatar.dto';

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
