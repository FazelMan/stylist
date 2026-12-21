// Public surface of the media module (CLAUDE.md rule 2).
export { MediaModule } from './media.module';
export { EXTERNAL_IMAGE_MAX_BYTES, ExternalMediaService } from './external-media.service';
export { GeneratedMediaService } from './generated-media.service';
export { MediaService, sniffImageType } from './media.service';
export {
  EXTERNAL_PENDING,
  StudioMediaService,
  type StudioMediaRow,
} from './studio-media.service';
export { buildZip, type ZipEntry } from './zip';
export {
  ProductMediaService,
  mediaPrefix,
  publicMediaPrefix,
  type MediaRow,
  type TrainingMedia,
} from './product-media.service';
export {
  MemoryPublicStorage,
  PUBLIC_STORAGE,
  type PublicStorage,
  S3PublicStorage,
} from './storage';
export {
  MemoryPrivateStorage,
  PRIVATE_STORAGE,
  type PrivateStorage,
  S3PrivateStorage,
} from './private-storage';
