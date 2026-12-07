import { type DynamicModule, Module } from '@nestjs/common';
import type { Env } from '../../config/env';
import { AdminModule } from '../admin';
import { ShopsModule } from '../shops';
import { DevPanelController } from './dev-panel.controller';
import { DevPanelService } from './dev-panel.service';

/**
 * Dev panel (ADR 0023): role switching for testers in development. Empty (no routes) when
 * NODE_ENV=production or when DEV_PANEL_PHONES is empty.
 */
@Module({})
export class DevModule {
  static register(env: Env): DynamicModule {
    const on = env.NODE_ENV !== 'production' && env.DEV_PANEL_PHONES.length > 0;
    return on
      ? {
          module: DevModule,
          imports: [ShopsModule, AdminModule],
          controllers: [DevPanelController],
          providers: [DevPanelService],
        }
      : { module: DevModule };
  }
}
