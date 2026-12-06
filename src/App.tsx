import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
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
import { ForensicsWorkpaperView } from './components/ForensicsWorkpaperView';
import { ThresholdTunerBar } from './components/ThresholdTunerBar';
import {
  buildBoardAuditMemoMarkdown,
  runContinuousAudit,
  SAMPLE_TXN_CSV,
  serializeTransactionsToCsv,
} from './engine/auditRules';
import {
  appendExceptionDisposition,
  AppendDispositionDraft,
  computeNetAuditSummary,
} from './engine/dispositions';
import { generateSyntheticDataset } from './engine/syntheticGenerator';
import {
  AuditThresholds,
  ContinuousAuditReport,
  DatasetScale,
  DispositionAuditEvent,
  POLICY_AUDIT_THRESHOLDS,
  RemediationState,
  RuleId,
} from './engine/types';

type NavView = 'ALL' | 'PAYMENTS_AML' | 'ITGC' | 'FORENSICS' | 'ROADMAP';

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
  const [thresholds, setThresholds] = useState<AuditThresholds>(POLICY_AUDIT_THRESHOLDS);
  const [showTuner, setShowTuner] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | 'HIGH' | 'MEDIUM'>('ALL');
  const [selectedRuleId, setSelectedRuleId] = useState<RuleId | null>('PAY-01');
  const [dispositionHistory, setDispositionHistory] = useState<DispositionAuditEvent[]>([]);

  const [customCsvText, setCustomCsvText] = useState<string | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState<boolean>(false);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const reqIdRef = useRef<number>(0);

  const [report, setReport] = useState<ContinuousAuditReport>(() =>
    runContinuousAudit(generateSyntheticDataset(1000), POLICY_AUDIT_THRESHOLDS)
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

  const netSummary = useMemo(
    () => computeNetAuditSummary(report, dispositionHistory),
    [report, dispositionHistory]
  );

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

  // Keyboard ↑ / ↓ triage and Esc to close drawer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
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

  const selectedRuleHistory = useMemo(
    () =>
      selectedRule
        ? dispositionHistory.filter((ev) => ev.ruleId === selectedRule.ruleId)
        : [],
    [dispositionHistory, selectedRule]
  );

  const handleToggleRemediation = (id: RuleId) => {
    setRemediated((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleFixAll = () => {
    const next: RemediationState = {};
    for (const id of ALL_RULE_IDS) next[id] = true;
    setRemediated(next);
  };

  const handleGlobalReset = () => {
    setRemediated({});
    setThresholds(POLICY_AUDIT_THRESHOLDS);
    setDispositionHistory([]);
    setCustomCsvText(null);
    setCsvError(null);
  };

  const handleAppendDisposition = (draft: AppendDispositionDraft) => {
    const res = appendExceptionDisposition(dispositionHistory, draft);
    if (res.ok) {
      setDispositionHistory(res.history);
    }
    return { ok: res.ok, error: res.error };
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
    const md = buildBoardAuditMemoMarkdown(report, netSummary, dispositionHistory);
    triggerFileDownload(md, 'AssureFlow_Audit_Committee_Memo.md', 'text/markdown;charset=utf-8;');
  };

  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCustomCsvText(reader.result);
        setDispositionHistory([]);
      }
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

  // "Amber Goggles" Simulation Mode Visual System
  const isSim = report.isSimulationMode;
  const primaryBg = isSim ? 'bg-[#FFF7EB]' : 'bg-white';
  const secondaryBg = isSim ? 'bg-[#FAECD6]' : 'bg-[#F6F7F5]';
  const borderClr = isSim ? 'border-[#EED3B1]' : 'border-[#E2E5DF]';
  const divideClr = isSim ? 'divide-[#EED3B1]' : 'divide-[#E2E5DF]';

  return (
    <div
      className={`min-h-screen ${secondaryBg} text-[#0E0F0C] flex flex-col lg:flex-row overflow-x-hidden transition-colors duration-300`}
    >
      {/* Persistent Left Navigation Rail (Google M3 + Wise Neptune Forest) */}
      <aside className="w-full lg:w-[216px] shrink-0 bg-[#163300] text-white flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#163300]">
        <div>
          <div className="px-4 py-4 border-b border-white/10">
            <div className="flex items-center gap-2">
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  isSim ? 'bg-[#F59E0B] animate-pulse' : 'bg-[#9FE870]'
                }`}
              />
              <span className="text-lg font-extrabold tracking-tight text-white">AssureFlow</span>
            </div>
            <div className="text-[11px] text-white/65 mt-0.5">
              Continuous Audit Console
            </div>
            {isSim && (
              <div className="mt-2 inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#F59E0B]/20 border border-[#F59E0B]/60 text-[#FCD34D] text-[10px] font-bold tracking-wide uppercase">
                <span className="w-1.5 h-1.5 rounded-full bg-[#FBBF24] animate-pulse" />
                SIMULATION MODE
              </div>
            )}
          </div>

          <nav className="p-2.5 space-y-1">
            {(
              [
                { id: 'ALL', label: 'Control Matrix', icon: Layers, count: 12 },
                { id: 'PAYMENTS_AML', label: 'Payments & AML', icon: Activity, count: 8 },
                { id: 'ITGC', label: 'ITGC & Cyber', icon: Terminal, count: 4 },
                {
                  id: 'FORENSICS',
                  label: 'Forensics & Pack',
                  icon: BarChart3,
                  count: report.forensics.entityGraphClusters.length,
                },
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
                  <span className="inline-flex items-center gap-2">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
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
        <div className="p-3.5 border-t border-white/10 space-y-2.5">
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
              onClick={handleGlobalReset}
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
      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-300 ${
          isSim ? 'ring-2 ring-inset ring-[#F59E0B]/70' : ''
        }`}
      >
        {/* Datadog / Stripe Style Top Hazard Stripe when Simulation Mode is active */}
        {isSim && <div className="h-1.5 w-full sim-hazard-stripe shrink-0" aria-hidden="true" />}

        {/* Slim Console Utility Header */}
        <header
          className={`${primaryBg} border-b ${borderClr} px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 transition-colors duration-300`}
        >
          <div className="flex items-center gap-2.5 flex-1 min-w-[200px]">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-[#6A6C6A] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter controls, RBI citations..."
                className={`w-full pl-8 pr-3 py-1.5 text-xs ${secondaryBg} border ${borderClr} rounded-lg focus:outline-none focus:border-[#163300]`}
              />
            </div>

            <div
              className={`hidden sm:inline-flex rounded-lg ${secondaryBg} p-0.5 border ${borderClr} text-[11px] font-semibold`}
            >
              {(['ALL', 'HIGH', 'MEDIUM'] as const).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setSeverityFilter(sev)}
                  className={`px-2 py-1 rounded-md transition-colors ${
                    severityFilter === sev ? 'bg-[#163300] text-[#9FE870]' : 'text-[#454745]'
                  }`}
                >
                  {sev}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div
              className={`inline-flex rounded-lg ${secondaryBg} p-0.5 border ${borderClr} text-[11px] font-semibold`}
            >
              {([1000, 10000, 50000] as DatasetScale[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setCustomCsvText(null);
                    setScale(s);
                  }}
                  className={`px-2 py-1 rounded-md transition-colors ${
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
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                isSim
                  ? 'bg-[#FFEDD5] text-[#9A3412] border-[#F59E0B]'
                  : showTuner
                    ? 'bg-[#E8F7DC] text-[#163300] border-[#C6E9AB]'
                    : `${primaryBg} text-[#0E0F0C] ${borderClr}`
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> Tuner
            </button>

            <input ref={fileRef} type="file" accept=".csv" onChange={handleCsvFile} className="hidden" />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg ${primaryBg} border ${borderClr} text-xs font-semibold hover:opacity-85`}
            >
              <Upload className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={downloadTemplate}
              aria-label="Download CSV template"
              title="Download 3-row CSV schema template"
              className={`p-1.5 rounded-lg ${primaryBg} border ${borderClr} text-[#454745] hover:opacity-85`}
            >
              <Download className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={downloadActiveDataset}
              title="Download full active synthetic/uploaded dataset (.csv)"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg ${primaryBg} border ${borderClr} text-xs font-semibold text-[#163300] hover:opacity-85`}
            >
              <Download className="w-3.5 h-3.5" /> Export Data
            </button>
          </div>
        </header>

        {/* Live What-If Sensitivity Simulation Bar */}
        {showTuner && nav !== 'ROADMAP' && (
          <ThresholdTunerBar
            thresholds={thresholds}
            isSimulationMode={report.isSimulationMode}
            onChange={setThresholds}
          />
        )}

        {csvError && (
          <div className="px-4 py-2 bg-[#FEE2E2] text-[#991B1B] text-xs font-medium border-b border-[#FECACA]">
            {csvError}
          </div>
        )}

        {customCsvText && !csvError && (
          <div className="px-4 py-2 bg-[#E8F7DC] text-[#163300] text-xs font-semibold border-b border-[#86EFAC] flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Uploaded CSV Active</strong> ({report.totalTransactionsScanned.toLocaleString('en-IN')}{' '}
              rows) — applies to <strong>PAY-02..06 &amp; AML-01..02</strong>; PAY-01 ECA &amp;
              ITGC-01..04 remain on Baseline Fixtures.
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
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 min-w-0">
          {nav === 'FORENSICS' ? (
            <ForensicsWorkpaperView
              report={report}
              netSummary={netSummary}
              dispositionHistory={dispositionHistory}
              onSelectRule={(ruleId) => {
                setSelectedRuleId(ruleId);
                setNav('ALL');
              }}
            />
          ) : nav === 'ROADMAP' ? (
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
                    className={`${primaryBg} border ${borderClr} rounded-xl p-5 space-y-2.5 transition-colors duration-300`}
                  >
                    <span className="inline-block text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#E8F7DC] text-[#163300] border border-[#86EFAC]">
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
              {/* Pane 1: Master Board KPI Strip + Dense M3 Control Data Table */}
              <div className="flex-1 min-w-0 flex flex-col">
                {/* 4 Board KPI Cards */}
                <div
                  className={`grid grid-cols-2 xl:grid-cols-4 border-b ${borderClr} ${primaryBg} divide-y xl:divide-y-0 divide-x ${divideClr} tabular-nums transition-colors duration-300`}
                >
                  <div className="px-4 py-3">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                      Control Health (Policy)
                    </div>
                    <div className="text-lg font-extrabold text-[#163300] mt-0.5">
                      {report.controlHealthScore}%{' '}
                      <span className="text-xs font-medium text-[#6A6C6A]">
                        ({12 - report.totalOpenFindings}/12 clean)
                      </span>
                    </div>
                    <div
                      className={`text-[10px] mt-0.5 ${
                        isSim ? 'text-[#9A3412] font-semibold' : 'text-[#6A6C6A]'
                      }`}
                    >
                      {isSim
                        ? 'Simulation active · Policy locked'
                        : `${report.totalOpenFindings} Open (${report.highRiskOpenCount} High)`}
                    </div>
                  </div>

                  <div className="px-4 py-3">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                      Gross vs Net Validated
                    </div>
                    <div className="text-lg font-extrabold text-[#0E0F0C] mt-0.5">
                      {netSummary.grossExceptions}{' '}
                      <span className="text-xs font-bold text-[#163300]">
                        → {netSummary.netValidatedFindings} net
                      </span>
                    </div>
                    <div className="text-[10px] text-[#6A6C6A] mt-0.5">
                      {netSummary.falsePositiveExceptions} FP · {netSummary.riskAcceptedExceptions} Risk Acc.
                    </div>
                  </div>

                  <div className="px-4 py-3">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                      Direct Financial Deficit
                    </div>
                    <div
                      className={`text-lg font-extrabold mt-0.5 ${
                        netSummary.netDirectExposureInr > 0 ? 'text-[#B91C1C]' : 'text-[#163300]'
                      }`}
                    >
                      {fmtInrShort(netSummary.netDirectExposureInr)}
                    </div>
                    <div className="text-[10px] text-[#6A6C6A] mt-0.5">
                      ECA Shortfall: {ecaDeficit > 0 ? fmtInrShort(ecaDeficit) : '₹0'} (no double-count)
                    </div>
                  </div>

                  <div className="px-4 py-3">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                      Gross Regulatory Vol.
                    </div>
                    <div className="text-lg font-extrabold text-[#0E0F0C] mt-0.5">
                      {fmtInrShort(netSummary.netRegulatoryVolumeInr)}
                    </div>
                    <div className="text-[10px] text-[#6A6C6A] mt-0.5">
                      PA-CB, FETERS &amp; AML · Gross {fmtInrShort(netSummary.grossRegulatoryVolumeInr)}
                    </div>
                  </div>
                </div>

                {/* Dense M3 Data Table (Zero horizontal clipping even with Drawer open) */}
                <div
                  className={`flex-1 overflow-y-auto overflow-x-hidden ${primaryBg} transition-colors duration-300`}
                >
                  <table className="w-full table-fixed text-xs border-collapse">
                    <thead
                      className={`sticky top-0 ${secondaryBg} border-b ${borderClr} text-[#6A6C6A] text-[10px] uppercase tracking-wider transition-colors duration-300`}
                    >
                      <tr>
                        <th className="py-2.5 pl-4 pr-2 text-left font-bold w-[76px]">ID</th>
                        <th className="py-2.5 px-2 text-left font-bold">Control &amp; Source</th>
                        <th className="py-2.5 px-1.5 text-center font-bold w-[68px]">Risk</th>
                        <th className="py-2.5 px-2 text-right font-bold w-[74px]">Hits</th>
                        <th className="py-2.5 px-2 text-right font-bold w-[92px]">Net Exp.</th>
                        <th className="py-2.5 pl-2 pr-4 text-right font-bold w-[112px]">Status</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${divideClr} tabular-nums`}>
                      {filteredRules.map((r) => {
                        const isSelected = r.ruleId === selectedRuleId;
                        const ruleNet = netSummary.perRule[r.ruleId];
                        const latestStatus = ruleNet?.latestStatus ?? 'UNREVIEWED';
                        const netCount = ruleNet?.netValidatedCount ?? r.exceptionCount;
                        const netExp = ruleNet?.netExposureInr ?? r.financialExposureInr;
                        const simHidesOpenPolicy =
                          isSim && r.policyStatus === 'OPEN' && r.exceptionCount === 0;

                        return (
                          <tr
                            key={r.ruleId}
                            onClick={() => setSelectedRuleId(r.ruleId)}
                            className={`cursor-pointer transition-colors ${
                              isSelected
                                ? isSim
                                  ? 'bg-[#FDE6C4]/75 border-l-2 border-l-[#EA580C]'
                                  : 'bg-[#E8F7DC]/55'
                                : isSim
                                  ? 'hover:bg-[#FAECD6]/65'
                                  : 'hover:bg-[#F6F7F5]'
                            }`}
                          >
                            <td className="py-2.5 pl-4 pr-2 font-mono font-bold text-[#0E0F0C] whitespace-nowrap align-top">
                              {r.ruleId}
                            </td>
                            <td className="py-2.5 px-2 min-w-0 align-top">
                              <div className="font-semibold text-[#0E0F0C] truncate" title={r.name}>
                                {r.name}
                              </div>
                              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                <span
                                  className={`text-[9px] font-semibold px-1.5 py-0.2 rounded border ${
                                    r.dataSource === 'UPLOADED_CSV'
                                      ? 'bg-[#E8F7DC] text-[#163300] border-[#86EFAC]'
                                      : r.dataSource === 'BASELINE_FIXTURE'
                                        ? 'bg-[#EEF2F6] text-[#334155] border-[#CBD5E1]'
                                        : isSim
                                          ? 'bg-white/80 text-[#454745] border-[#EED3B1]'
                                          : 'bg-[#F6F7F5] text-[#6A6C6A] border-[#E2E5DF]'
                                  }`}
                                >
                                  {r.dataSource === 'UPLOADED_CSV'
                                    ? 'CSV Upload'
                                    : r.dataSource === 'BASELINE_FIXTURE'
                                      ? 'Fixture'
                                      : 'Synthetic'}
                                </span>
                                <span className="text-[11px] text-[#6A6C6A] truncate">
                                  {r.citation}
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-1.5 text-center align-top">
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                  r.severity === 'HIGH'
                                    ? 'bg-[#FEE2E2] text-[#991B1B] border-[#F87171]/60'
                                    : isSim
                                      ? 'bg-white text-[#9A3412] border-[#D97706]/80'
                                      : 'bg-[#FEF3C7] text-[#92400E] border-[#F59E0B]/40'
                                }`}
                              >
                                {r.severity}
                              </span>
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono align-top">
                              <div className="font-bold text-[#0E0F0C]">
                                {netCount}
                                {netCount !== r.exceptionCount && (
                                  <span className="text-[10px] text-[#6A6C6A] font-normal">
                                    /{r.exceptionCount}
                                  </span>
                                )}
                              </div>
                              {isSim && r.exceptionCount !== r.policyExceptionCount && (
                                <div className="text-[9px] text-[#9A3412] font-semibold">
                                  pol:{r.policyExceptionCount}
                                </div>
                              )}
                            </td>
                            <td
                              className={`py-2.5 px-2 text-right font-mono whitespace-nowrap align-top ${
                                netExp > 0 && r.exposureCategory === 'DIRECT_FINANCIAL'
                                  ? 'text-[#991B1B] font-semibold'
                                  : 'text-[#454745]'
                              }`}
                            >
                              {netExp > 0 ? fmtInrShort(netExp) : '—'}
                            </td>
                            <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap align-top">
                              {r.policyStatus === 'VERIFIED_CLOSED' ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E8F7DC] text-[#163300] border border-[#86EFAC] text-[10px] font-bold">
                                  <CheckCircle2 className="w-3 h-3" /> CLOSED
                                </span>
                              ) : latestStatus === 'FALSE_POSITIVE' ? (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                                    isSim
                                      ? 'bg-white border-[#CBD5E1] text-[#334155]'
                                      : 'bg-[#F6F7F5] border-[#D4D8D0] text-[#454745]'
                                  }`}
                                >
                                  <ShieldCheck className="w-3 h-3" /> FALSE POS
                                </span>
                              ) : latestStatus === 'RISK_ACCEPTED' ? (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                                    isSim
                                      ? 'bg-white text-[#92400E] border-[#D97706]/70'
                                      : 'bg-[#FEF3C7] text-[#92400E] border-[#F59E0B]/40'
                                  }`}
                                >
                                  RISK ACC.
                                </span>
                              ) : simHidesOpenPolicy ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFEDD5] text-[#9A3412] border border-[#EA580C]/75 text-[10px] font-bold">
                                  <ShieldAlert className="w-3 h-3" /> OPEN (Pol)
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEE2E2] text-[#991B1B] border border-[#F87171]/60 text-[10px] font-bold">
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

                <div
                  className={`px-4 py-2 ${secondaryBg} border-t ${borderClr} text-[11px] text-[#6A6C6A] flex justify-between transition-colors duration-300`}
                >
                  <span>Tip: Click any row or press ↑ / ↓ to inspect forensic JSON, SQL &amp; Disposition</span>
                  <span className="font-mono">{filteredRules.length} controls shown</span>
                </div>
              </div>

              {/* Pane 2: Docked Inline Forensic Push Drawer */}
              <ForensicPushDrawer
                key={selectedRule?.ruleId ?? 'none'}
                rule={selectedRule}
                ruleNet={selectedRule ? netSummary.perRule[selectedRule.ruleId] : undefined}
                isSimulationMode={report.isSimulationMode}
                isRemediated={selectedRule ? Boolean(remediated[selectedRule.ruleId]) : false}
                ruleHistory={selectedRuleHistory}
                onClose={() => setSelectedRuleId(null)}
                onToggleRemediation={handleToggleRemediation}
                onAppendDisposition={handleAppendDisposition}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
