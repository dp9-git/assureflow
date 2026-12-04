import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  FileJson,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import { PRODUCTION_SQL_CATALOG } from '../engine/sqlCatalog';
import {
  AuditorDispositionEntry,
  AuditRuleResult,
  RuleId,
} from '../engine/types';

interface ForensicPushDrawerProps {
  rule: AuditRuleResult | null;
  isRemediated: boolean;
  disposition?: AuditorDispositionEntry;
  onClose: () => void;
  onToggleRemediation: (id: RuleId) => void;
  onSaveDisposition: (id: RuleId, entry: AuditorDispositionEntry) => void;
}

type DrawerTab = 'OVERVIEW' | 'EVIDENCE_JSON' | 'SQL' | 'DISPOSITION';

export const ForensicPushDrawer: React.FC<ForensicPushDrawerProps> = ({
  rule,
  isRemediated,
  disposition,
  onClose,
  onToggleRemediation,
  onSaveDisposition,
}) => {
  const [tab, setTab] = useState<DrawerTab>('OVERVIEW');
  const [copied, setCopied] = useState(false);
  const [showAllEvidence, setShowAllEvidence] = useState(false);
  const [draftStatus, setDraftStatus] = useState<AuditorDispositionEntry['status']>(
    disposition?.status ?? 'CONFIRMED_FINDING'
  );
  const [draftRationale, setDraftRationale] = useState<string>(disposition?.rationale ?? '');

  useEffect(() => {
    setShowAllEvidence(false);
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
    onSaveDisposition(rule.ruleId, {
      status: draftStatus,
      rationale:
        draftRationale.trim() ||
        (draftStatus === 'FALSE_POSITIVE'
          ? 'Reviewed exception evidence; benign operational variance.'
          : 'Confirmed control gap; assigned to owner for remediation.'),
      updatedAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
    });
  };

  return (
    <aside
      aria-label="Forensic Evidence Drawer"
      className="w-full lg:w-[430px] xl:w-[460px] shrink-0 bg-white border-l border-[#E2E5DF] flex flex-col h-full"
    >
      {/* Drawer Header */}
      <div className="px-5 py-4 border-b border-[#E2E5DF] flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#163300] text-[#9FE870]">
              {rule.ruleId}
            </span>
            <span
              className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                rule.status === 'VERIFIED_CLOSED'
                  ? 'bg-[#E8F7DC] text-[#163300]'
                  : rule.severity === 'HIGH'
                    ? 'bg-[#FEE2E2] text-[#991B1B]'
                    : 'bg-[#FEF3C7] text-[#92400E]'
              }`}
            >
              {rule.status === 'VERIFIED_CLOSED' ? 'Verified Closed' : `${rule.severity} · Open`}
            </span>
          </div>
          <h2 className="text-sm font-bold text-[#0E0F0C] mt-1.5 leading-snug">{rule.name}</h2>
          <div className="text-[11px] text-[#6A6C6A] mt-0.5">{rule.citation}</div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close forensic drawer"
          className="p-1.5 rounded-lg text-[#454745] hover:bg-[#F6F7F5]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* M3 Secondary Internal Tabs */}
      <div className="px-5 border-b border-[#E2E5DF] flex gap-4 text-xs font-semibold">
        {(
          [
            { id: 'OVERVIEW', label: 'Overview' },
            { id: 'EVIDENCE_JSON', label: `Evidence (${rule.samples.length})` },
            { id: 'SQL', label: 'Warehouse SQL' },
            { id: 'DISPOSITION', label: 'Disposition' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`py-2.5 border-b-2 transition-colors ${
              tab === t.id
                ? 'border-[#163300] text-[#0E0F0C]'
                : 'border-transparent text-[#6A6C6A] hover:text-[#0E0F0C]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Drawer Scroll Body */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
        {tab === 'OVERVIEW' && (
          <>
            <div className="grid grid-cols-2 gap-3 tabular-nums">
              <div className="p-3 rounded-lg bg-[#F6F7F5] border border-[#E2E5DF]">
                <div className="text-[10px] font-semibold uppercase text-[#6A6C6A]">Exceptions</div>
                <div className="text-xl font-extrabold text-[#0E0F0C] mt-0.5">
                  {rule.exceptionCount}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#F6F7F5] border border-[#E2E5DF]">
                <div className="text-[10px] font-semibold uppercase text-[#6A6C6A]">Exposure</div>
                <div className="text-xl font-extrabold text-[#0E0F0C] mt-0.5">
                  ₹{rule.financialExposureInr.toLocaleString('en-IN')}
                </div>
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
                  {rule.status === 'VERIFIED_CLOSED'
                    ? 'Control verified clean across 100% of scanned population (0 exceptions).'
                    : rule.rootCauseSummary}
                </p>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                  Recommended Engineering / Ops Fix
                </div>
                <p className="text-xs text-[#163300] bg-[#E8F7DC]/60 border border-[#C6E9AB] rounded-lg p-2.5 mt-1 leading-relaxed">
                  {rule.remediationAction}
                </p>
              </div>
            </div>

            {rule.samples.length > 0 && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                    {showAllEvidence
                      ? `All Flagged Evidence Rows (${visibleSamples.length})`
                      : `Top Flagged Evidence Rows (${visibleSamples.length} of ${rule.exceptionCount})`}
                  </div>
                  {rule.samples.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setShowAllEvidence((v) => !v)}
                      className="text-[11px] font-semibold text-[#163300] hover:underline"
                    >
                      {showAllEvidence
                        ? 'Show top 5'
                        : `Show all ${rule.samples.length}${
                            rule.exceptionCount > rule.samples.length ? ` of ${rule.exceptionCount}` : ''
                          }`}
                    </button>
                  )}
                </div>
                <div className="divide-y divide-[#E2E5DF] border border-[#E2E5DF] rounded-lg max-h-72 overflow-y-auto">
                  {visibleSamples.map((s) => (
                    <div key={s.recordId} className="p-2.5 flex justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-[#0E0F0C]">{s.recordId}</div>
                        <div className="text-[11px] text-[#454745] mt-0.5">{s.summary}</div>
                      </div>
                      {s.exposureInr > 0 && (
                        <span className="font-mono font-semibold text-[#991B1B] shrink-0">
                          ₹{s.exposureInr.toLocaleString('en-IN')}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
                <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-[#F6F7F5] border border-[#E2E5DF] flex items-center justify-between text-[11px] tabular-nums">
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
              <div className="p-4 rounded-lg bg-[#E8F7DC]/60 text-[#163300] font-medium">
                0 exceptions — no raw failure payloads to inspect.
              </div>
            ) : (
              visibleSamples.map((s) => (
                <div key={s.recordId} className="border border-[#E2E5DF] rounded-lg overflow-hidden">
                  <div className="px-3 py-1.5 bg-[#F6F7F5] border-b border-[#E2E5DF] font-mono text-[11px] font-bold flex justify-between">
                    <span>{s.recordId}</span>
                    {s.exposureInr > 0 && (
                      <span className="text-[#991B1B]">₹{s.exposureInr.toLocaleString('en-IN')}</span>
                    )}
                  </div>
                  <pre className="p-3 bg-[#0E0F0C] text-[#9FE870] font-mono text-[11px] overflow-x-auto leading-relaxed">
                    {JSON.stringify(
                      s.rawPayload ?? { recordId: s.recordId, summary: s.summary, exposureInr: s.exposureInr },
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
              Record independent 3rd-Line auditor judgment. Dispositions are stamped onto the
              Control Matrix for Audit Committee traceability.
            </p>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'CONFIRMED_FINDING', label: 'Confirm Finding' },
                  { id: 'FALSE_POSITIVE', label: 'Mark False Positive' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDraftStatus(opt.id)}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold border transition-colors ${
                    draftStatus === opt.id
                      ? 'bg-[#163300] text-[#9FE870] border-[#163300]'
                      : 'bg-[#F6F7F5] text-[#0E0F0C] border-[#E2E5DF]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6A6C6A]">
                Auditor Justification / Evidence Note
              </span>
              <textarea
                rows={3}
                value={draftRationale}
                onChange={(e) => setDraftRationale(e.target.value)}
                placeholder="e.g., Confirmed against HDFC MT940 statement; Engineering ticket ENG-9102 opened."
                className="mt-1 w-full p-2.5 rounded-lg border border-[#E2E5DF] bg-[#F6F7F5] text-xs focus:outline-none focus:border-[#163300]"
              />
            </label>
            <button
              type="button"
              onClick={handleSave}
              className="w-full py-2 rounded-lg bg-[#9FE870] text-[#163300] font-bold text-xs hover:bg-[#8CE05A]"
            >
              Save Auditor Disposition
            </button>
            {disposition && (
              <div className="p-3 rounded-lg bg-[#F6F7F5] border border-[#E2E5DF] text-[11px]">
                <div className="font-bold text-[#0E0F0C]">
                  Logged: {disposition.status.replace('_', ' ')} ({disposition.updatedAt})
                </div>
                <div className="text-[#454745] mt-0.5">{disposition.rationale}</div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Sticky Drawer Footer Action Bar */}
      <div className="px-5 py-3.5 border-t border-[#E2E5DF] bg-[#F6F7F5] flex items-center justify-between gap-3">
        <span className="text-[11px] text-[#6A6C6A]">
          {rule.status === 'VERIFIED_CLOSED' ? (
            <span className="inline-flex items-center gap-1 text-[#163300] font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" /> Re-Test Passed
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[#991B1B] font-semibold">
              <ShieldAlert className="w-3.5 h-3.5" /> {rule.exceptionCount} Active Exceptions
            </span>
          )}
        </span>

        <button
          type="button"
          onClick={() => onToggleRemediation(rule.ruleId)}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
            isRemediated
              ? 'bg-white border border-[#E2E5DF] text-[#0E0F0C] hover:bg-[#EDEFE9]'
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
