import { detectEntityGraphStructuring, runForensicAnalytics } from './forensicAnalytics';
import { validateRbiPurposeCode } from './rbiPurposeCodes';
import {
  AuditDataset,
  AuditRuleResult,
  AuditThresholds,
  ContinuousAuditReport,
  DispositionAuditEvent,
  EntityGraphCluster,
  EvidenceSample,
  NetAuditSummary,
  PaymentTxn,
  POLICY_AUDIT_THRESHOLDS,
  RuleDataSource,
} from './types';

const PA_CB_CAP_INR = 2_500_000;
const MAX_EVIDENCE_SAMPLES = 500;

export interface RunAuditOptions {
  isCustomCsv?: boolean;
}

/**
 * Determine whether any tuner slider deviates from the locked Policy Thresholds.
 */
export function isThresholdSimulationActive(thresholds: AuditThresholds): boolean {
  return (
    thresholds.reconToleranceInr !== POLICY_AUDIT_THRESHOLDS.reconToleranceInr ||
    thresholds.fxSlippageBps !== POLICY_AUDIT_THRESHOLDS.fxSlippageBps ||
    thresholds.structuringWindowMins !== POLICY_AUDIT_THRESHOLDS.structuringWindowMins ||
    thresholds.dormantDaysThreshold !== POLICY_AUDIT_THRESHOLDS.dormantDaysThreshold
  );
}

interface RawRuleEvaluation {
  ruleResults: Omit<
    AuditRuleResult,
    'policyExceptionCount' | 'policyExposureInr' | 'policyStatus'
  >[];
  entityGraphClusters: EntityGraphCluster[];
}

