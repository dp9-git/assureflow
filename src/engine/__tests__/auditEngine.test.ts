import { describe, expect, it } from 'vitest';
import {
  buildBoardAuditMemoMarkdown,
  isThresholdSimulationActive,
  parseTransactionsCsv,
  runContinuousAudit,
  SAMPLE_TXN_CSV,
  serializeTransactionsToCsv,
} from '../auditRules';
import { appendExceptionDisposition, computeNetAuditSummary } from '../dispositions';
import { RBI_PURPOSE_CODES, validateRbiPurposeCode } from '../rbiPurposeCodes';
import { FORENSIC_SQL_CATALOG, PRODUCTION_SQL_CATALOG } from '../sqlCatalog';
import { generateSyntheticDataset } from '../syntheticGenerator';
import {
  buildImmutableWorkpaperManifest,
  renderWorkpaperMarkdown,
  verifyWorkpaperIntegrity,
} from '../workpaperBundle';
import {
  DispositionAuditEvent,
  POLICY_AUDIT_THRESHOLDS,
  RemediationState,
  RuleId,
} from '../types';

const ALL_RULES: RuleId[] = [
  'PAY-01',
  'PAY-02',
  'PAY-03',
  'PAY-04',
  'PAY-05',
  'PAY-06',
  'AML-01',
  'AML-02',
  'ITGC-01',
  'ITGC-02',
  'ITGC-03',
  'ITGC-04',
];

