import { Module } from '@nestjs/common';
import { AuditModule } from '../audit';
import { AuthModule } from '../auth';
import { StorefrontModule } from '../storefront';
import { AgentController } from './agent.controller';
import { AgentService } from './agent.service';

/** M4.4 (ADR 0039, SCP-0020): the shopping agent. */
@Module({
  imports: [AuditModule, AuthModule, StorefrontModule],
  controllers: [AgentController],
  providers: [AgentService],
  exports: [AgentService],
})
export class AgentModule {}
