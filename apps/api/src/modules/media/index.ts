// Public surface of the media module (CLAUDE.md rule 2).
export { MediaModule } from './media.module';
export { GeneratedMediaService } from './generated-media.service';
export { MediaService, sniffImageType } from './media.service';
export {
  ProductMediaService,
  mediaPrefix,
  publicMediaPrefix,
  type MediaRow,
} from './product-media.service';
export { PRIVATE_STORAGE, type PrivateStorage } from './private-storage';
