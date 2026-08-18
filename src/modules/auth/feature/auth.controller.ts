import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard } from '@nestjs/passport';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { TokenService } from './token.service';
import { User } from '../data-access/user.entity';
import { RegisterDto } from '../dto/register.dto';
import { LoginDto } from '../dto/login.dto';
import { RefreshTokenDto } from '../dto/refresh-token.dto';
import { UpdateRoleDto } from '../dto/update-role.dto';
import { toUserResponseDto } from '../util/auth.mapper';
import { UserRole, parseDurationToMs } from '../util/auth.constants';
import { refreshTokenExtractor } from './jwt-refresh.strategy';
import { Public } from '../../../common/decorators/public.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly tokenService: TokenService,
    private readonly configService: ConfigService,
  ) {}

  @Public()
  @Get('ping')
  ping(): { status: string; module: string } {
    return this.authService.ping();
  }

  @Public()
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Public()
  @UseGuards(AuthGuard('local'))
  @Post('login')
  async login(
    @Body() _dto: LoginDto,
    @CurrentUser() user: User,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await this.tokenService.issueTokenPair(user);
    this.setAuthCookies(res, tokens);
    return {
      user: toUserResponseDto(user),
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    };
  }

  @Public()
  @UseGuards(AuthGuard('jwt-refresh'))
  @Post('refresh')
  async refresh(
    @Body() _dto: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rawToken = refreshTokenExtractor(req) as string;
    const { accessToken, refreshToken } =
      await this.tokenService.rotateRefreshToken(rawToken);
    this.setAuthCookies(res, { accessToken, refreshToken });
    return { accessToken, refreshToken };
  }

  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const rawToken = refreshTokenExtractor(req);
    if (rawToken) {
      await this.tokenService.revokeRefreshToken(rawToken);
    }
    this.clearAuthCookies(res);
    return { status: 'ok' };
  }

  @Post('logout-all')
  async logoutAll(
    @CurrentUser() user: RequestUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.tokenService.invalidateAllSessions(user.userId);
    this.clearAuthCookies(res);
    return { status: 'ok' };
  }

  @Get('me')
  me(@CurrentUser() user: RequestUser) {
    return this.authService.getMe(user.userId);
  }

  @Roles(UserRole.ADMIN)
  @Patch('users/:id/role')
  updateRole(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateRoleDto,
  ) {
    return this.authService.updateUserRole(id, dto.role);
  }

  private setAuthCookies(
    res: Response,
    tokens: { accessToken: string; refreshToken: string },
  ): void {
    const isProduction =
      this.configService.get<string>('NODE_ENV') === 'production';
    const accessCookieName = this.configService.get<string>(
      'ACCESS_TOKEN_COOKIE_NAME',
    )!;
    const refreshCookieName = this.configService.get<string>(
      'REFRESH_TOKEN_COOKIE_NAME',
    )!;

    res.cookie(accessCookieName, tokens.accessToken, {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
      path: '/',
      maxAge: parseDurationToMs(
        this.configService.get<string>('JWT_ACCESS_EXPIRES_IN')!,
      ),
    });

    res.cookie(refreshCookieName, tokens.refreshToken, {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
      path: '/auth/refresh',
      maxAge: parseDurationToMs(
        this.configService.get<string>('JWT_REFRESH_EXPIRES_IN')!,
      ),
    });
  }

  private clearAuthCookies(res: Response): void {
    const accessCookieName = this.configService.get<string>(
      'ACCESS_TOKEN_COOKIE_NAME',
    )!;
    const refreshCookieName = this.configService.get<string>(
      'REFRESH_TOKEN_COOKIE_NAME',
    )!;

    res.clearCookie(accessCookieName, { path: '/' });
    res.clearCookie(refreshCookieName, { path: '/auth/refresh' });
  }
}
