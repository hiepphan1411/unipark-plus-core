import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController } from './feature/auth.controller';
import { AuthService } from './feature/auth.service';
import { TokenService } from './feature/token.service';
import { AuthSeederService } from './feature/auth-seeder.service';
import { LocalStrategy } from './feature/local.strategy';
import { JwtStrategy } from './feature/jwt.strategy';
import { JwtRefreshStrategy } from './feature/jwt-refresh.strategy';
import { User } from './data-access/user.entity';
import { UserRepository } from './data-access/user.repository';
import { TokenDenylistRepository } from './data-access/token-denylist.repository';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';

@Module({
  imports: [
    TypeOrmModule.forFeature([User]),
    PassportModule,
    JwtModule.register({}),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    TokenService,
    AuthSeederService,
    UserRepository,
    TokenDenylistRepository,
    LocalStrategy,
    JwtStrategy,
    JwtRefreshStrategy,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [AuthService, TokenService],
})
export class AuthModule {}
