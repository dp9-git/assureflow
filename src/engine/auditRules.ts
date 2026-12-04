import {
  AuditDataset,
  AuditRuleResult,
  AuditThresholds,
  ContinuousAuditReport,
  DEFAULT_AUDIT_THRESHOLDS,
  EvidenceSample,
  PaymentTxn,
} from './types';

const VALID_RBI_PURPOSE_CODES = new Set(['P0802', 'P0803', 'P1004', 'P1007', 'P1014', 'P0102']);
const PA_CB_CAP_INR = 2_500_000;
const MAX_EVIDENCE_SAMPLES = 500;

/**
 * Pure 12-rule deterministic Continuous Audit scanner (6 Payments/RBI + 2 AML/PMLA + 4 ITGC/Cyber).
 * Supports live threshold sensitivity tuning (recon tolerance, FX bps, structuring window, dormant days).
 */
export function runContinuousAudit(
  dataset: AuditDataset,
  thresholds: AuditThresholds = DEFAULT_AUDIT_THRESHOLDS
): ContinuousAuditReport {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const { transactions, escrow, changes, accessLogs, residencyLogs } = dataset;
  const structuringWindowMs = Math.max(1, thresholds.structuringWindowMins) * 60 * 1000;

  // --- PAY-01: ECA / Escrow Safeguarding ---
  const escrowDeficit = Math.max(0, escrow.unsettledMerchantLiabilityInr - escrow.ecaBankBalanceInr);
  const pay01Samples: EvidenceSample[] = [];
  if (escrowDeficit > 0) {
    pay01Samples.push({
      recordId: `ECA-${escrow.date}`,
      summary: `ECA Balance ₹${escrow.ecaBankBalanceInr.toLocaleString('en-IN')} < Unsettled Liability ₹${escrow.unsettledMerchantLiabilityInr.toLocaleString('en-IN')}`,
      exposureInr: escrowDeficit,
    });
  }
  if (escrow.prematureFeeSweepInr > 0) {
    pay01Samples.push({
      recordId: `SWEEP-${escrow.date}`,
      summary: `Premature fee sweep of ₹${escrow.prematureFeeSweepInr.toLocaleString('en-IN')} prior to merchant settlement`,
      exposureInr: escrow.prematureFeeSweepInr,
    });
  }
  if (escrow.interestCreditedInr > 0) {
    pay01Samples.push({
      recordId: `INT-${escrow.date}`,
      summary: `Interest ₹${escrow.interestCreditedInr.toLocaleString('en-IN')} credited to PA-CB ECA (prohibited by RBI)`,
      exposureInr: escrow.interestCreditedInr,
    });
  }

  // --- Single-pass scan over all transactions for PAY-02, PAY-03, PAY-04, PAY-06, AML-01, AML-02 ---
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

  // Pair grouping for PAY-05 structuring velocity
  const pairBuckets = new Map<string, PaymentTxn[]>();

  for (let i = 0; i < transactions.length; i += 1) {
    const tx = transactions[i];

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

    // PAY-04: FEMA Purpose Code
    if (!VALID_RBI_PURPOSE_CODES.has(tx.purposeCode)) {
      pay04Count += 1;
      pay04Exp += tx.ledgerAmountInr;
      if (pay04Samples.length < MAX_EVIDENCE_SAMPLES) {
        pay04Samples.push({
          recordId: tx.txnId,
          summary: `Missing/Invalid RBI Purpose Code ("${tx.purposeCode || 'BLANK'}") on ${tx.sourceCurrency}→INR export`,
          exposureInr: tx.ledgerAmountInr,
          rawPayload: {
            txnId: tx.txnId,
            sourceCurrency: tx.sourceCurrency,
            purposeCode: tx.purposeCode || null,
            ledgerAmountInr: tx.ledgerAmountInr,
          },
        });
      }
    }

    // PAY-05 Candidate bucket (PA-CB under ₹25L)
    if (tx.railType === 'PA_CB' && tx.ledgerAmountInr <= PA_CB_CAP_INR) {
      const key = `${tx.senderId}|${tx.beneficiaryId}`;
      const list = pairBuckets.get(key);
      if (list) list.push(tx);
      else pairBuckets.set(key, [tx]);
    }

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

  // --- PAY-05: Evaluate Structuring Clusters ---
  let pay05Count = 0;
  let pay05Exp = 0;
  const pay05Samples: EvidenceSample[] = [];
  for (const [pairKey, list] of pairBuckets.entries()) {
    if (list.length < 3) continue;
    list.sort((a, b) => a.timestampMs - b.timestampMs);
    let left = 0;
    let windowSum = 0;
    let flaggedPair = false;
    for (let right = 0; right < list.length; right += 1) {
      windowSum += list[right].ledgerAmountInr;
      while (list[right].timestampMs - list[left].timestampMs > structuringWindowMs) {
        windowSum -= list[left].ledgerAmountInr;
        left += 1;
      }
      const countInWin = right - left + 1;
      if (countInWin >= 3 && windowSum > PA_CB_CAP_INR && !flaggedPair) {
        flaggedPair = true;
        pay05Count += 1;
        pay05Exp += windowSum;
        if (pay05Samples.length < MAX_EVIDENCE_SAMPLES) {
          pay05Samples.push({
            recordId: list[left].txnId,
            summary: `${pairKey}: ${countInWin} split transfers totaling ₹${windowSum.toLocaleString('en-IN')} within ${thresholds.structuringWindowMins} mins`,
            exposureInr: windowSum,
            rawPayload: {
              pair: pairKey,
              transfersInWindow: countInWin,
              windowMins: thresholds.structuringWindowMins,
              cumulativeInr: windowSum,
              rbiPaCbCapInr: PA_CB_CAP_INR,
            },
          });
        }
      }
    }
  }

  // --- ITGC-01: CI/CD SoD ---
  const itgc01Hits = changes.filter(
    (c) => c.commitAuthor.toLowerCase() === c.prodDeployApprover.toLowerCase()
  );
  // --- ITGC-02: Unapproved / Backdated Prod Change ---
  const itgc02Hits = changes.filter(
    (c) => !c.changeTicketId || c.changeTicketId.trim() === '' || c.commitTimestampMs > c.approvalTimestampMs
  );
  // --- ITGC-03: Dormant Privileged or Finance Ops Prod DB Write ---
  const itgc03Hits = accessLogs.filter(
    (a) =>
      a.status === 'ACTIVE' &&
      ((a.hasProdDbWrite && a.daysInactive > 90) ||
        (a.department === 'Finance Ops' && a.hasProdDbWrite))
  );
  // --- ITGC-04: Data Localisation & 6-Hr Cyber Incident SLA ---
  const itgc04Hits = residencyLogs.filter(
    (r) =>
      (!r.primaryRegion.startsWith('ap-south-') && !r.indiaMirrorActive) ||
      r.openHighIncidentHoursUnreported > 6
  );

  const ruleResults: AuditRuleResult[] = [
    {
      ruleId: 'PAY-01',
      pillar: 'PAYMENTS_RBI',
      name: 'ECA / Escrow Safeguarding Deficit & Co-Mingling',
      severity: 'HIGH',
      citation: 'RBI PA Master Directions (Sep 15, 2025)',
      owner: 'Treasury & Safeguarding Ops',
      exceptionCount: pay01Samples.length,
      financialExposureInr: escrowDeficit + escrow.prematureFeeSweepInr,
      status: pay01Samples.length === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary:
        'Unsettled merchant payout liability exceeds ring-fenced AD-I ECA balance due to premature fee sweep.',
      remediationAction: 'Block fee sweep until NEFT/IMPS UTR settlement confirmation and top up ECA.',
      samples: pay01Samples,
    },
    {
      ruleId: 'PAY-02',
      pillar: 'PAYMENTS_RBI',
      name: '3-Way Rail Recon Break (Ledger ↔ FX ↔ Bank)',
      severity: 'HIGH',
      citation: 'RBI PA Recon & Internal Financial Controls',
      owner: 'Payments Recon Engineering',
      exceptionCount: pay02Count,
      financialExposureInr: pay02Exp,
      status: pay02Count === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary: 'Partner bank payout diverged from global ledger beyond ₹1 tolerance.',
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
      name: 'FEMA / EDPMS Invalid RBI Purpose Code',
      severity: 'MEDIUM',
      citation: 'FEMA 1999 / RBI EDPMS Reporting',
      owner: 'India Regulatory Compliance',
      exceptionCount: pay04Count,
      financialExposureInr: pay04Exp,
      status: pay04Count === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary: 'Inward export transfers processed with blank or unmapped RBI Purpose Codes.',
      remediationAction: 'Enforce strict schema enum validation against RBI Purpose Code master.',
      samples: pay04Samples,
    },
    {
      ruleId: 'PAY-05',
      pillar: 'PAYMENTS_RBI',
      name: 'Structuring / Split-Payment Velocity (>₹25L / 15m)',
      severity: 'HIGH',
      citation: 'PMLA 2002 / RBI PA-CB Anti-Structuring',
      owner: 'FinCrime & Velocity Controls',
      exceptionCount: pay05Count,
      financialExposureInr: pay05Exp,
      status: pay05Count === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary: 'Sender-beneficiary pairs split > ₹25L into 3 consecutive transfers within 15 mins.',
      remediationAction: 'Deploy rolling 15-min cumulative corridor velocity circuit breaker.',
      samples: pay05Samples,
    },
    {
      ruleId: 'PAY-06',
      pillar: 'PAYMENTS_RBI',
      name: 'FX Slippage / Silent Rate Drift (> 25 bps)',
      severity: 'MEDIUM',
      citation: 'Pricing Integrity & Treasury Policy',
      owner: 'FX Pricing Platform Team',
      exceptionCount: pay06Count,
      financialExposureInr: pay06Exp,
      status: pay06Count === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary: 'Applied customer FX rates drifted > 25 bps off mid-market benchmark.',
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
      name: 'Dormant Account High-Value Round-Wire Burst',
      severity: 'MEDIUM',
      citation: 'PMLA 2002 / FIU-IND STR Typologies',
      owner: 'FIU-IND Surveillance Team',
      exceptionCount: aml02Count,
      financialExposureInr: aml02Exp,
      status: aml02Count === 0 ? 'VERIFIED_CLOSED' : 'OPEN',
      rootCauseSummary: 'Accounts dormant > 180d received sudden exact round-figure wires >= ₹10L.',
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

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const scanDurationMs = Math.max(1, Math.round((t1 - t0) * 10) / 10);
  const totalItgcRecordsScanned = changes.length + accessLogs.length + residencyLogs.length;
  const rowsPerSecond = Math.round(((transactions.length + totalItgcRecordsScanned) / scanDurationMs) * 1000);

  const openRules = ruleResults.filter((r) => r.status === 'OPEN');
  const highRiskOpenCount = openRules.filter((r) => r.severity === 'HIGH').length;
  const mediumRiskOpenCount = openRules.filter((r) => r.severity === 'MEDIUM').length;
  const controlHealthScore = Math.round(((ruleResults.length - openRules.length) / ruleResults.length) * 100);
  const totalExposureInr = ruleResults.reduce((acc, r) => acc + r.financialExposureInr, 0);

  return {
    totalTransactionsScanned: transactions.length,
    totalItgcRecordsScanned,
    scanDurationMs,
    rowsPerSecond,
    controlHealthScore,
    totalOpenFindings: openRules.length,
    highRiskOpenCount,
    mediumRiskOpenCount,
    totalExposureInr,
    escrow,
    ruleResults,
  };
}

const TXN_CSV_HEADER =
  'txnId,senderId,beneficiaryId,sourceCurrency,sourceCountry,ledgerAmountInr,fxEngineAmountInr,partnerBankPayoutInr,appliedFxRate,midMarketFxRate,purposeCode,railType,sanctionsHit,highRiskCorridor,eddApproved,accountDormantDays';

export const SAMPLE_TXN_CSV = [
  TXN_CSV_HEADER,
  'CSV-001,SND-1,BEN-1,USD,US,850000,850000,850000,84.55,84.50,P0802,PA_CB,false,false,true,12',
  'CSV-002,SND-2,BEN-2,GBP,GB,2750000,2750000,2750000,107.25,107.20,P0802,PA_CB,false,false,true,5',
  'CSV-003,SND-3,BEN-3,USD,FATF-GREY,1500000,1500000,1480000,85.20,84.50,,PA_CB,false,true,false,240',
].join('\n');

/**
 * Serialize PaymentTxn rows into the same 16-column CSV schema accepted by parseTransactionsCsv,
 * allowing users and interviewers to inspect the full active synthetic dataset in Excel.
 */
export function serializeTransactionsToCsv(transactions: PaymentTxn[]): string {
  const lines = new Array<string>(transactions.length + 1);
  lines[0] = TXN_CSV_HEADER;
  for (let i = 0; i < transactions.length; i += 1) {
    const tx = transactions[i];
    lines[i + 1] = [
      tx.txnId,
      tx.senderId,
      tx.beneficiaryId,
      tx.sourceCurrency,
      tx.sourceCountry,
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
    const ledger = num('ledgerAmountInr');
    return {
      txnId: cells[idx('txnId')] || `CSV-${i + 1}`,
      timestampMs: now + i * 60_000,
      senderId: cells[idx('senderId')] || 'SND-CSV',
      beneficiaryId: cells[idx('beneficiaryId')] || 'BEN-CSV',
      sourceCurrency: (cells[idx('sourceCurrency')] as PaymentTxn['sourceCurrency']) || 'USD',
      sourceCountry: idx('sourceCountry') >= 0 ? cells[idx('sourceCountry')] : 'US',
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

export function buildBoardAuditMemoMarkdown(report: ContinuousAuditReport): string {
  const lines: string[] = [
    '# AssureFlow — Audit Committee & RBI Continuous Assurance Memo',
    '',
    `- **Population Tested**: ${report.totalTransactionsScanned.toLocaleString('en-IN')} Cross-Border Payments + ${report.totalItgcRecordsScanned} ITGC/Cloud Controls (100% population, zero sampling)`,
    `- **Engine Scan Latency**: ${report.scanDurationMs} ms (${report.rowsPerSecond.toLocaleString('en-IN')} rows/sec)`,
    `- **Control Health Score**: ${report.controlHealthScore}% (${report.totalOpenFindings} Open Findings: ${report.highRiskOpenCount} High, ${report.mediumRiskOpenCount} Medium)`,
    `- **Quantified Financial Exposure**: ₹${report.totalExposureInr.toLocaleString('en-IN')}`,
    '',
    '## Control Findings Summary',
    ...report.ruleResults.map(
      (r) =>
        `- **${r.ruleId} — ${r.name}** [${r.severity} | ${r.status}]: ${r.exceptionCount} exceptions (Exposure ₹${r.financialExposureInr.toLocaleString('en-IN')}) · *Citation*: ${r.citation} · *Owner*: ${r.owner}`
    ),
  ];
  return lines.join('\n');
}
