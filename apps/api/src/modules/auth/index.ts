// Public surface of the auth module (CLAUDE.md rule 2).
export { AuthModule } from './auth.module';
export { AuthGuard, CurrentAuth } from './auth.guard';
export { TokenService, type AccessClaims } from './token.service';
export { UsersService } from './users.service';
