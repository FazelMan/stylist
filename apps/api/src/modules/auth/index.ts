// Public surface of the auth module (CLAUDE.md rule 2).
export { AuthModule } from './auth.module';
export { AuthGuard, CurrentAuth } from './auth.guard';
export type { AccessClaims } from './token.service';
