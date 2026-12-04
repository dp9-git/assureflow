import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Download,
  FileDown,
  Layers,
  Map,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Upload,
  Wrench,
} from 'lucide-react';
import { ForensicPushDrawer } from './components/ForensicPushDrawer';
import { ThresholdTunerBar } from './components/ThresholdTunerBar';
import {
  buildBoardAuditMemoMarkdown,
  runContinuousAudit,
  SAMPLE_TXN_CSV,
  serializeTransactionsToCsv,
} from './engine/auditRules';
import { generateSyntheticDataset } from './engine/syntheticGenerator';
import {
  AuditorDispositionEntry,
  AuditThresholds,
  ContinuousAuditReport,
  DatasetScale,
  DEFAULT_AUDIT_THRESHOLDS,
  RemediationState,
  RuleId,
} from './engine/types';

type NavView = 'ALL' | 'PAYMENTS_AML' | 'ITGC' | 'ROADMAP';

const ALL_RULE_IDS: RuleId[] = [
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

function fmtInrShort(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 10_000_000) return `₹${(abs / 10_000_000).toFixed(2)} Cr`;
  if (abs >= 100_000) return `₹${(abs / 100_000).toFixed(2)} L`;
  return `₹${Math.round(abs).toLocaleString('en-IN')}`;
}