describe('AssureFlow 12-Rule Continuous Audit Engine', () => {
  it('detects all 12 baseline control anomalies across Payments/RBI, AML/PMLA, and ITGC', () => {
    const ds = generateSyntheticDataset(1000);
    const report = runContinuousAudit(ds);

    expect(report.totalTransactionsScanned).toBe(1000);
    expect(report.isSimulationMode).toBe(false);
    expect(report.ruleResults.length).toBe(12);
    expect(report.totalOpenFindings).toBe(12);
    expect(report.controlHealthScore).toBe(0);
    for (const id of ALL_RULES) {
      const r = report.ruleResults.find((x) => x.ruleId === id);
      expect(r?.status).toBe('OPEN');
      expect(r?.policyStatus).toBe('OPEN');
      expect(r?.exceptionCount).toBeGreaterThan(0);
      expect(PRODUCTION_SQL_CATALOG[id]).toContain('SELECT');
    }
  });

  it('reaches 100% Control Health (0 open findings) when all 12 controls are remediated', () => {
    const allFixed: RemediationState = {};
    for (const id of ALL_RULES) allFixed[id] = true;

    const ds = generateSyntheticDataset(1000, allFixed);
    const report = runContinuousAudit(ds);

    expect(report.totalOpenFindings).toBe(0);
    expect(report.controlHealthScore).toBe(100);
    expect(report.directFinancialExposureInr).toBe(0);
    expect(report.regulatoryBreachVolumeInr).toBe(0);
    expect(report.totalExposureInr).toBe(0);
  });

  it('protects Audit Independence: loosening Simulation sliders NEVER turns an OPEN policy finding CLOSED', () => {
    const ds = generateSyntheticDataset(1000);
    const looseThresholds = {
      ...POLICY_AUDIT_THRESHOLDS,
      fxSlippageBps: 80, // Higher than +62 bps anomaly, so simulated hits drop to 0
      dormantDaysThreshold: 300,
    };

    expect(isThresholdSimulationActive(looseThresholds)).toBe(true);
    const simReport = runContinuousAudit(ds, looseThresholds);
    expect(simReport.isSimulationMode).toBe(true);

    const pay06 = simReport.ruleResults.find((r) => r.ruleId === 'PAY-06')!;
    // Simulated count drops to 0 and title dynamically reflects active 80 bps knob...
    expect(pay06.exceptionCount).toBe(0);
    expect(pay06.name).toContain('80 bps');
    // ...but locked policy baseline stays OPEN, keeping effective status OPEN & Board Health anchored
    expect(pay06.policyExceptionCount).toBe(4);
    expect(pay06.policyStatus).toBe('OPEN');
    expect(pay06.status).toBe('OPEN');
    expect(simReport.controlHealthScore).toBe(0);
    expect(simReport.totalOpenFindings).toBe(12);
  });

  it('eliminates PAY-01 double-counting and splits Direct Financial Deficit vs Regulatory Breach Volume', () => {
    const ds = generateSyntheticDataset(1000);
    const report = runContinuousAudit(ds);

    const pay01 = report.ruleResults.find((r) => r.ruleId === 'PAY-01')!;
    // Net shortfall is ₹14.25 Cr - ₹13.97 Cr = ₹28,00,000 (NOT ₹28L + ₹8.5L = ₹36.5L)
    expect(pay01.financialExposureInr).toBe(2_800_000);
    const sweepSample = pay01.samples.find((s) => s.recordId.startsWith('SWEEP-'))!;
    expect(sweepSample.exposureInr).toBe(0);
    expect(sweepSample.summary.toLowerCase()).toContain('not double-counted');
    expect(pay01.samples.reduce((acc, s) => acc + s.exposureInr, 0)).toBe(2_800_000);

    const directSum = report.ruleResults
      .filter((r) => r.exposureCategory === 'DIRECT_FINANCIAL')
      .reduce((acc, r) => acc + r.financialExposureInr, 0);
    const regSum = report.ruleResults
      .filter((r) => r.exposureCategory === 'REGULATORY_VOLUME')
      .reduce((acc, r) => acc + r.financialExposureInr, 0);

    expect(report.directFinancialExposureInr).toBe(directSum);
    expect(report.regulatoryBreachVolumeInr).toBe(regSum);
    expect(report.totalExposureInr).toBe(directSum + regSum);
  });

  it('validates RBI FETERS Purpose Codes across 50+ P-codes (Inward/EDPMS) & S-codes (Outward/IDPMS)', () => {
    expect(RBI_PURPOSE_CODES.length).toBeGreaterThanOrEqual(50);
    expect(validateRbiPurposeCode('P0807', 'INWARD').valid).toBe(true);
    expect(validateRbiPurposeCode('S0802', 'OUTWARD').valid).toBe(true);

    // Direction mismatches & unknown/blank codes must be blocked
    const sOnInward = validateRbiPurposeCode('S0802', 'INWARD');
    expect(sOnInward.valid).toBe(false);
    expect(sOnInward.reason).toContain('Direction mismatch');

    const pOnOutward = validateRbiPurposeCode('P0802', 'OUTWARD');
    expect(pOnOutward.valid).toBe(false);

    expect(validateRbiPurposeCode('INVALID_99', 'INWARD').valid).toBe(false);
    expect(validateRbiPurposeCode('', 'INWARD').valid).toBe(false);
  });

  it('enforces immutable append-only exception dispositions & reflects False Positives in Gross vs Net math', () => {
    const ds = generateSyntheticDataset(1000);
    const report = runContinuousAudit(ds);
    const pay02 = report.ruleResults.find((r) => r.ruleId === 'PAY-02')!;
    const firstSample = pay02.samples[0];

    let history: DispositionAuditEvent[] = [];

    // 1. Must block missing status or blank rationale
    const missingStatus = appendExceptionDisposition(history, {
      ruleId: 'PAY-02',
      recordId: firstSample.recordId,
      status: '',
      rationale: 'Checked ledger',
      auditorRole: 'IA_LEAD',
      reviewerSignOff: 'VP Audit',
    });
    expect(missingStatus.ok).toBe(false);
    expect(missingStatus.history).toHaveLength(0);

    const blankRationale = appendExceptionDisposition(history, {
      ruleId: 'PAY-02',
      recordId: firstSample.recordId,
      status: 'FALSE_POSITIVE',
      rationale: '   ',
      auditorRole: 'IA_LEAD',
      reviewerSignOff: 'VP Audit',
    });
    expect(blankRationale.ok).toBe(false);
    expect(blankRationale.history).toHaveLength(0);

    // 2. Append CONFIRMED_FINDING, then supersede with FALSE_POSITIVE -> both remain in history
    const step1 = appendExceptionDisposition(history, {
      ruleId: 'PAY-02',
      recordId: firstSample.recordId,
      status: 'CONFIRMED_FINDING',
      rationale: 'Initial break confirmed in settlement queue.',
      auditorRole: 'IA_ANALYST',
      reviewerSignOff: 'IA Manager',
      timestamp: '05 Dec 2026 11:00:00 IST',
    });
    expect(step1.ok).toBe(true);
    history = step1.history;

    const step2 = appendExceptionDisposition(history, {
      ruleId: 'PAY-02',
      recordId: firstSample.recordId,
      status: 'FALSE_POSITIVE',
      rationale: 'AD-I bank settled matching batch next morning T+1.',
      auditorRole: 'IA_LEAD',
      reviewerSignOff: 'VP Audit',
      timestamp: '05 Dec 2026 11:15:00 IST',
    });
    expect(step2.ok).toBe(true);
    history = step2.history;
    expect(history).toHaveLength(2);
    expect(history[1].previousStatus).toBe('CONFIRMED_FINDING');
    expect(history[1].newStatus).toBe('FALSE_POSITIVE');

    // 3. Also test RISK_ACCEPTED on AML-02
    const aml02 = report.ruleResults.find((r) => r.ruleId === 'AML-02')!;
    const step3 = appendExceptionDisposition(history, {
      ruleId: 'AML-02',
      recordId: aml02.samples[0].recordId,
      status: 'RISK_ACCEPTED',
      rationale: 'MLRO approved temporary exception for institutional FX client.',
      auditorRole: 'AUDIT_DIRECTOR',
      reviewerSignOff: 'Audit Chair',
    });
    expect(step3.ok).toBe(true);
    history = step3.history;

    const net = computeNetAuditSummary(report, history);
    expect(net.falsePositiveExceptions).toBe(1);
    expect(net.riskAcceptedExceptions).toBe(1);
    expect(net.netValidatedFindings).toBe(net.grossExceptions - 1);
    expect(net.netDirectExposureInr).toBe(net.grossDirectExposureInr - firstSample.exposureInr);
    expect(net.perRule['PAY-02'].netValidatedCount).toBe(pay02.exceptionCount - 1);
  });

  it('scans 50,000 synthetic transactions accurately in under 1.5 seconds (even in simulation mode)', () => {
    const ds = generateSyntheticDataset(50000);
    const report = runContinuousAudit(ds);

    expect(report.totalTransactionsScanned).toBe(50000);
    expect(report.scanDurationMs).toBeLessThan(1500);
    expect(report.ruleResults.find((r) => r.ruleId === 'PAY-05')?.exceptionCount).toBe(3);

    const sim50k = runContinuousAudit(ds, { ...POLICY_AUDIT_THRESHOLDS, fxSlippageBps: 10 });
    expect(sim50k.isSimulationMode).toBe(true);
    expect(sim50k.scanDurationMs).toBeLessThan(1500);
  });

  it('parses custom CSV, tags UPLOADED_CSV vs BASELINE_FIXTURE, and catches all txn rules', () => {
    const txns = parseTransactionsCsv(SAMPLE_TXN_CSV);
    expect(txns.length).toBe(3);
    const ds = generateSyntheticDataset(1000);
    ds.transactions = txns;
    const report = runContinuousAudit(ds, POLICY_AUDIT_THRESHOLDS, { isCustomCsv: true });

    expect(report.isCustomCsvActive).toBe(true);
    expect(report.ruleResults.find((r) => r.ruleId === 'PAY-03')?.exceptionCount).toBe(1);
    expect(report.ruleResults.find((r) => r.ruleId === 'PAY-02')?.exceptionCount).toBe(1);
    expect(report.ruleResults.find((r) => r.ruleId === 'PAY-04')?.exceptionCount).toBe(1);
    expect(report.ruleResults.find((r) => r.ruleId === 'PAY-04')?.dataSource).toBe('UPLOADED_CSV');
    expect(report.ruleResults.find((r) => r.ruleId === 'PAY-01')?.dataSource).toBe('BASELINE_FIXTURE');
    expect(report.ruleResults.find((r) => r.ruleId === 'ITGC-01')?.dataSource).toBe('BASELINE_FIXTURE');
    expect(report.ruleResults.find((r) => r.ruleId === 'AML-01')?.exceptionCount).toBe(1);
    expect(report.ruleResults.find((r) => r.ruleId === 'AML-02')?.exceptionCount).toBe(1);

    const memo = buildBoardAuditMemoMarkdown(report);
    expect(memo).toContain('AssureFlow — Audit Committee');
    expect(memo).toContain('Direct Financial / Safeguarding Deficit');
    expect(memo).toContain('Gross Regulatory / AML Volume at Breach');
  });

  it('responds live to Threshold Sensitivity Tuning (tightening FX slippage bps raises alert count)', () => {
    const ds = generateSyntheticDataset(1000);
    const defaultReport = runContinuousAudit(ds, POLICY_AUDIT_THRESHOLDS);
    const tightReport = runContinuousAudit(ds, {
      reconToleranceInr: 1,
      fxSlippageBps: 5,
      structuringWindowMins: 15,
      dormantDaysThreshold: 180,
    });
    const defaultFx = defaultReport.ruleResults.find((r) => r.ruleId === 'PAY-06')?.exceptionCount ?? 0;
    const tightFx = tightReport.ruleResults.find((r) => r.ruleId === 'PAY-06')?.exceptionCount ?? 0;
    expect(tightFx).toBeGreaterThan(defaultFx);
  });

  it('serializes synthetic transactions to CSV and round-trips cleanly via parseTransactionsCsv', () => {
    const emptyCsv = serializeTransactionsToCsv([]);
    expect(emptyCsv.split('\n')).toHaveLength(1);

    const ds = generateSyntheticDataset(1000);
    const csv = serializeTransactionsToCsv(ds.transactions);
    const lines = csv.split('\n');
    expect(lines).toHaveLength(1001);

    const reparsed = parseTransactionsCsv(csv);
    expect(reparsed).toHaveLength(1000);
    expect(reparsed[0].txnId).toBe(ds.transactions[0].txnId);
    expect(reparsed[0].ledgerAmountInr).toBe(ds.transactions[0].ledgerAmountInr);
    expect(reparsed[999].txnId).toBe(ds.transactions[999].txnId);
  });

  it('retains >5 evidence samples so listed rows tally 100% and handles BOM/quoted Excel CSVs', () => {
    const ds10k = generateSyntheticDataset(10000);
    const report10k = runContinuousAudit(ds10k);
    const pay04 = report10k.ruleResults.find((r) => r.ruleId === 'PAY-04')!;
    expect(pay04.exceptionCount).toBe(10);
    expect(pay04.samples).toHaveLength(10);
    const sum = pay04.samples.reduce((acc, s) => acc + s.exposureInr, 0);
    expect(sum).toBe(pay04.financialExposureInr);

    const excelBomCsv = [
      '\uFEFFtxnId,senderId,beneficiaryId,sourceCurrency,sourceCountry,ledgerAmountInr,fxEngineAmountInr,partnerBankPayoutInr,appliedFxRate,midMarketFxRate,purposeCode,railType,sanctionsHit,highRiskCorridor,eddApproved,accountDormantDays',
      '"XLS-001","SND-1","BEN-1",USD,US,"1,500,000","1,500,000","1,450,000",84.55,84.50,P0802,PA_CB,false,false,true,12',
    ].join('\n');
    const parsed = parseTransactionsCsv(excelBomCsv);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].txnId).toBe('XLS-001');
    expect(parsed[0].ledgerAmountInr).toBe(1_500_000);
    expect(parsed[0].partnerBankPayoutInr).toBe(1_450_000);
  });
});

