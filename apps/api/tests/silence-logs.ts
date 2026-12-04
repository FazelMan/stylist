import { Logger } from '@nestjs/common';

// Unit/integration output stays readable; log content is asserted where it matters.
Logger.overrideLogger(false);
