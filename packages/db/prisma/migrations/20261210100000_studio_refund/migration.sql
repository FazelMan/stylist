-- M1.7 ب (SCP-0010): automatic refund of part of a captured studio job after a reject
-- (phase file business rule: 50 % for SHAPE_CHANGED or COLOR_WRONG on a borderline QC).
ALTER TYPE "LedgerKind" ADD VALUE 'REFUND';
ALTER TYPE "LotSource" ADD VALUE 'REFUND';