function evaluateRulesPass(
  dataset: AuditDataset,
  thresholds: AuditThresholds,
  isCustomCsv: boolean
): RawRuleEvaluation {
  const { transactions, escrow, changes, accessLogs, residencyLogs } = dataset;
  const txnDataSource: RuleDataSource = isCustomCsv ? 'UPLOADED_CSV' : 'SYNTHETIC_TXN';

  // --- PAY-01: ECA / Escrow Safeguarding (Direct Financial Deficit, Zero Double-Counting) ---
  // Net shortfall = Unsettled Merchant Liability - ECA Bank Balance (plus prohibited interest if any).
  // Premature fee sweep is a root cause explaining WHY ECA cash fell short — never added on top of escrowDeficit.
  const escrowDeficit = Math.max(0, escrow.unsettledMerchantLiabilityInr - escrow.ecaBankBalanceInr);
  const pay01DirectDeficitInr = escrowDeficit + escrow.interestCreditedInr;
  const pay01Samples: EvidenceSample[] = [];
  if (escrowDeficit > 0) {
    pay01Samples.push({
      recordId: `ECA-${escrow.date}`,
      summary: `Net ECA Deficit: Balance ₹${escrow.ecaBankBalanceInr.toLocaleString('en-IN')} < Unsettled Liability ₹${escrow.unsettledMerchantLiabilityInr.toLocaleString('en-IN')}`,
      exposureInr: escrowDeficit,
      rawPayload: {
        date: escrow.date,
        adBankName: escrow.adBankName,
        ecaBankBalanceInr: escrow.ecaBankBalanceInr,
        unsettledMerchantLiabilityInr: escrow.unsettledMerchantLiabilityInr,
        netSafeguardingDeficitInr: escrowDeficit,
        prematureFeeSweepRootCauseInr: escrow.prematureFeeSweepInr,
      },
    });
  }
  if (escrow.prematureFeeSweepInr > 0) {
    pay01Samples.push({
      recordId: `SWEEP-${escrow.date}`,
      summary: `Co-mingling Root Cause (included in net ECA deficit — not double-counted): Premature fee sweep ₹${escrow.prematureFeeSweepInr.toLocaleString('en-IN')}`,
      exposureInr: 0,
      rawPayload: {
        date: escrow.date,
        prematureFeeSweepInr: escrow.prematureFeeSweepInr,
        includedInNetDeficit: true,
        note: 'Root cause of ECA cash shortfall; excluded from additive sum to prevent double-counting.',
      },
    });
  }
  if (escrow.interestCreditedInr > 0) {
    pay01Samples.push({
      recordId: `INT-${escrow.date}`,
      summary: `Prohibited Interest ₹${escrow.interestCreditedInr.toLocaleString('en-IN')} credited to PA-CB ECA`,
      exposureInr: escrow.interestCreditedInr,
      rawPayload: {
        date: escrow.date,
        interestCreditedInr: escrow.interestCreditedInr,
      },
    });
  }

  // --- Single-pass scan over all transactions ---
  let pay02Count = 0;
  let pay02Exp = 0;
  const pay02Samples: EvidenceSample[] = [];

  let pay03Count = 0;
  let pay03Exp = 0;
  const pay03Samples: EvidenceSample[] = [];

  let pay04Count = 0;
  let pay04Exp = 0;
  const pay04Samples: EvidenceSample[] = [];

  let pay06Count = 0;
  let pay06Exp = 0;
  const pay06Samples: EvidenceSample[] = [];

  let aml01Count = 0;
  let aml01Exp = 0;
  const aml01Samples: EvidenceSample[] = [];

  let aml02Count = 0;
  let aml02Exp = 0;
  const aml02Samples: EvidenceSample[] = [];

  for (let i = 0; i < transactions.length; i += 1) {
    const tx = transactions[i];
    const direction = tx.direction ?? 'INWARD';

    // PAY-02: 3-Way Rail Recon Break (> reconToleranceInr)
    const break1 = Math.abs(tx.ledgerAmountInr - tx.fxEngineAmountInr);
    const break2 = Math.abs(tx.fxEngineAmountInr - tx.partnerBankPayoutInr);
    const maxBreak = Math.max(break1, break2);
    if (maxBreak > thresholds.reconToleranceInr) {
      pay02Count += 1;
      pay02Exp += maxBreak;
      if (pay02Samples.length < MAX_EVIDENCE_SAMPLES) {
        pay02Samples.push({
          recordId: tx.txnId,
          summary: `Ledger ₹${tx.ledgerAmountInr.toLocaleString('en-IN')} vs Payout ₹${tx.partnerBankPayoutInr.toLocaleString('en-IN')} (Break ₹${maxBreak.toLocaleString('en-IN')})`,
          exposureInr: maxBreak,
          rawPayload: {
            txnId: tx.txnId,
            senderId: tx.senderId,
            ledgerAmountInr: tx.ledgerAmountInr,
            fxEngineAmountInr: tx.fxEngineAmountInr,
            partnerBankPayoutInr: tx.partnerBankPayoutInr,
            toleranceInr: thresholds.reconToleranceInr,
          },
        });
      }
    }

    // PAY-03: PA-CB ₹25L Per-Transaction Cap
    if (tx.railType === 'PA_CB' && tx.ledgerAmountInr > PA_CB_CAP_INR) {
      pay03Count += 1;
      pay03Exp += tx.ledgerAmountInr;
      if (pay03Samples.length < MAX_EVIDENCE_SAMPLES) {
        pay03Samples.push({
          recordId: tx.txnId,
          summary: `PA-CB transfer ₹${tx.ledgerAmountInr.toLocaleString('en-IN')} exceeds ₹25L RBI cap`,
          exposureInr: tx.ledgerAmountInr,
          rawPayload: {
            txnId: tx.txnId,
            railType: tx.railType,
            ledgerAmountInr: tx.ledgerAmountInr,
            rbiPaCbCapInr: PA_CB_CAP_INR,
          },
        });
      }
    }

    // PAY-04: RBI FETERS / EDPMS (P-code) / IDPMS (S-code) Purpose Code validation
    const purposeCheck = validateRbiPurposeCode(tx.purposeCode, direction);
    if (!purposeCheck.valid) {
      pay04Count += 1;
      pay04Exp += tx.ledgerAmountInr;
      if (pay04Samples.length < MAX_EVIDENCE_SAMPLES) {
        pay04Samples.push({
          recordId: tx.txnId,
          summary: `${purposeCheck.reason} on ${tx.sourceCurrency} (${direction})`,
          exposureInr: tx.ledgerAmountInr,
          rawPayload: {
            txnId: tx.txnId,
            direction,
            sourceCurrency: tx.sourceCurrency,
            purposeCode: tx.purposeCode || null,
            validationError: purposeCheck.reason,
            ledgerAmountInr: tx.ledgerAmountInr,
          },
        });
      }
    }

    // PAY-05 handled below via Union-Find Entity-Graph Structuring across PAN / IEC / Device / IBAN / Pair

    // PAY-06: FX Slippage > fxSlippageBps
    if (tx.midMarketFxRate > 0) {
      const bps = (Math.abs(tx.appliedFxRate - tx.midMarketFxRate) / tx.midMarketFxRate) * 10_000;
      if (bps > thresholds.fxSlippageBps) {
        pay06Count += 1;
        const slippageInr = Math.round((bps / 10_000) * tx.ledgerAmountInr);
        pay06Exp += slippageInr;
        if (pay06Samples.length < MAX_EVIDENCE_SAMPLES) {
          pay06Samples.push({
            recordId: tx.txnId,
            summary: `${tx.sourceCurrency} applied ${tx.appliedFxRate} vs mid ${tx.midMarketFxRate} (+${bps.toFixed(1)} bps)`,
            exposureInr: slippageInr,
            rawPayload: {
              txnId: tx.txnId,
              sourceCurrency: tx.sourceCurrency,
              appliedFxRate: tx.appliedFxRate,
              midMarketFxRate: tx.midMarketFxRate,
              slippageBps: Number(bps.toFixed(2)),
              thresholdBps: thresholds.fxSlippageBps,
            },
          });
        }
      }
    }

    // AML-01: Sanctions / High-Risk Corridor without EDD
    if (tx.sanctionsHit || (tx.highRiskCorridor && !tx.eddApproved)) {
      aml01Count += 1;
      aml01Exp += tx.ledgerAmountInr;
      if (aml01Samples.length < MAX_EVIDENCE_SAMPLES) {
        aml01Samples.push({
          recordId: tx.txnId,
          summary: tx.sanctionsHit
            ? `Sanctions Watchlist Hit (${tx.sourceCountry}) — Immediate Freeze Required`
            : `High-Risk Corridor (${tx.sourceCountry}) processed without EDD approval`,
          exposureInr: tx.ledgerAmountInr,
          rawPayload: {
            txnId: tx.txnId,
            sourceCountry: tx.sourceCountry,
            sanctionsHit: tx.sanctionsHit,
            highRiskCorridor: tx.highRiskCorridor,
            eddApproved: tx.eddApproved,
          },
        });
      }
    }

    // AML-02: Dormant > dormantDaysThreshold + Exact Round-Figure Wire >= ₹10L
    if (
      tx.accountDormantDays > thresholds.dormantDaysThreshold &&
      tx.ledgerAmountInr >= 1_000_000 &&
      tx.ledgerAmountInr % 100_000 === 0
    ) {
      aml02Count += 1;
      aml02Exp += tx.ledgerAmountInr;
      if (aml02Samples.length < MAX_EVIDENCE_SAMPLES) {
        aml02Samples.push({
          recordId: tx.txnId,
          summary: `Dormant ${tx.accountDormantDays}d account received exact ₹${tx.ledgerAmountInr.toLocaleString('en-IN')} wire`,
          exposureInr: tx.ledgerAmountInr,
          rawPayload: {
            txnId: tx.txnId,
            beneficiaryId: tx.beneficiaryId,
            accountDormantDays: tx.accountDormantDays,
            thresholdDays: thresholds.dormantDaysThreshold,
            ledgerAmountInr: tx.ledgerAmountInr,
          },
        });
      }
    }
  }

  // --- PAY-05: Entity-Graph Structuring (Union-Find across PAN / IEC / Device / IBAN / Pair) ---
  const entityGraphClusters = detectEntityGraphStructuring(
    transactions,
    thresholds.structuringWindowMins,
    PA_CB_CAP_INR
  );
  const pay05Count = entityGraphClusters.length;
  const pay05Exp = entityGraphClusters.reduce((acc, c) => acc + c.cumulativeInr, 0);
  const pay05Samples: EvidenceSample[] = entityGraphClusters.slice(0, MAX_EVIDENCE_SAMPLES).map((c) => {
    const idTags = c.sharedIdentifiers.map((s) => `${s.type}:${s.value}`).join(', ');
    return {
      recordId: c.txnIds[0] ?? c.clusterId,
      summary: `${c.clusterId} [${c.isMultiHopMuleRing ? 'Multi-Sender Ring' : 'Pair Split'} · ${idTags}]: ${c.txnCount} transfers totaling ₹${c.cumulativeInr.toLocaleString('en-IN')} in ${c.windowMinsActual}m`,
      exposureInr: c.cumulativeInr,
      rawPayload: {
        clusterId: c.clusterId,
        isMultiHopMuleRing: c.isMultiHopMuleRing,
        sharedIdentifiers: c.sharedIdentifiers,
        senderIds: c.senderIds,
        beneficiaryIds: c.beneficiaryIds,
        txnIds: c.txnIds,
        windowMinsThreshold: thresholds.structuringWindowMins,
        cumulativeInr: c.cumulativeInr,
        rbiPaCbCapInr: PA_CB_CAP_INR,
      },
    };
  });

  // --- ITGC-01..04 ---
  const itgc01Hits = changes.filter(
    (c) => c.commitAuthor.toLowerCase() === c.prodDeployApprover.toLowerCase()
  );
  const itgc02Hits = changes.filter(
    (c) => !c.changeTicketId || c.changeTicketId.trim() === '' || c.commitTimestampMs > c.approvalTimestampMs
  );
  const itgc03Hits = accessLogs.filter(
    (a) =>
      a.status === 'ACTIVE' &&
      ((a.hasProdDbWrite && a.daysInactive > 90) ||
        (a.department === 'Finance Ops' && a.hasProdDbWrite))
  );
  const itgc04Hits = residencyLogs.filter(
    (r) =>
      (!r.primaryRegion.startsWith('ap-south-') && !r.indiaMirrorActive) ||
      r.openHighIncidentHoursUnreported > 6
  );

  const ruleResults: RawRuleEvaluation['ruleResults'] = [
    {
      ruleId: 'PAY-01',
      pillar: 'PAYMENTS_RBI',
      name: 'ECA / Escrow Safeguarding Deficit & Co-Mingling',
      severity: 'HIGH',
      citation: 'RBI PA Master Directions (Sep 15, 2025)',
      owner: 'Treasury & Safeguarding Ops',
      exposureCategory: 'DIRECT_FINANCIAL',
      dataSource: 'BASELINE_FIXTURE',
      exceptionCount: pay01Samples.length,
      financialExposureInr: pay01DirectDeficitInr,
      status: pay01Samples.length === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary:
        'Unsettled merchant payout liability exceeds ring-fenced AD-I ECA balance; premature fee sweep is the co-mingling root cause.',
      remediationAction: 'Block fee sweep until NEFT/IMPS UTR settlement confirmation and top up ECA.',
      samples: pay01Samples,
    },
    {
      ruleId: 'PAY-02',
      pillar: 'PAYMENTS_RBI',
      name: `3-Way Rail Recon Break (> ₹${thresholds.reconToleranceInr.toLocaleString('en-IN')} tol.)`,
      severity: 'HIGH',
      citation: 'RBI PA Recon & Internal Financial Controls',
      owner: 'Payments Recon Engineering',
      exposureCategory: 'DIRECT_FINANCIAL',
      dataSource: txnDataSource,
      exceptionCount: pay02Count,
      financialExposureInr: pay02Exp,
      status: pay02Count === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary: `Partner bank payout diverged from global ledger beyond ₹${thresholds.reconToleranceInr.toLocaleString('en-IN')} tolerance.`,
      remediationAction: 'Enforce idempotent payout hash check before NEFT/IMPS dispatch.',
      samples: pay02Samples,
    },
    {
      ruleId: 'PAY-03',
      pillar: 'PAYMENTS_RBI',
      name: 'PA-CB ₹25 Lakh Per-Transaction Cap Breach',
      severity: 'HIGH',
      citation: 'RBI PA-CB Directions (Sep 15, 2025)',
      owner: 'Cross-Border Rail Engineering',
      exposureCategory: 'REGULATORY_VOLUME',
      dataSource: txnDataSource,
      exceptionCount: pay03Count,
      financialExposureInr: pay03Exp,
      status: pay03Count === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary: 'Single export transfer > ₹25L routed on PA-CB instead of AD-I channel.',
      remediationAction: 'Add hard pre-flight gateway cap check rejecting PA-CB txns > ₹25,00,000.',
      samples: pay03Samples,
    },
    {
      ruleId: 'PAY-04',
      pillar: 'PAYMENTS_RBI',
      name: 'FEMA / FETERS EDPMS-IDPMS Purpose Code Breach',
      severity: 'MEDIUM',
      citation: 'FEMA 1999 / RBI FETERS Master List',
      owner: 'India Regulatory Compliance',
      exposureCategory: 'REGULATORY_VOLUME',
      dataSource: txnDataSource,
      exceptionCount: pay04Count,
      financialExposureInr: pay04Exp,
      status: pay04Count === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary: 'Remittances processed with blank, unmapped, or Inward P-code / Outward S-code mismatched FETERS codes.',
      remediationAction: 'Enforce strict Inward (P-code/EDPMS) vs Outward (S-code/IDPMS) RBI FETERS enum guard.',
      samples: pay04Samples,
    },
    {
      ruleId: 'PAY-05',
      pillar: 'PAYMENTS_RBI',
      name: `Entity-Graph Structuring (>₹25L / ${thresholds.structuringWindowMins}m)`,
      severity: 'HIGH',
      citation: 'PMLA 2002 / RBI PA-CB Anti-Structuring',
      owner: 'FinCrime & Velocity Controls',
      exposureCategory: 'REGULATORY_VOLUME',
      dataSource: txnDataSource,
      exceptionCount: pay05Count,
      financialExposureInr: pay05Exp,
      status: pay05Count === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary: `Linked PAN / IEC / Device / IBAN clusters split > ₹25L into 3+ transfers within ${thresholds.structuringWindowMins} mins.`,
      remediationAction: 'Deploy entity-graph cumulative velocity circuit breaker across PAN, Device & IBAN.',
      samples: pay05Samples,
    },
    {
      ruleId: 'PAY-06',
      pillar: 'PAYMENTS_RBI',
      name: `FX Slippage / Silent Rate Drift (> ${thresholds.fxSlippageBps} bps)`,
      severity: 'MEDIUM',
      citation: 'Pricing Integrity & Treasury Policy',
      owner: 'FX Pricing Platform Team',
      exposureCategory: 'DIRECT_FINANCIAL',
      dataSource: txnDataSource,
      exceptionCount: pay06Count,
      financialExposureInr: pay06Exp,
      status: pay06Count === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary: `Applied customer FX rates drifted > ${thresholds.fxSlippageBps} bps off mid-market benchmark.`,
      remediationAction: 'Add automated FX quote staleness guard (< 30s TTL) & bps circuit breaker.',
      samples: pay06Samples,
    },
    {
      ruleId: 'AML-01',
      pillar: 'AML_PMLA',
      name: 'Sanctions Hit / High-Risk Corridor Without EDD',
      severity: 'HIGH',
      citation: 'PMLA 2002 / RBI KYC Master Directions',
      owner: 'AML & Sanctions Operations',
      exposureCategory: 'REGULATORY_VOLUME',
      dataSource: txnDataSource,
      exceptionCount: aml01Count,
      financialExposureInr: aml01Exp,
      status: aml01Count === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary: 'Watchlist match or FATF high-risk transfer cleared without EDD_APPROVED flag.',
      remediationAction: 'Hard-block settlement queue on sanctions/high-risk flag pending MLRO sign-off.',
      samples: aml01Samples,
    },
    {
      ruleId: 'AML-02',
      pillar: 'AML_PMLA',
      name: `Dormant Account (>${thresholds.dormantDaysThreshold}d) Round-Wire Burst`,
      severity: 'MEDIUM',
      citation: 'PMLA 2002 / FIU-IND STR Typologies',
      owner: 'FIU-IND Surveillance Team',
      exposureCategory: 'REGULATORY_VOLUME',
      dataSource: txnDataSource,
      exceptionCount: aml02Count,
      financialExposureInr: aml02Exp,
      status: aml02Count === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary: `Accounts dormant > ${thresholds.dormantDaysThreshold}d received sudden exact round-figure wires >= ₹10L.`,
      remediationAction: 'Auto-route dormant account high-value round wires to FIU-IND STR review queue.',
      samples: aml02Samples,
    },
    {
      ruleId: 'ITGC-01',
      pillar: 'ITGC_CYBER',
      name: 'CI/CD Segregation of Duties (Self-Approved Release)',
      severity: 'HIGH',
      citation: 'RBI DPSS/2026-27/475 (Nov 5, 2026)',
      owner: 'Platform Security / DevSecOps',
      exposureCategory: 'CONTROL_NON_FINANCIAL',
      dataSource: 'BASELINE_FIXTURE',
      exceptionCount: itgc01Hits.length,
      financialExposureInr: 0,
      status: itgc01Hits.length === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary: 'Commit author self-approved production deployment on fx-pricing-engine.',
      remediationAction: 'Enforce GitHub/GitLab branch protection requiring independent CODEOWNER approval.',
      samples: itgc01Hits.map((c) => ({
        recordId: c.deployId,
        summary: `${c.service}: ${c.commitAuthor} both authored & approved prod deploy`,
        exposureInr: 0,
      })),
    },
    {
      ruleId: 'ITGC-02',
      pillar: 'ITGC_CYBER',
      name: 'Unapproved / Backdated Production Deployment',
      severity: 'HIGH',
      citation: 'RBI Non-Bank PSO Change Controls',
      owner: 'Release Engineering',
      exposureCategory: 'CONTROL_NON_FINANCIAL',
      dataSource: 'BASELINE_FIXTURE',
      exceptionCount: itgc02Hits.length,
      financialExposureInr: 0,
      status: itgc02Hits.length === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary: 'Production release deployed without valid CAB ticket or commit after approval.',
      remediationAction: 'Gate CI/CD pipeline on verified Jira/ServiceNow ticket with timestamp ordering check.',
      samples: itgc02Hits.map((c) => ({
        recordId: c.deployId,
        summary: `${c.service}: ticket=${c.changeTicketId ?? 'MISSING'} (commit after approval)`,
        exposureInr: 0,
      })),
    },
    {
      ruleId: 'ITGC-03',
      pillar: 'ITGC_CYBER',
      name: 'Dormant Privileged / Finance Ops Prod DB Write',
      severity: 'MEDIUM',
      citation: 'RBI DPSS/2026-27/475 IAM Least Privilege',
      owner: 'IAM & Database Security',
      exposureCategory: 'CONTROL_NON_FINANCIAL',
      dataSource: 'BASELINE_FIXTURE',
      exceptionCount: itgc03Hits.length,
      financialExposureInr: 0,
      status: itgc03Hits.length === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary: 'Dormant DBA (>90d) and Finance Ops user hold direct production DB write access.',
      remediationAction: 'Auto-revoke inactive privileged roles at 90d and enforce read-only for Finance Ops.',
      samples: itgc03Hits.map((a) => ({
        recordId: a.userId,
        summary: `${a.department} (${a.role}) — inactive ${a.daysInactive}d, prodDbWrite=${a.hasProdDbWrite}`,
        exposureInr: 0,
      })),
    },
    {
      ruleId: 'ITGC-04',
      pillar: 'ITGC_CYBER',
      name: 'RBI Data Localisation & 6-Hr Cyber Incident SLA',
      severity: 'HIGH',
      citation: 'RBI/2017-18/153 & DPSS/2026-27/475',
      owner: 'Cloud Infra & CISO Office',
      exposureCategory: 'CONTROL_NON_FINANCIAL',
      dataSource: 'BASELINE_FIXTURE',
      exceptionCount: itgc04Hits.length,
      financialExposureInr: 0,
      status: itgc04Hits.length === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary: 'India payment replica hosted in eu-west-1 without India mirror + incident > 6h SLA.',
      remediationAction: 'Migrate primary replica to ap-south-2 (Hyderabad) and automate 6h RBI alert workflow.',
      samples: itgc04Hits.map((r) => ({
        recordId: r.serviceId,
        summary: `Region=${r.primaryRegion}, IndiaMirror=${r.indiaMirrorActive}, UnreportedIncident=${r.openHighIncidentHoursUnreported}h`,
        exposureInr: 0,
      })),
    },
  ];

  return { ruleResults, entityGraphClusters };
}

