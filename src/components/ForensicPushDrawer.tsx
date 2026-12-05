import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  FileJson,
  History,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import {
  ALL_RULE_EXCEPTIONS_KEY,
  AppendDispositionDraft,
} from '../engine/dispositions';
import { PRODUCTION_SQL_CATALOG } from '../engine/sqlCatalog';
import {
  AuditRuleResult,
  AuditorRole,
  DispositionAuditEvent,
  DispositionStatus,
  RuleId,
  RuleNetSummary,
} from '../engine/types';

interface ForensicPushDrawerProps {
  rule: AuditRuleResult | null;
  ruleNet?: RuleNetSummary;
  isSimulationMode: boolean;
  isRemediated: boolean;
  ruleHistory: DispositionAuditEvent[];
  onClose: () => void;
  onToggleRemediation: (id: RuleId) => void;
  onAppendDisposition: (
    draft: AppendDispositionDraft
  ) => { ok: boolean; error?: string };
}

type DrawerTab = 'OVERVIEW' | 'EVIDENCE_JSON' | 'SQL' | 'DISPOSITION';

export const ForensicPushDrawer: React.FC<ForensicPushDrawerProps> = ({
  rule,
  ruleNet,
  isSimulationMode,
  isRemediated,
  ruleHistory,
  onClose,
  onToggleRemediation,
  onAppendDisposition,
}) => {
  const [tab, setTab] = useState<DrawerTab>('OVERVIEW');
  const [copied, setCopied] = useState(false);
  const [showAllEvidence, setShowAllEvidence] = useState(false);

  const [targetRecordId, setTargetRecordId] = useState<string>(ALL_RULE_EXCEPTIONS_KEY);
  const [draftStatus, setDraftStatus] = useState<DispositionStatus | ''>('');
  const [draftRole, setDraftRole] = useState<AuditorRole>('IA_LEAD');
  const [draftReviewer, setDraftReviewer] = useState<string>('VP Internal Audit');
  const [draftRationale, setDraftRationale] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setShowAllEvidence(false);
    setTargetRecordId(rule?.samples[0]?.recordId ?? ALL_RULE_EXCEPTIONS_KEY);
    setDraftStatus('');
    setDraftRationale('');
    setFormError(null);
  }, [rule?.ruleId]);

  if (!rule) return null;

  const visibleSamples = showAllEvidence ? rule.samples : rule.samples.slice(0, 5);
  const listedExposureSum = visibleSamples.reduce((acc, s) => acc + s.exposureInr, 0);
  const isFullTally =
    visibleSamples.length === rule.exceptionCount &&
    listedExposureSum === rule.financialExposureInr;

  const sql = PRODUCTION_SQL_CATALOG[rule.ruleId];

  const handleCopySql = () => {
    navigator.clipboard?.writeText(sql);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleSave = () => {
    const res = onAppendDisposition({
      ruleId: rule.ruleId,
      recordId: targetRecordId,
      status: draftStatus,
      rationale: draftRationale,
      auditorRole: draftRole,
      reviewerSignOff: draftReviewer,
    });
    if (!res.ok) {
      setFormError(res.error ?? 'Unable to save disposition.');
      return;
    }
    setFormError(null);
    setDraftStatus('');
    setDraftRationale('');
  };

  const latestDisp = ruleNet?.latestStatus ?? 'UNREVIEWED';
  const netExposure = ruleNet ? ruleNet.netExposureInr : rule.financialExposureInr;

  const primaryBg = isSimulationMode ? 'bg-[#FFF7EB]' : 'bg-white';
  const secondaryBg = isSimulationMode ? 'bg-[#FAECD6]' : 'bg-[#F6F7F5]';
  const borderClr = isSimulationMode ? 'border-[#EED3B1]' : 'border-[#E2E5DF]';
  const divideClr = isSimulationMode ? 'divide-[#EED3B1]' : 'divide-[#E2E5DF]';

  const dataSourceBadge =
    rule.dataSource === 'UPLOADED_CSV'
      ? { label: 'Uploaded CSV', cls: 'bg-[#E8F7DC] text-[#163300] border border-[#86EFAC]' }
      : rule.dataSource === 'BASELINE_FIXTURE'
        ? {
            label: 'Baseline Fixture',
            cls: 'bg-[#EEF2F6] text-[#334155] border border-[#CBD5E1]',
          }
        : {
            label: 'Synthetic Txns',
            cls: isSimulationMode
              ? 'bg-white/85 text-[#454745] border border-[#EED3B1]'
              : 'bg-[#F6F7F5] text-[#454745] border border-[#E2E5DF]',
          };

  const exposureLabel =
    rule.exposureCategory === 'DIRECT_FINANCIAL'
      ? 'Direct Financial Deficit'
      : rule.exposureCategory === 'REGULATORY_VOLUME'
        ? 'Regulatory Breach Vol.'
        : 'ITGC / Non-Financial';

  return (
    <aside
      aria-label="Forensic Evidence Drawer"
      className={`w-full lg:w-[390px] xl:w-[410px] shrink-0 ${primaryBg} border-l ${borderClr} flex flex-col h-full transition-colors duration-300`}
    >
      {/* Drawer Header */}
      <div className={`px-4 py-3.5 border-b ${borderClr} flex items-start justify-between gap-2.5`}>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-[#163300] text-[#9FE870]">
              {rule.ruleId}
            </span>

            {rule.policyStatus === 'VERIFIED_CLOSED' ? (
              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#E8F7DC] text-[#163300] border border-[#86EFAC]">
                Verified Closed
              </span>
            ) : (
              <span
                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${
                  rule.severity === 'HIGH'
                    ? 'bg-[#FEE2E2] text-[#991B1B] border-[#F87171]/60'
                    : isSimulationMode
                      ? 'bg-white text-[#9A3412] border-[#D97706]/80'
                      : 'bg-[#FEF3C7] text-[#92400E] border-[#F59E0B]/40'
                }`}
              >
                {rule.severity} · {isSimulationMode ? 'OPEN (Policy)' : 'Open'}
              </span>
            )}

            {latestDisp !== 'UNREVIEWED' && rule.policyStatus === 'OPEN' && (
              <span
                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${
                  isSimulationMode
                    ? 'bg-white text-[#0E0F0C] border-[#D97706]/60'
                    : 'bg-[#F6F7F5] border-[#D4D8D0] text-[#0E0F0C]'
                }`}
              >
                {latestDisp.replace('_', ' ')}
              </span>
            )}
          </div>

          <h2 className="text-sm font-bold text-[#0E0F0C] mt-1.5 leading-snug">{rule.name}</h2>
          <div className="flex flex-wrap items-center gap-1.5 mt-1">
            <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${dataSourceBadge.cls}`}>
              {dataSourceBadge.label}
            </span>
            <span
              className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${
                isSimulationMode
                  ? 'bg-white/85 border-[#EED3B1] text-[#454745]'
                  : 'bg-[#F6F7F5] border-[#E2E5DF] text-[#454745]'
              }`}
            >
              {exposureLabel}
            </span>
          </div>
          <div className="text-[11px] text-[#6A6C6A] mt-1">{rule.citation}</div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close forensic drawer"
          className={`p-1.5 rounded-lg text-[#454745] ${
            isSimulationMode ? 'hover:bg-[#FAECD6]' : 'hover:bg-[#F6F7F5]'
          } shrink-0`}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* M3 Secondary Internal Tabs */}
      <div className={`px-4 border-b ${borderClr} flex gap-3.5 text-xs font-semibold overflow-x-auto`}>
        {(
          [
            { id: 'OVERVIEW', label: 'Overview' },
            { id: 'EVIDENCE_JSON', label: `Evidence (${rule.samples.length})` },
            { id: 'SQL', label: 'Warehouse SQL' },
            {
              id: 'DISPOSITION',
              label: ruleHistory.length > 0 ? `Disposition (${ruleHistory.length})` : 'Disposition',
            },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`py-2.5 border-b-2 transition-colors whitespace-nowrap ${
              tab === t.id
                ? isSimulationMode
                  ? 'border-[#9A3412] text-[#0E0F0C]'
                  : 'border-[#163300] text-[#0E0F0C]'
                : 'border-transparent text-[#6A6C6A] hover:text-[#0E0F0C]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Drawer Scroll Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
        {tab === 'OVERVIEW' && (
          <>
            <div className="grid grid-cols-2 gap-2.5 tabular-nums">
              <div className={`p-3 rounded-lg ${secondaryBg} border ${borderClr}`}>
                <div className="text-[10px] font-semibold uppercase text-[#6A6C6A]">
                  Gross / Net Findings
                </div>
                <div className="text-lg font-extrabold text-[#0E0F0C] mt-0.5">
                  {rule.exceptionCount}{' '}
                  <span className="text-xs font-semibold text-[#163300]">
                    → {ruleNet?.netValidatedCount ?? rule.exceptionCount} net
                  </span>
                </div>
                {isSimulationMode && (
                  <div className="text-[10px] text-[#9A3412] mt-0.5 font-semibold">
                    Locked Policy: {rule.policyExceptionCount} hits
                  </div>
                )}
              </div>
              <div className={`p-3 rounded-lg ${secondaryBg} border ${borderClr}`}>
                <div className="text-[10px] font-semibold uppercase text-[#6A6C6A]">
                  Net Exposure
                </div>
                <div className="text-lg font-extrabold text-[#0E0F0C] mt-0.5">
                  ₹{netExposure.toLocaleString('en-IN')}
                </div>
                {netExposure !== rule.financialExposureInr && (
                  <div className="text-[10px] text-[#6A6C6A] mt-0.5">
                    Gross: ₹{rule.financialExposureInr.toLocaleString('en-IN')}
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2.5">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                  Control Owner
                </div>
                <div className="text-xs font-semibold text-[#0E0F0C] mt-0.5">{rule.owner}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                  Root Cause Analysis
                </div>
                <p className="text-xs text-[#454745] mt-0.5 leading-relaxed">
                  {rule.policyStatus === 'VERIFIED_CLOSED'
                    ? 'Control verified clean across 100% of scanned population (0 policy exceptions).'
                    : rule.rootCauseSummary}
                </p>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                  Recommended Engineering / Ops Fix
                </div>
                <p className="text-xs text-[#163300] bg-[#E8F7DC]/80 border border-[#86EFAC] rounded-lg p-2.5 mt-1 leading-relaxed">
                  {rule.remediationAction}
                </p>
              </div>
            </div>

            {rule.samples.length > 0 && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                    {showAllEvidence
                      ? `All Flagged Rows (${visibleSamples.length})`
                      : `Top Flagged Rows (${visibleSamples.length} of ${rule.exceptionCount})`}
                  </div>
                  {rule.samples.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setShowAllEvidence((v) => !v)}
                      className="text-[11px] font-semibold text-[#163300] hover:underline"
                    >
                      {showAllEvidence ? 'Show top 5' : `Show all ${rule.samples.length}`}
                    </button>
                  )}
                </div>
                <div
                  className={`${divideClr} divide-y border ${borderClr} rounded-lg max-h-64 overflow-y-auto`}
                >
                  {visibleSamples.map((s) => (
                    <div key={s.recordId} className="p-2.5 flex justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-[#0E0F0C]">{s.recordId}</div>
                        <div className="text-[11px] text-[#454745] mt-0.5">{s.summary}</div>
                      </div>
                      {s.exposureInr > 0 ? (
                        <span className="font-mono font-semibold text-[#991B1B] shrink-0">
                          ₹{s.exposureInr.toLocaleString('en-IN')}
                        </span>
                      ) : (
                        rule.ruleId === 'PAY-01' && (
                          <span className="text-[10px] font-semibold text-[#475569] shrink-0">
                            Root Cause
                          </span>
                        )
                      )}
                    </div>
                  ))}
                </div>
                <div
                  className={`mt-1.5 px-2.5 py-1.5 rounded-lg ${secondaryBg} border ${borderClr} flex items-center justify-between text-[11px] tabular-nums`}
                >
                  <span className="text-[#454745]">
                    Listed: <strong>{visibleSamples.length}</strong> / {rule.exceptionCount} · Sum:{' '}
                    <strong className="font-mono">₹{listedExposureSum.toLocaleString('en-IN')}</strong>
                  </span>
                  {isFullTally && (
                    <span className="font-semibold text-[#163300]">✓ Tallies 100%</span>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'EVIDENCE_JSON' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 text-[11px] text-[#454745]">
              <span className="inline-flex items-center gap-1.5">
                <FileJson className="w-3.5 h-3.5 text-[#163300]" />
                <span>
                  Showing {visibleSamples.length} of {rule.exceptionCount} payloads:
                </span>
              </span>
              {rule.samples.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllEvidence((v) => !v)}
                  className="font-semibold text-[#163300] hover:underline shrink-0"
                >
                  {showAllEvidence ? 'Show top 5' : `Show all ${rule.samples.length}`}
                </button>
              )}
            </div>
            {rule.samples.length === 0 ? (
              <div className="p-4 rounded-lg bg-[#E8F7DC]/75 text-[#163300] font-medium border border-[#86EFAC]">
                0 exceptions under active threshold.
              </div>
            ) : (
              visibleSamples.map((s) => (
                <div key={s.recordId} className={`border ${borderClr} rounded-lg overflow-hidden`}>
                  <div
                    className={`px-3 py-1.5 ${secondaryBg} border-b ${borderClr} font-mono text-[11px] font-bold flex justify-between`}
                  >
                    <span>{s.recordId}</span>
                    {s.exposureInr > 0 && (
                      <span className="text-[#991B1B]">₹{s.exposureInr.toLocaleString('en-IN')}</span>
                    )}
                  </div>
                  <pre className="p-3 bg-[#0E0F0C] text-[#9FE870] font-mono text-[11px] overflow-x-auto leading-relaxed">
                    {JSON.stringify(
                      s.rawPayload ?? {
                        recordId: s.recordId,
                        summary: s.summary,
                        exposureInr: s.exposureInr,
                      },
                      null,
                      2
                    )}
                  </pre>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'SQL' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#454745]">
                <Code2 className="w-3.5 h-3.5 text-[#163300]" /> Snowflake / BigQuery / DuckDB
              </span>
              <button
                type="button"
                onClick={handleCopySql}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#163300] text-[#9FE870] text-[11px] font-semibold"
              >
                {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {copied ? 'Copied' : 'Copy SQL'}
              </button>
            </div>
            <pre className="p-3.5 rounded-xl bg-[#0E0F0C] text-[#E8F7DC] font-mono text-[11px] overflow-x-auto leading-relaxed">
              {sql}
            </pre>
          </div>
        )}

        {tab === 'DISPOSITION' && (
          <div className="space-y-3">
            <p className="text-[11px] text-[#454745] leading-relaxed">
              Log an immutable, exception-level 3rd-Line disposition. Validated{' '}
              <strong>False Positives</strong> deduct from Net Validated Findings and Net Exposure;
              all prior events remain in the append-only audit trail.
            </p>

            {/* Target Exception Record */}
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                Target Exception Record
              </span>
              <select
                aria-label="Target Exception Record"
                value={targetRecordId}
                onChange={(e) => setTargetRecordId(e.target.value)}
                className={`mt-1 w-full px-2.5 py-1.5 rounded-lg border ${borderClr} ${secondaryBg} text-xs font-mono focus:outline-none focus:border-[#163300]`}
              >
                {rule.samples.map((s) => (
                  <option key={s.recordId} value={s.recordId}>
                    {s.recordId}
                    {s.exposureInr > 0 ? ` (₹${s.exposureInr.toLocaleString('en-IN')})` : ''}
                  </option>
                ))}
                <option value={ALL_RULE_EXCEPTIONS_KEY}>
                  ALL_RULE_EXCEPTIONS ({rule.exceptionCount} total)
                </option>
              </select>
            </label>

            {/* Required Status Selection (no pre-selection) */}
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                Disposition Status *
              </span>
              <div className="grid grid-cols-3 gap-1.5 mt-1">
                {(
                  [
                    { id: 'CONFIRMED_FINDING', label: 'Confirmed' },
                    { id: 'FALSE_POSITIVE', label: 'False Positive' },
                    { id: 'RISK_ACCEPTED', label: 'Risk Accepted' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setDraftStatus(opt.id);
                      setFormError(null);
                    }}
                    className={`py-2 px-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                      draftStatus === opt.id
                        ? 'bg-[#163300] text-[#9FE870] border-[#163300]'
                        : `${secondaryBg} text-[#0E0F0C] ${borderClr} hover:opacity-85`
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                  Auditor Role
                </span>
                <select
                  aria-label="Auditor Role"
                  value={draftRole}
                  onChange={(e) => setDraftRole(e.target.value as AuditorRole)}
                  className={`mt-1 w-full px-2 py-1.5 rounded-lg border ${borderClr} ${secondaryBg} text-xs`}
                >
                  <option value="IA_LEAD">IA_LEAD</option>
                  <option value="IA_ANALYST">IA_ANALYST</option>
                  <option value="AUDIT_DIRECTOR">AUDIT_DIRECTOR</option>
                </select>
              </label>
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                  Reviewer Sign-Off *
                </span>
                <input
                  type="text"
                  aria-label="Reviewer Sign-Off"
                  value={draftReviewer}
                  onChange={(e) => setDraftReviewer(e.target.value)}
                  className={`mt-1 w-full px-2.5 py-1.5 rounded-lg border ${borderClr} ${secondaryBg} text-xs focus:outline-none focus:border-[#163300]`}
                />
              </label>
            </div>

            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                Auditor Rationale * (Required)
              </span>
              <textarea
                rows={3}
                aria-label="Auditor Rationale"
                value={draftRationale}
                onChange={(e) => {
                  setDraftRationale(e.target.value);
                  setFormError(null);
                }}
                placeholder="Required: cite bank statement UTR, Jira ticket, or MLRO approval."
                className={`mt-1 w-full p-2.5 rounded-lg border ${borderClr} ${secondaryBg} text-xs focus:outline-none focus:border-[#163300]`}
              />
            </label>

            {formError && (
              <div
                role="alert"
                className="p-2.5 rounded-lg bg-[#FEE2E2] border border-[#F87171]/70 text-[#991B1B] text-[11px] font-medium flex items-start gap-1.5"
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleSave}
              className="w-full py-2 rounded-lg bg-[#9FE870] text-[#163300] font-bold text-xs hover:bg-[#8CE05A]"
            >
              Append Disposition to Audit Trail
            </button>

            {/* Immutable Append-Only Log */}
            <div className={`pt-2 border-t ${borderClr} space-y-2`}>
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                <History className="w-3 h-3" /> Append-Only Disposition Trail ({ruleHistory.length})
              </div>
              {ruleHistory.length === 0 ? (
                <div className="text-[11px] text-[#6A6C6A]">No dispositions logged yet for {rule.ruleId}.</div>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {[...ruleHistory].reverse().map((ev) => (
                    <div
                      key={ev.eventId}
                      className={`p-2.5 rounded-lg ${secondaryBg} border ${borderClr} text-[11px] space-y-0.5`}
                    >
                      <div className="flex items-center justify-between gap-2 font-mono font-bold text-[#0E0F0C]">
                        <span>
                          {ev.recordId}: {ev.previousStatus} → {ev.newStatus}
                        </span>
                      </div>
                      <div className="text-[10px] text-[#6A6C6A]">
                        {ev.timestamp} · {ev.auditorRole} · Sign-off: {ev.reviewerSignOff}
                      </div>
                      <div className="text-[#454745] pt-0.5">{ev.rationale}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Sticky Drawer Footer Action Bar */}
      <div
        className={`px-4 py-3 border-t ${borderClr} ${secondaryBg} flex items-center justify-between gap-3`}
      >
        <span className="text-[11px] text-[#6A6C6A]">
          {rule.policyStatus === 'VERIFIED_CLOSED' ? (
            <span className="inline-flex items-center gap-1 text-[#163300] font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" /> Policy Verified Closed
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[#991B1B] font-semibold">
              <ShieldAlert className="w-3.5 h-3.5" /> {rule.policyExceptionCount} Policy Exceptions
            </span>
          )}
        </span>

        <button
          type="button"
          onClick={() => onToggleRemediation(rule.ruleId)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
            isRemediated
              ? isSimulationMode
                ? 'bg-[#FFF7EB] border border-[#EED3B1] text-[#0E0F0C] hover:bg-[#FAECD6]'
                : 'bg-white border border-[#E2E5DF] text-[#0E0F0C] hover:bg-[#EDEFE9]'
              : 'bg-[#9FE870] text-[#163300] hover:bg-[#8CE05A]'
          }`}
        >
          <Wrench className="w-3.5 h-3.5" />
          {isRemediated ? 'Re-Open Finding' : 'Simulate Fix & Re-Test'}
        </button>
      </div>
    </aside>
  );
};
