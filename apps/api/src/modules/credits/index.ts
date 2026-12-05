// Public surface of the credits module (CLAUDE.md rule 2).
export { CreditsModule } from './credits.module';
export {
  CreditsService,
  type AdminGrantRequest,
  type AdminRequestMeta,
  type OwnerCheck,
  ownerKey,
  type BatchRecipient,
  type CreateBatch,
  type DiscountLookup,
  type GrantReasonCode,
  type JobTypeLookup,
  type Mismatch,
  type WalletOwnerRef,
  type WalletState,
} from './credits.service';
