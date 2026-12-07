-- M2.6 (ADR 0025): a paid order that is canceled owes the buyer a refund.
ALTER TYPE "SettlementStatus" ADD VALUE 'REFUND_DUE';
