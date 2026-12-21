// Public surface of the jobs module (CLAUDE.md rule 2).
export { JobsModule } from './jobs.module';
export {
  JobsService,
  TRAINING_JOB_TYPES,
  trainingEligibleJob,
  type ExpertPurchase,
  type BatchJob,
  type CreateAiJob,
  type FinishedJob,
  type JobFinishedHandler,
  type JobOutput,
  type MembershipLookup,
  type OutputMediaLookup,
  type ProductJob,
  type TryonJobRow,
  isFinal,
  jobErrorMessage,
  tehranDayStart,
  TRYON_DELIVERY_MS,
} from './jobs.service';
export { JobsDoneListener } from './jobs-done.listener';
export {
  type EvalSnapshot,
  JobsConsoleService,
  type QualityFailureRow,
  REVIEWABLE_TYPES,
  costsByAdapter,
  qcMetrics,
  type ConsoleJobDetail,
  type ConsoleJobRow,
  type CostCell,
  type TraceCost,
  type ReviewCandidate,
} from './jobs-console.service';
