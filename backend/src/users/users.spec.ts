import { test } from 'node:test';
import * as assert from 'node:assert';
import 'reflect-metadata';
import { NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UsersService } from './users.service';
import { USERS_RATE_LIMIT, UsersController } from './users.controller';
import { UsersModule } from './users.module';
import { MAX_AVATAR_LENGTH, UpdateAvatarDto } from './dto/update-avatar.dto';

const PROFILE = { id: 1, username: 'ana', email: 'a@x', role: 'USER', createdAt: new Date(0), avatar: null };
const SELECT = { id: true, username: true, email: true, role: true, createdAt: true, avatar: true };

function makeService(user: object | null = PROFILE) {
  const calls: Record<string, unknown[]> = {};
  const prisma = {
    user: {
      findUnique: async (args: unknown) => {
        calls.findUnique = [args];
        return user;
      },
      update: async (args: { data: object }) => {
        calls.update = [args];
        return { ...user, ...args.data };
      },
    },
  };
  return { service: new UsersService(prisma as never), calls };
}

async function avatarErrors(avatar: unknown) {
  const errors = await validate(plainToInstance(UpdateAvatarDto, { avatar }));
  return errors.flatMap((e) => Object.values(e.constraints ?? {}));
}

test('getProfile devuelve el perfil sin la contraseña', async () => {
  const { service, calls } = makeService();
  assert.deepStrictEqual(await service.getProfile(1), PROFILE);
  assert.deepStrictEqual(calls.findUnique[0], { where: { id: 1 }, select: SELECT });
  await assert.rejects(makeService(null).service.getProfile(1), NotFoundException);
});

test('setAvatar guarda o borra la foto', async () => {
  const { service, calls } = makeService();
  const res = await service.setAvatar(1, 'data:image/webp;base64,AAAA');
  assert.strictEqual(res.avatar, 'data:image/webp;base64,AAAA');
  assert.deepStrictEqual(calls.update[0], {
    where: { id: 1 },
    data: { avatar: 'data:image/webp;base64,AAAA' },
    select: SELECT,
  });
  assert.strictEqual((await service.setAvatar(1, null)).avatar, null);
});

test('UsersController usa el usuario autenticado', async () => {
  const calls: Record<string, unknown[]> = {};
  const service = {
    getProfile: async (...args: unknown[]) => (calls.getProfile = args),
    setAvatar: async (...args: unknown[]) => (calls.setAvatar = args),
  };
  const controller = new UsersController(service as never);
  const req = { user: { id: 4 } };
  await controller.getProfile(req);
  assert.deepStrictEqual(calls.getProfile, [4]);
  await controller.setAvatar(req, { avatar: 'data:image/png;base64,AA==' });
  assert.deepStrictEqual(calls.setAvatar, [4, 'data:image/png;base64,AA==']);
  await controller.removeAvatar(req);
  assert.deepStrictEqual(calls.setAvatar, [4, null]);
});

test('UsersController está protegido y registrado en su módulo', () => {
  assert.deepStrictEqual(Reflect.getMetadata(GUARDS_METADATA, UsersController), [JwtAuthGuard]);
  assert.strictEqual(Reflect.getMetadata('THROTTLER:LIMITdefault', UsersController), USERS_RATE_LIMIT.default.limit);
  assert.deepStrictEqual(Reflect.getMetadata('controllers', UsersModule), [UsersController]);
  assert.deepStrictEqual(Reflect.getMetadata('providers', UsersModule), [UsersService]);
});

test('UpdateAvatarDto solo acepta imágenes PNG, JPEG o WebP en base64 y de tamaño limitado', async () => {
  assert.deepStrictEqual(await avatarErrors('data:image/webp;base64,UklGRg=='), []);
  assert.deepStrictEqual(await avatarErrors('data:image/jpeg;base64,/9j/4AAQ'), []);
  assert.deepStrictEqual(await avatarErrors('data:image/png;base64,iVBORw0KGgo='), []);

  assert.deepStrictEqual(await avatarErrors('data:image/svg+xml;base64,PHN2Zz4='), ['La imagen debe ser PNG, JPEG o WebP']);
  assert.deepStrictEqual(await avatarErrors('https://example.com/a.png'), ['La imagen debe ser PNG, JPEG o WebP']);
  assert.deepStrictEqual(await avatarErrors('data:image/png;base64,<script>'), ['La imagen debe ser PNG, JPEG o WebP']);
  assert.ok((await avatarErrors(42)).length > 0);

  const huge = `data:image/webp;base64,${'A'.repeat(MAX_AVATAR_LENGTH)}`;
  assert.deepStrictEqual(await avatarErrors(huge), ['La imagen es demasiado grande']);
});
