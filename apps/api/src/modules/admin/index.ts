// Public surface of the admin module (CLAUDE.md rule 2).
export { AdminModule } from './admin.module';
export { AdminAuthService, type PlatformRoleName } from './admin-auth.service';
export { ADMIN_PRE_SESSION_KEY, AdminChange, AdminRead, PLATFORM_ROLE_KEY } from './admin.guards';
export { requestMeta } from './admin-http';
export { AdminReportsService } from './admin-reports.service';
