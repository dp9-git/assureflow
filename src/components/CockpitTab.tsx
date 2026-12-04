import React, { useRef } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Download,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { SAMPLE_TXN_CSV } from '../engine/auditRules';
import { ContinuousAuditReport, DatasetScale } from '../engine/types';

interface CockpitTabProps {
  report: ContinuousAuditReport;
  scale: DatasetScale;
  isScanning: boolean;
  isCustomCsv: boolean;
  csvError: string | null;
  onChangeScale: (s: DatasetScale) => void;
  onUploadCsv: (text: string) => void;
  onResetSynthetic: () => void;
}

function fmtInrCrOrL(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 10_000_000) return `₹${(abs / 10_000_000).toFixed(2)} Cr`;
  if (abs >= 100_000) return `₹${(abs / 100_000).toFixed(2)} L`;
  return `₹${Math.round(abs).toLocaleString('en-IN')}`;
}

export const CockpitTab: React.FC<CockpitTabProps> = ({
  report,
  scale,
  isScanning,
  isCustomCsv,
  csvError,
  onChangeScale,
  onUploadCsv,
  onResetSynthetic,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') onUploadCsv(reader.result);
    };
    reader.readAsText(f);
    e.target.value = '';
  };

  const downloadTemplate = () => {
    const blob = new Blob([SAMPLE_TXN_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'assureflow_payments_sample.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const ecaCoveragePct =
    report.escrow.unsettledMerchantLiabilityInr > 0
      ? Math.min(
          100,
          (report.escrow.ecaBankBalanceInr / report.escrow.unsettledMerchantLiabilityInr) * 100
        )
      : 100;
  const ecaDeficit = Math.max(
    0,
    report.escrow.unsettledMerchantLiabilityInr - report.escrow.ecaBankBalanceInr
  );

  const pillars = [
    {
      id: 'PAYMENTS_RBI',
      title: 'Pillar 1: Payments, ECA & RBI PA-CB',
      rules: report.ruleResults.filter((r) => r.pillar === 'PAYMENTS_RBI'),
    },
    {
      id: 'AML_PMLA',
      title: 'Pillar 2: AML, Sanctions & FIU-IND',
      rules: report.ruleResults.filter((r) => r.pillar === 'AML_PMLA'),
    },
    {
      id: 'ITGC_CYBER',
      title: 'Pillar 3: ITGC, SoD & RBI Cyber',
      rules: report.ruleResults.filter((r) => r.pillar === 'ITGC_CYBER'),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Dataset Scale & Web Worker Telemetry Bar */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 shadow-[0_1px_2px_rgba(26,26,24,0.03)] flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.08em] uppercase text-[#6D6A61]">
            100%-POPULATION CONTINUOUS AUDIT ENGINE (OFF-THREAD WEB WORKER)
          </div>
          <div className="flex flex-wrap items-center gap-3 mt-1.5">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#EDF6F2] text-[#115E46] border border-[#B2D9C8] tabular-nums">
              <Cpu className="w-3.5 h-3.5" />
              {isScanning
                ? 'Scanning...'
                : `${report.totalTransactionsScanned.toLocaleString('en-IN')} txns scanned in ${report.scanDurationMs} ms`}
            </span>
            <span className="text-xs text-[#6D6A61] font-mono tabular-nums">
              Throughput: {report.rowsPerSecond.toLocaleString('en-IN')} rows/sec
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-[#F6F3EB] p-1 border border-[#E2DAC9]">
            {([1000, 10000, 50000] as DatasetScale[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onChangeScale(s)}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                  !isCustomCsv && scale === s
                    ? 'bg-[#115E46] text-white'
                    : 'text-[#3D3B36] hover:text-[#1A1A18]'
                }`}
              >
                {s === 1000 ? '1K Txns' : s === 10000 ? '10K Txns' : '50K Txns'}
              </button>
            ))}
          </div>

          <input ref={fileRef} type="file" accept=".csv" onChange={handleFile} className="hidden" />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#115E46] text-white text-xs font-medium hover:bg-[#0A3B2B]"
          >
            <Upload className="w-3.5 h-3.5" /> Upload CSV
          </button>
          <button
            type="button"
            onClick={downloadTemplate}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-[#D5CCB8] text-xs font-medium hover:bg-[#F6F3EB]"
          >
            <Download className="w-3.5 h-3.5" /> Template
          </button>
          {isCustomCsv && (
            <button
              type="button"
              onClick={onResetSynthetic}
              className="px-2.5 py-1.5 rounded-lg bg-[#F6F3EB] text-xs font-medium"
            >
              Reset Synthetic
            </button>
          )}
        </div>

        {csvError && (
          <div className="w-full p-2.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
            {csvError}
          </div>
        )}
      </div>

      {/* KPI Cards Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#6D6A61]">
            Control Health Score
          </div>
          <div className="font-serif text-3xl font-semibold mt-1 text-[#115E46]">
            {report.controlHealthScore}%
          </div>
          <div className="text-xs text-[#6D6A61] mt-0.5">
            {12 - report.totalOpenFindings} / 12 controls passing
          </div>
        </div>

        <div className="bg-white border border-[#E5E0D5] rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#6D6A61]">
            Open High-Risk Findings
          </div>
          <div
            className={`font-serif text-3xl font-semibold mt-1 ${
              report.highRiskOpenCount > 0 ? 'text-[#991B1B]' : 'text-[#115E46]'
            }`}
          >
            {report.highRiskOpenCount}
          </div>
          <div className="text-xs text-[#6D6A61] mt-0.5">
            + {report.mediumRiskOpenCount} Medium-risk open
          </div>
        </div>

        <div className="bg-white border border-[#E5E0D5] rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#6D6A61]">
            Financial Exposure at Risk
          </div>
          <div className="font-serif text-3xl font-semibold mt-1 text-[#B45309]">
            {fmtInrCrOrL(report.totalExposureInr)}
          </div>
          <div className="text-xs text-[#6D6A61] mt-0.5">Across flagged payments &amp; ECA</div>
        </div>

        <div className="bg-white border border-[#E5E0D5] rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#6D6A61]">
            ECA Safeguarding Coverage
          </div>
          <div
            className={`font-serif text-3xl font-semibold mt-1 ${
              ecaDeficit > 0 ? 'text-[#991B1B]' : 'text-[#115E46]'
            }`}
          >
            {ecaCoveragePct.toFixed(2)}%
          </div>
          <div className="text-xs text-[#6D6A61] mt-0.5">
            {ecaDeficit > 0 ? `Deficit: ${fmtInrCrOrL(ecaDeficit)}` : '100% Ring-Fenced'}
          </div>
        </div>
      </div>

      {/* 3-Pillar Control Assurance Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {pillars.map((p) => {
          const openCount = p.rules.filter((r) => r.status === 'OPEN').length;
          return (
            <div
              key={p.id}
              className="bg-white border border-[#E5E0D5] rounded-xl p-5 shadow-[0_1px_2px_rgba(26,26,24,0.03)] space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#1A1A18]">{p.title}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                    openCount === 0
                      ? 'bg-[#EDF6F2] text-[#115E46] border-[#B2D9C8]'
                      : 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]'
                  }`}
                >
                  {openCount === 0 ? 'All Clear' : `${openCount} Open`}
                </span>
              </div>

              <div className="divide-y divide-[#F2EDE3]">
                {p.rules.map((r) => (
                  <div key={r.ruleId} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="font-mono text-[10px] font-semibold text-[#6D6A61] mr-1.5">
                        {r.ruleId}
                      </span>
                      <span className="text-[#1A1A18] truncate">{r.name}</span>
                    </div>
                    {r.status === 'VERIFIED_CLOSED' ? (
                      <CheckCircle2 className="w-4 h-4 text-[#115E46] shrink-0" />
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-[#991B1B] shrink-0">
                        <ShieldAlert className="w-3.5 h-3.5" /> {r.exceptionCount}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Safeguarding Explain Bar */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 shadow-[0_1px_2px_rgba(26,26,24,0.03)]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.08em] uppercase text-[#6D6A61]">
            <Activity className="w-3.5 h-3.5 text-[#115E46]" />
            RBI PA-CB EXPORT COLLECTION ACCOUNT (ECA) SAFEGUARDING PROOF
          </span>
          <span className="text-xs font-mono text-[#3D3B36] tabular-nums">
            {report.escrow.adBankName}
          </span>
        </div>
        <div className="w-full h-7 rounded-lg overflow-hidden flex border border-[#E2DAC9] bg-[#FEF2F2]">
          <div
            className="bg-[#115E46] text-white text-xs font-semibold flex items-center justify-center transition-[width] duration-500"
            style={{ width: `${ecaCoveragePct}%` }}
          >
            ECA Cash: {fmtInrCrOrL(report.escrow.ecaBankBalanceInr)} ({ecaCoveragePct.toFixed(1)}%)
          </div>
          {ecaDeficit > 0 && (
            <div
              className="bg-[#B91C1C] text-white text-[11px] font-semibold flex items-center justify-center"
              style={{ width: `${Math.max(2, 100 - ecaCoveragePct)}%` }}
            />
          )}
        </div>
        <div className="flex justify-between text-[11px] text-[#6D6A61] mt-1.5 tabular-nums">
          <span>Unsettled Merchant Liability: {fmtInrCrOrL(report.escrow.unsettledMerchantLiabilityInr)}</span>
          <span>
            Premature Fee Sweep: {fmtInrCrOrL(report.escrow.prematureFeeSweepInr)} · ECA Interest
            Credited: ₹{report.escrow.interestCreditedInr} (RBI Mandate: ₹0)
          </span>
        </div>
      </div>
    </div>
  );
};