/**
 * Pure 12-rule deterministic Continuous Audit scanner (6 Payments/RBI + 2 AML/PMLA + 4 ITGC/Cyber).
 * Protects Audit Independence: policyStatus & Board Control Health always stay anchored to locked
 * POLICY_AUDIT_THRESHOLDS even when the What-If Sensitivity Simulation sliders move.
 */
export function runContinuousAudit(
  dataset: AuditDataset,
  thresholds: AuditThresholds = POLICY_AUDIT_THRESHOLDS,
  options: RunAuditOptions = {}
): ContinuousAuditReport {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const isCustomCsv = Boolean(options.isCustomCsv);
  const isSimulationMode = isThresholdSimulationActive(thresholds);

  const simEval = evaluateRulesPass(dataset, thresholds, isCustomCsv);
  const policyEval = isSimulationMode
    ? evaluateRulesPass(dataset, POLICY_AUDIT_THRESHOLDS, isCustomCsv)
    : simEval;

  const ruleResults: AuditRuleResult[] = simEval.ruleResults.map((simRule, idx) => {
    const policyRule = policyEval.ruleResults[idx];
    const policyStatus: 'OPEN' | 'VERIFIED_CLOSED' =
      policyRule.exceptionCount === 0 ? 'VERIFIED_CLOSED' : 'OPEN';
    // Audit Independence guard: Simulation mode can never turn an OPEN policy finding green CLOSED
    const effectiveStatus: 'OPEN' | 'VERIFIED_CLOSED' =
      policyStatus === 'OPEN' ? 'OPEN' : simRule.status;

    return {
      ...simRule,
      status: effectiveStatus,
      policyExceptionCount: policyRule.exceptionCount,
      policyExposureInr: policyRule.financialExposureInr,
      policyStatus,
    };
  });

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const scanDurationMs = Math.max(1, Math.round((t1 - t0) * 10) / 10);
  const totalItgcRecordsScanned =
    dataset.changes.length + dataset.accessLogs.length + dataset.residencyLogs.length;
  const rowsPerSecond = Math.round(
    ((dataset.transactions.length + totalItgcRecordsScanned) / scanDurationMs) * 1000
  );

  // Board Health KPIs stay strictly anchored to policyStatus
  const policyOpenRules = ruleResults.filter((r) => r.policyStatus === 'OPEN');
  const highRiskOpenCount = policyOpenRules.filter((r) => r.severity === 'HIGH').length;
  const mediumRiskOpenCount = policyOpenRules.filter((r) => r.severity === 'MEDIUM').length;
  const controlHealthScore = Math.round(
    ((ruleResults.length - policyOpenRules.length) / ruleResults.length) * 100
  );

  const grossExceptionCount = ruleResults.reduce((acc, r) => acc + r.exceptionCount, 0);
  const directFinancialExposureInr = ruleResults
    .filter((r) => r.exposureCategory === 'DIRECT_FINANCIAL')
    .reduce((acc, r) => acc + r.financialExposureInr, 0);
  const regulatoryBreachVolumeInr = ruleResults
    .filter((r) => r.exposureCategory === 'REGULATORY_VOLUME')
    .reduce((acc, r) => acc + r.financialExposureInr, 0);
  const totalExposureInr = directFinancialExposureInr + regulatoryBreachVolumeInr;

  const forensics = runForensicAnalytics(dataset, ruleResults, simEval.entityGraphClusters);

  return {
    totalTransactionsScanned: dataset.transactions.length,
    totalItgcRecordsScanned,
    scanDurationMs,
    rowsPerSecond,
    isSimulationMode,
    activeThresholds: thresholds,
    policyThresholds: POLICY_AUDIT_THRESHOLDS,
    isCustomCsvActive: isCustomCsv,
    controlHealthScore,
    totalOpenFindings: policyOpenRules.length,
    highRiskOpenCount,
    mediumRiskOpenCount,
    grossExceptionCount,
    directFinancialExposureInr,
    regulatoryBreachVolumeInr,
    totalExposureInr,
    escrow: dataset.escrow,
    ruleResults,
    forensics,
  };
}

