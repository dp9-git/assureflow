import { describe, expect, it } from 'vitest';
import {
  buildBoardAuditMemoMarkdown,
  parseTransactionsCsv,
  runContinuousAudit,
  SAMPLE_TXN_CSV,
  serializeTransactionsToCsv,
} from '../auditRules';
import { PRODUCTION_SQL_CATALOG } from '../sqlCatalog';
import { generateSyntheticDataset } from '../syntheticGenerator';
import { RemediationState, RuleId } from '../types';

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
    expect(report.ruleResults.length).toBe(12);
    expect(report.totalOpenFindings).toBe(12);
    expect(report.controlHealthScore).toBe(0);
    for (const id of ALL_RULES) {
      const r = report.ruleResults.find((x) => x.ruleId === id);
      expect(r?.status).toBe('OPEN');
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
    expect(report.totalExposureInr).toBe(0);
  });

  it('scans 50,000 synthetic transactions accurately in under 1.5 seconds', () => {
    const ds = generateSyntheticDataset(50000);
    const report = runContinuousAudit(ds);

    expect(report.totalTransactionsScanned).toBe(50000);
    expect(report.scanDurationMs).toBeLessThan(1500);
    expect(report.ruleResults.find((r) => r.ruleId === 'PAY-05')?.exceptionCount).toBe(3);
  });

  it('parses custom CSV and catches PA-CB cap, 3-way recon, Purpose Code, AML-01, and AML-02', () => {
    const txns = parseTransactionsCsv(SAMPLE_TXN_CSV);
    expect(txns.length).toBe(3);
    const ds = generateSyntheticDataset(1000);
    ds.transactions = txns;
    const report = runContinuousAudit(ds);

    expect(report.ruleResults.find((r) => r.ruleId === 'PAY-03')?.exceptionCount).toBe(1);
    expect(report.ruleResults.find((r) => r.ruleId === 'PAY-02')?.exceptionCount).toBe(1);
    expect(report.ruleResults.find((r) => r.ruleId === 'PAY-04')?.exceptionCount).toBe(1);
    expect(report.ruleResults.find((r) => r.ruleId === 'AML-01')?.exceptionCount).toBe(1);
    expect(report.ruleResults.find((r) => r.ruleId === 'AML-02')?.exceptionCount).toBe(1);

    const memo = buildBoardAuditMemoMarkdown(report);
    expect(memo).toContain('AssureFlow — Audit Committee');
  });

  it('responds live to Threshold Sensitivity Tuning (tightening FX slippage bps raises alert count)', () => {
    const ds = generateSyntheticDataset(1000);
    const defaultReport = runContinuousAudit(ds, {
      reconToleranceInr: 1,
      fxSlippageBps: 25,
      structuringWindowMins: 15,
      dormantDaysThreshold: 180,
    });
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
