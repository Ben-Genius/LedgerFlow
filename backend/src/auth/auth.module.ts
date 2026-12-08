import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { env } from '../config/env.js';
import { OrganisationsModule } from '../organisations/organisations.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';
import { PermissionsSyncService } from './permissions-sync.service.js';
import { TokenService } from './token.service.js';

const JWT_ISSUER = 'ledgerflow-api';
const JWT_AUDIENCE = 'ledgerflow-web';

@Module({
  imports: [
    OrganisationsModule,
    JwtModule.register({
      secret: env.JWT_ACCESS_SECRET,
      signOptions: {
        algorithm: 'HS256',
        expiresIn: env.JWT_ACCESS_TTL_SECONDS,
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      },
      verifyOptions: {
        algorithms: ['HS256'],
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      },
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    PasswordService,
    TokenService,
    PermissionsSyncService,
  ],
  exports: [TokenService],
})
export class AuthModule {}