const TXN_CSV_HEADER =
  'txnId,senderId,beneficiaryId,senderPan,iecCode,deviceFingerprint,beneficiaryIban,sourceCurrency,sourceCountry,direction,ledgerAmountInr,fxEngineAmountInr,partnerBankPayoutInr,appliedFxRate,midMarketFxRate,purposeCode,railType,sanctionsHit,highRiskCorridor,eddApproved,accountDormantDays';

export const SAMPLE_TXN_CSV = [
  TXN_CSV_HEADER,
  'CSV-001,SND-1,BEN-1,AAACP1001A,0512001001,DEV-101,US29BANK001,USD,US,INWARD,850000,850000,850000,84.55,84.50,P0802,PA_CB,false,false,true,12',
  'CSV-002,SND-2,BEN-2,BBBCK2002B,0512002002,DEV-202,GB29BANK002,GBP,GB,INWARD,2750000,2750000,2750000,107.25,107.20,P0807,PA_CB,false,false,true,5',
  'CSV-003,SND-3,BEN-3,CCCDM3003C,0512003003,DEV-303,AE29BANK003,USD,FATF-GREY,INWARD,1500000,1500000,1480000,85.20,84.50,S0802,PA_CB,false,true,false,240',
].join('\n');

export function serializeTransactionsToCsv(transactions: PaymentTxn[]): string {
  const lines = new Array<string>(transactions.length + 1);
  lines[0] = TXN_CSV_HEADER;
  for (let i = 0; i < transactions.length; i += 1) {
    const tx = transactions[i];
    lines[i + 1] = [
      tx.txnId,
      tx.senderId,
      tx.beneficiaryId,
      tx.senderPan ?? '',
      tx.iecCode ?? '',
      tx.deviceFingerprint ?? '',
      tx.beneficiaryIban ?? '',
      tx.sourceCurrency,
      tx.sourceCountry,
      tx.direction ?? 'INWARD',
      tx.ledgerAmountInr,
      tx.fxEngineAmountInr,
      tx.partnerBankPayoutInr,
      tx.appliedFxRate,
      tx.midMarketFxRate,
      tx.purposeCode,
      tx.railType,
      tx.sanctionsHit,
      tx.highRiskCorridor,
      tx.eddApproved,
      tx.accountDormantDays,
    ].join(',');
  }
  return lines.join('\n');
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseTransactionsCsv(csvText: string): PaymentTxn[] {
  const cleanedText = csvText.replace(/^\uFEFF/, '');
  const rows = cleanedText
    .split(/\r?\n/)
    .map((r) => r.trim())
    .filter((r) => r.length > 0);
  if (rows.length < 2) {
    throw new Error('CSV must contain a header row and at least one transaction row.');
  }
  const headers = splitCsvLine(rows[0]);
  const required = ['txnId', 'senderId', 'beneficiaryId', 'ledgerAmountInr', 'partnerBankPayoutInr'];
  for (const r of required) {
    if (!headers.includes(r)) {
      throw new Error(`Missing required CSV column "${r}".`);
    }
  }
  const idx = (c: string) => headers.indexOf(c);
  const now = Date.now();
  return rows.slice(1).map((line, i) => {
    const cells = splitCsvLine(line);
    const num = (col: string, fallback = 0) => {
      const ix = idx(col);
      if (ix < 0) return fallback;
      const raw = (cells[ix] ?? '').replace(/,/g, '');
      if (raw === '') return fallback;
      const n = Number(raw);
      return Number.isFinite(n) ? n : fallback;
    };
    const bool = (col: string, fallback = false) =>
      idx(col) >= 0 ? (cells[idx(col)] ?? '').toLowerCase() === 'true' : fallback;
    const rawDir = idx('direction') >= 0 ? (cells[idx('direction')] ?? '').toUpperCase() : 'INWARD';
    const direction: 'INWARD' | 'OUTWARD' = rawDir === 'OUTWARD' ? 'OUTWARD' : 'INWARD';
    const ledger = num('ledgerAmountInr');
    return {
      txnId: cells[idx('txnId')] || `CSV-${i + 1}`,
      timestampMs: now + i * 60_000,
      senderId: cells[idx('senderId')] || 'SND-CSV',
      beneficiaryId: cells[idx('beneficiaryId')] || 'BEN-CSV',
      senderPan: idx('senderPan') >= 0 ? cells[idx('senderPan')] || undefined : undefined,
      iecCode: idx('iecCode') >= 0 ? cells[idx('iecCode')] || undefined : undefined,
      deviceFingerprint:
        idx('deviceFingerprint') >= 0 ? cells[idx('deviceFingerprint')] || undefined : undefined,
      beneficiaryIban:
        idx('beneficiaryIban') >= 0 ? cells[idx('beneficiaryIban')] || undefined : undefined,
      sourceCurrency: (cells[idx('sourceCurrency')] as PaymentTxn['sourceCurrency']) || 'USD',
      sourceCountry: idx('sourceCountry') >= 0 ? cells[idx('sourceCountry')] : 'US',
      direction,
      ledgerAmountInr: ledger,
      fxEngineAmountInr: num('fxEngineAmountInr', ledger),
      partnerBankPayoutInr: num('partnerBankPayoutInr', ledger),
      appliedFxRate: num('appliedFxRate', 84.5),
      midMarketFxRate: num('midMarketFxRate', 84.5),
      purposeCode: idx('purposeCode') >= 0 ? cells[idx('purposeCode')] : 'P0802',
      railType: idx('railType') >= 0 && cells[idx('railType')] === 'AD_I_BANK' ? 'AD_I_BANK' : 'PA_CB',
      settlementHours: 6,
      sanctionsHit: bool('sanctionsHit', false),
      highRiskCorridor: bool('highRiskCorridor', false),
      eddApproved: bool('eddApproved', true),
      accountDormantDays: num('accountDormantDays', 10),
    };
  });
}

export function buildBoardAuditMemoMarkdown(
  report: ContinuousAuditReport,
  netSummary?: NetAuditSummary,
  dispositionHistory: DispositionAuditEvent[] = []
): string {
  const lines: string[] = [
    '# AssureFlow — Audit Committee & RBI Continuous Assurance Memo',
    '',
    `- **Data Mode**: ${report.isCustomCsvActive ? 'Uploaded Custom CSV (Txn Rules) + Baseline ITGC/ECA Fixtures' : 'Full Synthetic Multi-Rail Pack + Baseline ITGC/ECA Fixtures'}`,
    `- **Threshold Mode**: ${report.isSimulationMode ? 'WHAT-IF SIMULATION ACTIVE (Policy Health & Status Anchored to Policy)' : 'Locked Policy Thresholds'}`,
    `- **Population Tested**: ${report.totalTransactionsScanned.toLocaleString('en-IN')} Cross-Border Payments + ${report.totalItgcRecordsScanned} ITGC/Cloud Controls`,
    `- **Engine Scan Latency**: ${report.scanDurationMs} ms (${report.rowsPerSecond.toLocaleString('en-IN')} rows/sec)`,
    `- **Control Health Score (Policy)**: ${report.controlHealthScore}% (${report.totalOpenFindings} Open Policy Controls: ${report.highRiskOpenCount} High, ${report.mediumRiskOpenCount} Medium)`,
    `- **Direct Financial / Safeguarding Deficit**: ₹${(netSummary?.netDirectExposureInr ?? report.directFinancialExposureInr).toLocaleString('en-IN')} Net (₹${report.directFinancialExposureInr.toLocaleString('en-IN')} Gross)`,
    `- **Gross Regulatory / AML Volume at Breach**: ₹${(netSummary?.netRegulatoryVolumeInr ?? report.regulatoryBreachVolumeInr).toLocaleString('en-IN')} Net (₹${report.regulatoryBreachVolumeInr.toLocaleString('en-IN')} Gross)`,
    ...(netSummary
      ? [
          `- **Exception Triage**: ${netSummary.grossExceptions} Gross → ${netSummary.netValidatedFindings} Net Validated (${netSummary.falsePositiveExceptions} False Positives, ${netSummary.riskAcceptedExceptions} Risk Accepted)`,
        ]
      : []),
    '',
    '## Control Findings Summary',
    ...report.ruleResults.map(
      (r) =>
        `- **${r.ruleId} — ${r.name}** [${r.severity} | Policy: ${r.policyStatus} | Source: ${r.dataSource}]: ${r.exceptionCount} exceptions (Exposure ₹${r.financialExposureInr.toLocaleString('en-IN')}) · *Citation*: ${r.citation}`
    ),
    '',
    '## Append-Only Auditor Disposition Trail',
    ...(dispositionHistory.length === 0
      ? ['- No exception dispositions logged in current session.']
      : dispositionHistory.map(
          (ev) =>
            `- [${ev.timestamp}] **${ev.ruleId} / ${ev.recordId}**: ${ev.previousStatus} → **${ev.newStatus}** by ${ev.auditorRole} (Reviewer: ${ev.reviewerSignOff}) — "${ev.rationale}"`
        )),
  ];
  return lines.join('\n');
}