export function App() {
  const [nav, setNav] = useState<NavView>('ALL');
  const [scale, setScale] = useState<DatasetScale>(10000);
  const [remediated, setRemediated] = useState<RemediationState>({});
  const [thresholds, setThresholds] = useState<AuditThresholds>(DEFAULT_AUDIT_THRESHOLDS);
  const [showTuner, setShowTuner] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | 'HIGH' | 'MEDIUM'>('ALL');
  const [selectedRuleId, setSelectedRuleId] = useState<RuleId | null>('PAY-01');
  const [dispositions, setDispositions] = useState<Partial<Record<RuleId, AuditorDispositionEntry>>>({});

  const [customCsvText, setCustomCsvText] = useState<string | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState<boolean>(false);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const reqIdRef = useRef<number>(0);

  const [report, setReport] = useState<ContinuousAuditReport>(() =>
    runContinuousAudit(generateSyntheticDataset(1000), DEFAULT_AUDIT_THRESHOLDS)
  );

  useEffect(() => {
    const worker = new Worker(new URL('./engine/auditWorker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event) => {
      const data = event.data;
      if (data.requestId !== reqIdRef.current) return;
      setIsScanning(false);
      if (data.ok) {
        setReport(data.report);
        setCsvError(null);
      } else {
        setCsvError(data.error || 'Audit scan failed');
      }
    };
    workerRef.current = worker;
    return () => worker.terminate();
  }, []);

  useEffect(() => {
    if (!workerRef.current) return;
    reqIdRef.current += 1;
    setIsScanning(true);
    workerRef.current.postMessage({
      requestId: reqIdRef.current,
      scale,
      remediated,
      thresholds,
      customCsvText,
    });
  }, [scale, remediated, thresholds, customCsvText]);

  const filteredRules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return report.ruleResults.filter((r) => {
      if (nav === 'PAYMENTS_AML' && r.pillar === 'ITGC_CYBER') return false;
      if (nav === 'ITGC' && r.pillar !== 'ITGC_CYBER') return false;
      if (severityFilter !== 'ALL' && r.severity !== severityFilter) return false;
      if (q && !`${r.ruleId} ${r.name} ${r.citation} ${r.owner}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [report.ruleResults, nav, severityFilter, searchQuery]);

  // Keyboard ↑ / ↓ triage and Esc to close drawer (Google M3 Enterprise UX)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        setSelectedRuleId(null);
        return;
      }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && filteredRules.length > 0) {
        e.preventDefault();
        const curIdx = filteredRules.findIndex((r) => r.ruleId === selectedRuleId);
        const nextIdx =
          e.key === 'ArrowDown'
            ? (curIdx + 1) % filteredRules.length
            : (curIdx - 1 + filteredRules.length) % filteredRules.length;
        setSelectedRuleId(filteredRules[nextIdx].ruleId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [filteredRules, selectedRuleId]);

  const selectedRule = useMemo(
    () => report.ruleResults.find((r) => r.ruleId === selectedRuleId) ?? null,
    [report.ruleResults, selectedRuleId]
  );

  const handleToggleRemediation = (id: RuleId) => {
    setRemediated((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleFixAll = () => {
    const next: RemediationState = {};
    for (const id of ALL_RULE_IDS) next[id] = true;
    setRemediated(next);
  };

  const triggerFileDownload = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportMemo = () => {
    const md = buildBoardAuditMemoMarkdown(report);
    triggerFileDownload(md, 'AssureFlow_Audit_Committee_Memo.md', 'text/markdown;charset=utf-8;');
  };

  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setCustomCsvText(reader.result);
    };
    reader.readAsText(f);
    e.target.value = '';
  };

  const downloadTemplate = () => {
    triggerFileDownload(SAMPLE_TXN_CSV, 'assureflow_payments_sample.csv', 'text/csv;charset=utf-8;');
  };

  const downloadActiveDataset = () => {
    if (customCsvText) {
      triggerFileDownload(customCsvText, 'assureflow_uploaded_dataset.csv', 'text/csv;charset=utf-8;');
      return;
    }
    const ds = generateSyntheticDataset(scale, remediated);
    const csv = serializeTransactionsToCsv(ds.transactions);
    triggerFileDownload(csv, `assureflow_synthetic_${scale}_rows.csv`, 'text/csv;charset=utf-8;');
  };

  const ecaDeficit = Math.max(
    0,
    report.escrow.unsettledMerchantLiabilityInr - report.escrow.ecaBankBalanceInr
  );

  return (
    <div className="min-h-screen bg-[#F6F7F5] text-[#0E0F0C] flex flex-col lg:flex-row">
      {/* Persistent Left Navigation Rail (Google M3 + Wise Neptune Forest) */}
      <aside className="w-full lg:w-[236px] shrink-0 bg-[#163300] text-white flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#163300]">
        <div>
          <div className="px-5 py-5 border-b border-white/10">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#9FE870]" />
              <span className="text-lg font-extrabold tracking-tight text-white">AssureFlow</span>
            </div>
            <div className="text-[11px] text-white/65 mt-1">
              Continuous Audit Console
            </div>
          </div>

          <nav className="p-3 space-y-1">
            {(
              [
                { id: 'ALL', label: 'Control Matrix', icon: Layers, count: 12 },
                { id: 'PAYMENTS_AML', label: 'Payments & AML', icon: Activity, count: 8 },
                { id: 'ITGC', label: 'ITGC & Cyber', icon: Terminal, count: 4 },
                { id: 'ROADMAP', label: '90-Day Roadmap', icon: Map, count: 3 },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = nav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setNav(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#9FE870] text-[#163300]'
                      : 'text-white/80 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </span>
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                      active ? 'bg-[#163300]/15 text-[#163300]' : 'bg-white/10 text-white/75'
                    }`}
                  >
                    {item.count}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Left Rail Bottom Telemetry & Actions */}
        <div className="p-4 border-t border-white/10 space-y-2.5">
          <div className="p-2.5 rounded-lg bg-white/5 border border-white/10 text-[11px] space-y-1 tabular-nums">
            <div className="flex items-center justify-between text-[#9FE870] font-semibold">
              <span className="inline-flex items-center gap-1">
                <Cpu className="w-3.5 h-3.5" /> Web Worker
              </span>
              <span>{isScanning ? 'Scanning' : `${report.scanDurationMs} ms`}</span>
            </div>
            <div className="text-white/70 font-mono text-[10px]">
              {report.totalTransactionsScanned.toLocaleString('en-IN')} rows ·{' '}
              {report.rowsPerSecond.toLocaleString('en-IN')}/s
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={handleFixAll}
              className="py-1.5 px-2 rounded-lg bg-[#9FE870] text-[#163300] text-[11px] font-bold hover:bg-[#8CE05A] inline-flex items-center justify-center gap-1"
            >
              <Wrench className="w-3 h-3" /> Fix All
            </button>
            <button
              type="button"
              onClick={() => setRemediated({})}
              className="py-1.5 px-2 rounded-lg bg-white/10 text-white text-[11px] font-semibold hover:bg-white/15 inline-flex items-center justify-center gap-1"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportMemo}
            className="w-full py-2 px-3 rounded-lg border border-white/20 text-white text-xs font-semibold hover:bg-white/10 inline-flex items-center justify-center gap-1.5"
          >
            <FileDown className="w-3.5 h-3.5" /> Export Board Memo (.md)
          </button>
        </div>
      </aside>

      {/* Main Content Area + Docked Right Forensic Push Drawer */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Slim Console Utility Header */}
        <header className="bg-white border-b border-[#E2E5DF] px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-[220px]">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#6A6C6A] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter controls, RBI citations, owners..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#F6F7F5] border border-[#E2E5DF] rounded-lg focus:outline-none focus:border-[#163300]"
              />
            </div>

            <div className="hidden sm:inline-flex rounded-lg bg-[#F6F7F5] p-0.5 border border-[#E2E5DF] text-[11px] font-semibold">
              {(['ALL', 'HIGH', 'MEDIUM'] as const).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setSeverityFilter(sev)}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    severityFilter === sev ? 'bg-[#163300] text-[#9FE870]' : 'text-[#454745]'
                  }`}
                >
                  {sev}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-[#F6F7F5] p-0.5 border border-[#E2E5DF] text-[11px] font-semibold">
              {([1000, 10000, 50000] as DatasetScale[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setCustomCsvText(null);
                    setScale(s);
                  }}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    !customCsvText && scale === s ? 'bg-[#163300] text-[#9FE870]' : 'text-[#454745]'
                  }`}
                >
                  {s === 1000 ? '1K' : s === 10000 ? '10K' : '50K'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowTuner((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                showTuner
                  ? 'bg-[#E8F7DC] text-[#163300] border-[#C6E9AB]'
                  : 'bg-white text-[#0E0F0C] border-[#E2E5DF]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> Tuner
            </button>

            <input ref={fileRef} type="file" accept=".csv" onChange={handleCsvFile} className="hidden" />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5DF] text-xs font-semibold hover:bg-[#F6F7F5]"
            >
              <Upload className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={downloadTemplate}
              aria-label="Download CSV template"
              title="Download 3-row CSV schema template"
              className="p-1.5 rounded-lg bg-white border border-[#E2E5DF] text-[#454745] hover:bg-[#F6F7F5]"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={downloadActiveDataset}
              title="Download full active synthetic/uploaded dataset (.csv)"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5DF] text-xs font-semibold text-[#163300] hover:bg-[#F6F7F5]"
            >
              <Download className="w-3.5 h-3.5" /> Export Data
            </button>
          </div>
        </header>

        {/* Live Threshold Tuner Bar */}
        {showTuner && nav !== 'ROADMAP' && (
          <ThresholdTunerBar thresholds={thresholds} onChange={setThresholds} />
        )}

        {csvError && (
          <div className="px-5 py-2 bg-[#FEE2E2] text-[#991B1B] text-xs font-medium border-b border-[#FECACA]">
            {csvError}
          </div>
        )}

        {customCsvText && !csvError && (
          <div className="px-5 py-2 bg-[#E8F7DC] text-[#163300] text-xs font-semibold border-b border-[#C6E9AB] flex items-center justify-between gap-3">
            <span>
              Custom CSV Active · {report.totalTransactionsScanned.toLocaleString('en-IN')} transaction rows scanned
            </span>
            <button
              type="button"
              onClick={() => setCustomCsvText(null)}
              className="px-2 py-0.5 rounded bg-[#163300] text-[#9FE870] text-[11px] font-bold hover:opacity-90"
            >
              Return to Synthetic
            </button>
          </div>
        )}

        {/* 2-Pane Adaptive Body */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0">
          {nav === 'ROADMAP' ? (
            <div className="flex-1 p-6 max-w-5xl space-y-6">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                  PHASE 2 ENTERPRISE VISION — WISE INDIA 30-60-90 DAY IA TECH ROADMAP
                </div>
                <h1 className="text-2xl font-extrabold tracking-tight text-[#0E0F0C] mt-1">
                  From Browser Prototype to 100M-Row Warehouse Continuous Assurance
                </h1>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[
                  {
                    phase: 'Days 1–30 · Foundation',
                    title: 'Warehouse Push-Down & ECA Daily T+0',
                    items: [
                      'Connect AssureFlow SQL catalog to Snowflake/BigQuery read-only IA replica.',
                      'Automate daily AD-I Bank ECA MT940 vs. Global Ledger safeguarding proof.',
                      'Integrate GitHub/GitLab merge APIs + Jira CAB tickets for ITGC-01 & ITGC-02.',
                    ],
                  },
                  {
                    phase: 'Days 31–60 · Intelligence',
                    title: '30-Day Trend Engine & Noise Reduction',
                    items: [
                      'Track historical MTTD / MTTR and false-positive disposition rates per control.',
                      'Add network-graph clustering for multi-hop structuring across linked device/IP IDs.',
                      'Automated Slack/Jira remediation tickets with 14-day SLA escalation.',
                    ],
                  },
                  {
                    phase: 'Days 61–90 · Scale & Board',
                    title: 'LLM Root-Cause Grouping & RBI SAR Pack',
                    items: [
                      'Cluster repetitive exception payloads into plain-English Audit Committee memos.',
                      'Continuous AWS/GCP Config checks for RBI/2017-18/153 Data Localisation.',
                      'One-click evidence export for annual CERT-In System Audit Reports (SAR).',
                    ],
                  },
                ].map((col) => (
                  <div
                    key={col.phase}
                    className="bg-white border border-[#E2E5DF] rounded-xl p-5 space-y-2.5"
                  >
                    <span className="inline-block text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#E8F7DC] text-[#163300]">
                      {col.phase}
                    </span>
                    <h3 className="text-sm font-bold text-[#0E0F0C]">{col.title}</h3>
                    <ul className="space-y-1.5 text-xs text-[#454745] list-disc pl-4 leading-relaxed">
                      {col.items.map((pt) => (
                        <li key={pt}>{pt}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
              {/* Pane 1: Master KPI Strip + Dense M3 Control Data Table */}
              <div className="flex-1 min-w-0 flex flex-col">
                {/* Compact Horizontal KPI Strip */}
                <div className="grid grid-cols-2 md:grid-cols-4 border-b border-[#E2E5DF] bg-white divide-x divide-[#E2E5DF] tabular-nums">
                  <div className="px-5 py-3">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                      Control Health
                    </div>
                    <div className="text-xl font-extrabold text-[#163300] mt-0.5">
                      {report.controlHealthScore}%{' '}
                      <span className="text-xs font-medium text-[#6A6C6A]">
                        ({12 - report.totalOpenFindings}/12)
                      </span>
                    </div>
                  </div>
                  <div className="px-5 py-3">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                      Open Findings
                    </div>
                    <div
                      className={`text-xl font-extrabold mt-0.5 ${
                        report.highRiskOpenCount > 0 ? 'text-[#B91C1C]' : 'text-[#163300]'
                      }`}
                    >
                      {report.totalOpenFindings}{' '}
                      <span className="text-xs font-medium text-[#6A6C6A]">
                        ({report.highRiskOpenCount} High)
                      </span>
                    </div>
                  </div>
                  <div className="px-5 py-3">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                      Exposure at Risk
                    </div>
                    <div className="text-xl font-extrabold text-[#0E0F0C] mt-0.5">
                      {fmtInrShort(report.totalExposureInr)}
                    </div>
                  </div>
                  <div className="px-5 py-3">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                      ECA Safeguarding
                    </div>
                    <div
                      className={`text-xl font-extrabold mt-0.5 ${
                        ecaDeficit > 0 ? 'text-[#B91C1C]' : 'text-[#163300]'
                      }`}
                    >
                      {ecaDeficit > 0 ? `-${fmtInrShort(ecaDeficit)}` : '100% Covered'}
                    </div>
                  </div>
                </div>

                {/* Dense M3 Data Table (44px rows, click or ↑/↓ to inspect in right drawer) */}
                <div className="flex-1 overflow-auto bg-white">
                  <table className="w-full text-xs border-collapse">
                    <thead className="sticky top-0 bg-[#F6F7F5] border-b border-[#E2E5DF] text-[#6A6C6A] text-[10px] uppercase tracking-wider">
                      <tr>
                        <th className="py-2.5 pl-5 pr-3 text-left font-bold">Control ID</th>
                        <th className="py-2.5 px-3 text-left font-bold">Control &amp; Citation</th>
                        <th className="py-2.5 px-3 text-center font-bold">Risk</th>
                        <th className="py-2.5 px-3 text-right font-bold">Exceptions</th>
                        <th className="py-2.5 px-3 text-right font-bold">Exposure</th>
                        <th className="py-2.5 pl-3 pr-5 text-right font-bold">Status / Disposition</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E5DF] tabular-nums">
                      {filteredRules.map((r) => {
                        const isSelected = r.ruleId === selectedRuleId;
                        const disp = dispositions[r.ruleId];
                        return (
                          <tr
                            key={r.ruleId}
                            onClick={() => setSelectedRuleId(r.ruleId)}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? 'bg-[#E8F7DC]/55' : 'hover:bg-[#F6F7F5]'
                            }`}
                          >
                            <td className="py-2.5 pl-5 pr-3 font-mono font-bold text-[#0E0F0C] whitespace-nowrap">
                              {r.ruleId}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-semibold text-[#0E0F0C]">{r.name}</div>
                              <div className="text-[11px] text-[#6A6C6A]">{r.citation}</div>
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <span
                                className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                                  r.severity === 'HIGH'
                                    ? 'bg-[#FEE2E2] text-[#991B1B]'
                                    : 'bg-[#FEF3C7] text-[#92400E]'
                                }`}
                              >
                                {r.severity}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold">
                              {r.exceptionCount}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-[#454745]">
                              {r.financialExposureInr > 0 ? fmtInrShort(r.financialExposureInr) : '—'}
                            </td>
                            <td className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">
                              {r.status === 'VERIFIED_CLOSED' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E8F7DC] text-[#163300] text-[10px] font-bold">
                                  <CheckCircle2 className="w-3 h-3" /> CLOSED
                                </span>
                              ) : disp?.status === 'FALSE_POSITIVE' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F6F7F5] border border-[#D4D8D0] text-[#454745] text-[10px] font-bold">
                                  <ShieldCheck className="w-3 h-3" /> FALSE POS
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEE2E2] text-[#991B1B] text-[10px] font-bold">
                                  <ShieldAlert className="w-3 h-3" /> OPEN
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="px-5 py-2 bg-[#F6F7F5] border-t border-[#E2E5DF] text-[11px] text-[#6A6C6A] flex justify-between">
                  <span>Tip: Click any row or press ↑ / ↓ to inspect forensic JSON, SQL &amp; Disposition</span>
                  <span className="font-mono">{filteredRules.length} controls shown</span>
                </div>
              </div>

              {/* Pane 2: Docked Inline Forensic Push Drawer */}
              <ForensicPushDrawer
                key={selectedRule?.ruleId ?? 'none'}
                rule={selectedRule}
                isRemediated={selectedRule ? Boolean(remediated[selectedRule.ruleId]) : false}
                disposition={selectedRule ? dispositions[selectedRule.ruleId] : undefined}
                onClose={() => setSelectedRuleId(null)}
                onToggleRemediation={handleToggleRemediation}
                onSaveDisposition={(id, entry) =>
                  setDispositions((prev) => ({ ...prev, [id]: entry }))
                }
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
