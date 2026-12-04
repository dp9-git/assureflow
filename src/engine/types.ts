export type AuditPillar = 'PAYMENTS_RBI' | 'AML_PMLA' | 'ITGC_CYBER';

export type RiskSeverity = 'HIGH' | 'MEDIUM' | 'LOW';

export type RuleId =
  | 'PAY-01'
  | 'PAY-02'
  | 'PAY-03'
  | 'PAY-04'
  | 'PAY-05'
  | 'PAY-06'
  | 'AML-01'
  | 'AML-02'
  | 'ITGC-01'
  | 'ITGC-02'
  | 'ITGC-03'
  | 'ITGC-04';

export type DatasetScale = 1000 | 10000 | 50000;

export interface PaymentTxn {
  txnId: string;
  timestampMs: number;
  senderId: string;
  beneficiaryId: string;
  sourceCurrency: 'USD' | 'GBP' | 'EUR' | 'SGD';
  sourceCountry: string;
  ledgerAmountInr: number;
  fxEngineAmountInr: number;
  partnerBankPayoutInr: number;
  appliedFxRate: number;
  midMarketFxRate: number;
  purposeCode: string;
  railType: 'PA_CB' | 'AD_I_BANK';
  settlementHours: number;
  /** AML / KYC fields */
  sanctionsHit: boolean;
  highRiskCorridor: boolean;
  eddApproved: boolean;
  accountDormantDays: number;
}

export interface EscrowSnapshot {
  date: string;
  adBankName: string;
  ecaBankBalanceInr: number;
  unsettledMerchantLiabilityInr: number;
  prematureFeeSweepInr: number;
  interestCreditedInr: number;
}

export interface ItgcChangeRecord {
  deployId: string;
  service: string;
  commitAuthor: string;
  prodDeployApprover: string;
  changeTicketId: string | null;
  commitTimestampMs: number;
  approvalTimestampMs: number;
}

export interface PrivilegedAccessRecord {
  userId: string;
  role: string;
  department: 'Engineering' | 'SRE' | 'Finance Ops' | 'DBA';
  hasProdDbWrite: boolean;
  daysInactive: number;
  status: 'ACTIVE' | 'REVOKED';
}

export interface DataResidencyRecord {
  serviceId: string;
  dataType: string;
  primaryRegion: string;
  indiaMirrorActive: boolean;
  openHighIncidentHoursUnreported: number;
}

export interface AuditDataset {
  transactions: PaymentTxn[];
  escrow: EscrowSnapshot;
  changes: ItgcChangeRecord[];
  accessLogs: PrivilegedAccessRecord[];
  residencyLogs: DataResidencyRecord[];
}

export interface EvidenceSample {
  recordId: string;
  summary: string;
  exposureInr: number;
  rawPayload?: Record<string, unknown>;
}

export interface AuditThresholds {
  reconToleranceInr: number;
  fxSlippageBps: number;
  structuringWindowMins: number;
  dormantDaysThreshold: number;
}

export const DEFAULT_AUDIT_THRESHOLDS: AuditThresholds = {
  reconToleranceInr: 1,
  fxSlippageBps: 25,
  structuringWindowMins: 15,
  dormantDaysThreshold: 180,
};

export interface AuditorDispositionEntry {
  status: 'UNREVIEWED' | 'CONFIRMED_FINDING' | 'FALSE_POSITIVE';
  rationale: string;
  updatedAt: string;
}

export interface AuditRuleResult {
  ruleId: RuleId;
  pillar: AuditPillar;
  name: string;
  severity: RiskSeverity;
  citation: string;
  owner: string;
  exceptionCount: number;
  financialExposureInr: number;
  status: 'OPEN' | 'VERIFIED_CLOSED';
  rootCauseSummary: string;
  remediationAction: string;
  samples: EvidenceSample[];
}

export interface ContinuousAuditReport {
  totalTransactionsScanned: number;
  totalItgcRecordsScanned: number;
  scanDurationMs: number;
  rowsPerSecond: number;
  controlHealthScore: number;
  totalOpenFindings: number;
  highRiskOpenCount: number;
  mediumRiskOpenCount: number;
  totalExposureInr: number;
  escrow: EscrowSnapshot;
  ruleResults: AuditRuleResult[];
}

export type RemediationState = Partial<Record<RuleId, boolean>>;
