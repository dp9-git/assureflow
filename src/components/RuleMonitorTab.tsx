import React from 'react';
import { CheckCircle2, Code2, ShieldAlert, Wrench } from 'lucide-react';
import { AuditRuleResult, RemediationState, RuleId } from '../engine/types';

interface RuleMonitorTabProps {
  title: string;
  subtitle: string;
  rules: AuditRuleResult[];
  remediated: RemediationState;
  onToggleRemediation: (id: RuleId) => void;
  onOpenSql: (rule: AuditRuleResult) => void;
}

export const RuleMonitorTab: React.FC<RuleMonitorTabProps> = ({
  title,
  subtitle,
  rules,
  remediated,
  onToggleRemediation,
  onOpenSql,
}) => {
  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 shadow-[0_1px_2px_rgba(26,26,24,0.03)]">
        <div className="text-[11px] font-semibold tracking-[0.08em] uppercase text-[#6D6A61]">
          {title}
        </div>
        <p className="text-xs text-[#6D6A61] mt-1">{subtitle}</p>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {rules.map((r) => {
          const isFixed = Boolean(remediated[r.ruleId]);
          const isClear = r.status === 'VERIFIED_CLOSED';
          return (
            <div
              key={r.ruleId}
              className="bg-white border border-[#E5E0D5] rounded-xl p-5 shadow-[0_1px_2px_rgba(26,26,24,0.03)] space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#F6F3EB] border border-[#E2DAC9]">
                      {r.ruleId}
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                        r.severity === 'HIGH'
                          ? 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]'
                          : 'bg-[#FEF9EC] text-[#92400E] border-[#FDE68A]'
                      }`}
                    >
                      {r.severity} RISK
                    </span>
                    <span className="text-[11px] font-mono text-[#6D6A61]">{r.citation}</span>
                  </div>
                  <h3 className="text-sm font-bold text-[#1A1A18] mt-1.5">{r.name}</h3>
                  <p className="text-xs text-[#3D3B36] mt-0.5">
                    {isClear
                      ? 'Automated re-test passed with 0 exceptions across full population.'
                      : r.rootCauseSummary}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenSql(r)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FBF9F5] border border-[#D5CCB8] text-xs font-semibold text-[#1A1A18] hover:border-[#115E46]"
                  >
                    <Code2 className="w-3.5 h-3.5 text-[#115E46]" /> View SQL
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleRemediation(r.ruleId)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      isFixed
                        ? 'bg-[#EDF6F2] text-[#115E46] border-[#B2D9C8]'
                        : 'bg-[#115E46] text-white border-[#115E46] hover:bg-[#0A3B2B]'
                    }`}
                  >
                    {isFixed ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" /> Verified Closed
                      </>
                    ) : (
                      <>
                        <Wrench className="w-3.5 h-3.5" /> Simulate Fix &amp; Re-Test
                      </>
                    )}
                  </button>
                </div>
              </div>

              {!isClear && r.samples.length > 0 && (
                <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2]/60 p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#991B1B]">
                    <span className="inline-flex items-center gap-1">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      {r.exceptionCount} Exception{r.exceptionCount > 1 ? 's' : ''} Flagged
                      (Showing top {r.samples.length})
                    </span>
                    {r.financialExposureInr > 0 && (
                      <span className="font-mono">
                        Exposure: ₹{r.financialExposureInr.toLocaleString('en-IN')}
                      </span>
                    )}
                  </div>
                  <div className="divide-y divide-[#FECACA]/60 text-xs">
                    {r.samples.map((s) => (
                      <div key={s.recordId} className="py-1 flex justify-between gap-3">
                        <span className="text-[#7F1D1D]">
                          <strong className="font-mono">{s.recordId}</strong> — {s.summary}
                        </span>
                        {s.exposureInr > 0 && (
                          <span className="font-mono text-[#991B1B] shrink-0">
                            ₹{s.exposureInr.toLocaleString('en-IN')}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