describe('Forensic CAATs, Entity-Graph Structuring & Immutable SHA-256 Workpapers', () => {
  it('catches multi-sender Entity-Graph smurfing across shared PAN/Device/IBAN in PAY-05', () => {
    const ds = generateSyntheticDataset(1000);
    const report = runContinuousAudit(ds);

    expect(report.forensics.entityGraphClusters.length).toBeGreaterThanOrEqual(1);
    const ring = report.forensics.entityGraphClusters[0];
    expect(ring.isMultiHopMuleRing).toBe(true);
    expect(ring.senderIds.length).toBe(3);
    expect(ring.cumulativeInr).toBe(2_760_000);
    expect(ring.sharedIdentifiers.some((s) => s.type === 'PAN' || s.type === 'DEVICE')).toBe(true);
    expect(FORENSIC_SQL_CATALOG.BENFORD_FIRST_DIGIT).toContain('LOG10');
  });

  it('proves genuine Benford Law conformity when clean (MAD <= 0.012) vs Nonconforming when structuring/bunching active (MAD > 0.015)', () => {
    const dirty10k = generateSyntheticDataset(10000);
    const dirtyReport = runContinuousAudit(dirty10k);
    expect(dirtyReport.forensics.benford.conformity).toBe('NONCONFORMING');
    expect(dirtyReport.forensics.benford.mad).toBeGreaterThan(0.015);
    expect(dirtyReport.forensics.thresholdBunching.isFlagged).toBe(true);
    expect(dirtyReport.forensics.thresholdBunching.bunchingRatio).toBeGreaterThanOrEqual(2.5);

    const clean10k = generateSyntheticDataset(10000, { 'PAY-05': true, 'AML-02': true });
    const cleanReport = runContinuousAudit(clean10k);
    expect(cleanReport.forensics.benford.mad).toBeLessThanOrEqual(0.012);
    expect(['CLOSE', 'ACCEPTABLE']).toContain(cleanReport.forensics.benford.conformity);
    expect(cleanReport.forensics.thresholdBunching.isFlagged).toBe(false);
  });

  it('detects RSF BEC outliers, FX Modified Z-Scores, ITGC-to-Financial causal incidents & CERT-In 6-hr SLA breach', () => {
    const ds = generateSyntheticDataset(10000);
    const report = runContinuousAudit(ds);

    expect(report.forensics.rsfOutliers.length).toBeGreaterThanOrEqual(2);
    expect(report.forensics.rsfOutliers[0].rsfRatio).toBeGreaterThanOrEqual(5);

    expect(report.forensics.fxModifiedZ.outlierCount).toBeGreaterThanOrEqual(8);
    expect(Math.abs(report.forensics.fxModifiedZ.topOutliers[0].modifiedZScore)).toBeGreaterThan(3.5);

    expect(report.forensics.correlatedIncidents.length).toBe(2);
    expect(
      report.forensics.correlatedIncidents.some(
        (i) => i.itgcRuleId === 'ITGC-01' && i.financialRuleId === 'PAY-06'
      )
    ).toBe(true);
    expect(
      report.forensics.correlatedIncidents.some(
        (i) => i.itgcRuleId === 'ITGC-02' && i.financialRuleId === 'PAY-01'
      )
    ).toBe(true);
    expect(report.forensics.certInClock.breached).toBe(true);
    expect(report.forensics.certInClock.maxOpenHours).toBe(9.5);
  });

  it('seals workpaper manifest with SHA-256 and detects any post-export tampering', () => {
    const ds = generateSyntheticDataset(1000);
    const report = runContinuousAudit(ds);
    const netSummary = computeNetAuditSummary(report, []);
    const manifest = buildImmutableWorkpaperManifest(
      report,
      netSummary,
      [],
      'v2.1-PACB-2026',
      '2026-12-06T00:00:00.000Z'
    );

    expect(manifest.manifestSha256).toHaveLength(64);
    expect(manifest.datasetFingerprintSha256).toHaveLength(64);
    expect(verifyWorkpaperIntegrity(manifest).valid).toBe(true);

    // Tamper with population count -> integrity check MUST fail
    const tampered = { ...manifest, populationCount: 999 };
    expect(verifyWorkpaperIntegrity(tampered).valid).toBe(false);

    const md = renderWorkpaperMarkdown(manifest);
    expect(md).toContain(manifest.manifestSha256);
    expect(md).toContain("Benford's Law First-Digit MAD");
  });
});
