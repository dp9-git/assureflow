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

export type ExposureCategory = 'DIRECT_FINANCIAL' | 'REGULATORY_VOLUME' | 'CONTROL_NON_FINANCIAL';

export type RuleDataSource = 'UPLOADED_CSV' | 'SYNTHETIC_TXN' | 'BASELINE_FIXTURE';

export interface PaymentTxn {
  txnId: string;
  timestampMs: number;
  senderId: string;
  beneficiaryId: string;
  senderPan?: string;
  iecCode?: string;
  deviceFingerprint?: string;
  beneficiaryIban?: string;
  sourceCurrency: 'USD' | 'GBP' | 'EUR' | 'SGD';
  sourceCountry: string;
  direction?: 'INWARD' | 'OUTWARD';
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

export const POLICY_AUDIT_THRESHOLDS: AuditThresholds = {
  reconToleranceInr: 1,
  fxSlippageBps: 25,
  structuringWindowMins: 15,
  dormantDaysThreshold: 180,
};

export const DEFAULT_AUDIT_THRESHOLDS: AuditThresholds = POLICY_AUDIT_THRESHOLDS;

export interface AuditorDispositionEntry {
  status: 'UNREVIEWED' | 'CONFIRMED_FINDING' | 'FALSE_POSITIVE' | 'RISK_ACCEPTED';
  rationale: string;
  updatedAt: string;
}

export type DispositionStatus = 'CONFIRMED_FINDING' | 'FALSE_POSITIVE' | 'RISK_ACCEPTED';

export type AuditorRole = 'IA_LEAD' | 'IA_ANALYST' | 'AUDIT_DIRECTOR';

export interface DispositionAuditEvent {
  eventId: string;
  ruleId: RuleId;
  recordId: string;
  previousStatus: DispositionStatus | 'UNREVIEWED';
  newStatus: DispositionStatus;
  rationale: string;
  auditorRole: AuditorRole;
  reviewerSignOff: string;
  timestamp: string;
}

export interface RuleNetSummary {
  grossExceptions: number;
  falsePositiveCount: number;
  riskAcceptedCount: number;
  confirmedCount: number;
  netValidatedCount: number;
  netExposureInr: number;
  latestStatus: DispositionStatus | 'UNREVIEWED';
}

export interface NetAuditSummary {
  grossExceptions: number;
  falsePositiveExceptions: number;
  riskAcceptedExceptions: number;
  netValidatedFindings: number;
  grossDirectExposureInr: number;
  netDirectExposureInr: number;
  grossRegulatoryVolumeInr: number;
  netRegulatoryVolumeInr: number;
  perRule: Record<RuleId, RuleNetSummary>;
}

export interface AuditRuleResult {
  ruleId: RuleId;
  pillar: AuditPillar;
  name: string;
  severity: RiskSeverity;
  citation: string;
  owner: string;
  exposureCategory: ExposureCategory;
  dataSource: RuleDataSource;
  exceptionCount: number;
  financialExposureInr: number;
  status: 'OPEN' | 'VERIFIED_CLOSED';
  policyExceptionCount: number;
  policyExposureInr: number;
  policyStatus: 'OPEN' | 'VERIFIED_CLOSED';
  rootCauseSummary: string;
  remediationAction: string;
  samples: EvidenceSample[];
}

export interface EntityGraphCluster {
  clusterId: string;
  sharedIdentifiers: Array<{
    type: 'PAN' | 'IEC' | 'DEVICE' | 'IBAN' | 'PAIR';
    value: string;
  }>;
  senderIds: string[];
  beneficiaryIds: string[];
  txnIds: string[];
  txnCount: number;
  cumulativeInr: number;
  windowMinsActual: number;
  isMultiHopMuleRing: boolean;
}

export interface BenfordDigitStat {
  digit: number;
  observedCount: number;
  observedPct: number;
  expectedPct: number;
  absDiffPct: number;
}

export interface BenfordAnalysisResult {
  sampleSize: number;
  digits: BenfordDigitStat[];
  mad: number;
  chiSquare: number;
  criticalChiSquare95: number;
  conformity: 'CLOSE' | 'ACCEPTABLE' | 'MARGINAL' | 'NONCONFORMING';
  flaggedDigits: number[];
}

export interface RsfOutlierRecord {
  senderId: string;
  senderPan?: string;
  txnCount: number;
  maxTxnId: string;
  maxAmountInr: number;
  secondMaxAmountInr: number;
  rsfRatio: number;
}

export interface ModifiedZScoreSummary {
  medianBps: number;
  madBps: number;
  outlierCount: number;
  topOutliers: Array<{
    txnId: string;
    sourceCurrency: string;
    slippageBps: number;
    modifiedZScore: number;
  }>;
}

export interface ThresholdBunchingResult {
  capInr: number;
  nearCapBandCount: number;
  controlBandCount: number;
  bunchingRatio: number;
  isFlagged: boolean;
  nearCapVolumeInr: number;
}

export interface CorrelatedRootCauseIncident {
  incidentId: string;
  title: string;
  severity: RiskSeverity;
  itgcRuleId: RuleId;
  deployId: string;
  service: string;
  financialRuleId: RuleId;
  directImpactInr: number;
  timelineSummary: string;
  certInSlaBreached: boolean;
  unreportedIncidentHours: number;
}

export interface ForensicAnalyticsReport {
  entityGraphClusters: EntityGraphCluster[];
  benford: BenfordAnalysisResult;
  rsfOutliers: RsfOutlierRecord[];
  fxModifiedZ: ModifiedZScoreSummary;
  thresholdBunching: ThresholdBunchingResult;
  correlatedIncidents: CorrelatedRootCauseIncident[];
  certInClock: {
    slaHours: number;
    maxOpenHours: number;
    breached: boolean;
    affectedService: string;
  };
}

export interface ImmutableWorkpaperManifest {
  workpaperId: string;
  generatedAt: string;
  sqlCatalogVersion: string;
  datasetFingerprintSha256: string;
  manifestSha256: string;
  dataMode: string;
  thresholdMode: string;
  populationCount: number;
  totalItgcCount: number;
  caatsTieOut: Array<{
    ruleId: RuleId;
    policyStatus: string;
    exceptionCount: number;
    exposureInr: number;
    exposureCategory: ExposureCategory;
  }>;
  forensicsSummary: {
    benfordMad: number;
    benfordConformity: string;
    entityGraphClusters: number;
    rsfOutlierCount: number;
    bunchingRatio: number;
    correlatedIncidentCount: number;
    certInBreached: boolean;
  };
  dispositionCount: number;
  dispositions: DispositionAuditEvent[];
}

export interface ContinuousAuditReport {
  totalTransactionsScanned: number;
  totalItgcRecordsScanned: number;
  scanDurationMs: number;
  rowsPerSecond: number;
  isSimulationMode: boolean;
  activeThresholds: AuditThresholds;
  policyThresholds: AuditThresholds;
  isCustomCsvActive: boolean;
  controlHealthScore: number;
  totalOpenFindings: number;
  highRiskOpenCount: number;
  mediumRiskOpenCount: number;
  grossExceptionCount: number;
  directFinancialExposureInr: number;
  regulatoryBreachVolumeInr: number;
  totalExposureInr: number;
  escrow: EscrowSnapshot;
  ruleResults: AuditRuleResult[];
  forensics: ForensicAnalyticsReport;
}

export type RemediationState = Partial<Record<RuleId, boolean>>;
