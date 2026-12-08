// Public surface of the billing module (CLAUDE.md rule 2).
export { BillingModule } from './billing.module';
export { BillingService } from './billing.service';
export {
  REFERRAL_PRICING_KEY,
  type ReferralClick,
  ReferralsService,
  type SearchRefCheck,
} from './referrals.service';
export { ORDER_FACILITATOR, type PaymentGateway } from './payment-gateway';
