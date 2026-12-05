// Public surface of the credits module (CLAUDE.md rule 2).
export { CreditsModule } from './credits.module';
export {
  CreditsConsoleService,
  type AccountRowData,
  type AccountSearch,
  type BatchRow,
  type LedgerExportRow,
} from './credits-console.service';
export {
  CreditsService,
  type AdminGrantRequest,
  type AdminRequestMeta,
  type OwnerCheck,
  ownerKey,
  auditRequest,
  type BatchRecipient,
  type CreateBatch,
  type DiscountLookup,
  type GrantReasonCode,
  type LedgerKindName,
  type JobTypeLookup,
  type Mismatch,
  type WalletOwnerRef,
  type WalletState,
} from './credits.service';
