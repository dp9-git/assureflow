import React, { useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileDown,
  RotateCcw,
  Wrench,
} from 'lucide-react';
import { ContinuousAuditReport, RemediationState, RuleId } from '../engine/types';

interface RemediationBoardTabProps {
  report: ContinuousAuditReport;
  remediated: RemediationState;
  onToggleRemediation: (id: RuleId) => void;
  onFixAll: () => void;
  onResetAll: () => void;
  onExportMemo: () => void;
}

const IA_INTERVIEW_VAULT = [
  {
    id: 'IA1',
    tag: 'Continuous Auditing vs. Sampling',
    q: 'Why push continuous audit rules to Snowflake/DuckDB SQL instead of sampling 25 transactions?',
    a: 'In cross-border payments (millions of txns/month), a 25-item sample has <0.01% chance of catching structuring bursts, silent FX slippage, or a single PA-CB ₹25L breach. Automated 100%-population rules run daily in the data warehouse and alert IA only on true exceptions.',
  },
  {
    id: 'IA2',
    tag: 'RBI PA-CB Safeguarding',
    q: 'Why is an Export Collection Account (ECA) deficit a Board-level issue even if Wise has plenty of corporate cash?',
    a: 'Under RBI PA Master Directions (Sep 15, 2025), customer/merchant funds must stay strictly ring-fenced in an AD-I bank ECA (earning zero interest) and never co-mingled with operating liquidity. A deficit means unsettled merchant liabilities exceed safeguarded cash—a direct regulatory breach.',
  },
  {
    id: 'IA3',
    tag: 'ITGC & RBI Cyber Resilience',
    q: 'How do you audit CI/CD Segregation of Duties and Data Localisation without manually reading screenshots?',
    a: 'Ingest GitHub/GitLab merge logs, Jira/ServiceNow CAB tickets, IAM role snapshots, and cloud region metadata into continuous audit tables. Automated queries flag any self-approved prod deploy, commit-after-approval, dormant >90d DBA, or non-India data replica automatically.',
  },
  {
    id: 'IA4',
    tag: 'Closed-Loop Remediation',
    q: 'How does an IA Tech Lead verify that Engineering actually fixed an audit finding?',
    a: 'Never close a finding on a verbal email or screenshot alone. Re-execute the exact automated continuous-audit rule against live post-fix production data—only mark VERIFIED_CLOSED when exceptions drop to zero across a clean observation window.',
  },
];

export const RemediationBoardTab: React.FC<RemediationBoardTabProps> = ({
  report,
  remediated,
  onToggleRemediation,
  onFixAll,
  onResetAll,
  onExportMemo,
}) => {
  const [openQ, setOpenQ] = useState<string>(IA_INTERVIEW_VAULT[0].id);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-8 bg-white border border-[#E5E0D5] rounded-xl p-5 shadow-[0_1px_2px_rgba(26,26,24,0.03)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold tracking-[0.08em] uppercase text-[#6D6A61]">
              CLOSED-LOOP AUDIT COMMITTEE FINDINGS &amp; AUTOMATED RE-TEST REGISTRY
            </div>
            <p className="text-xs text-[#6D6A61] mt-0.5">
              Simulate engineering fixes to watch the Web Worker re-scan all{' '}
              {report.totalTransactionsScanned.toLocaleString('en-IN')} rows live and verify closure.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onFixAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#115E46] text-white text-xs font-semibold hover:bg-[#0A3B2B]"
            >
              <Wrench className="w-3.5 h-3.5" /> Fix &amp; Re-Test All
            </button>
            <button
              type="button"
              onClick={onResetAll}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F6F3EB] border border-[#E2DAC9] text-xs font-medium"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset Baseline
            </button>
            <button
              type="button"
              onClick={onExportMemo}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EDF6F2] text-[#115E46] border border-[#B2D9C8] text-xs font-semibold"
            >
              <FileDown className="w-3.5 h-3.5" /> Board Memo (.md)
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#E2DAC9] text-[#6D6A61] text-[11px] uppercase">
                <th className="py-2 text-left">Control</th>
                <th className="py-2 text-left">Owner</th>
                <th className="py-2 text-right">Exceptions</th>
                <th className="py-2 text-center">Status</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2EDE3]">
              {report.ruleResults.map((r) => {
                const fixed = Boolean(remediated[r.ruleId]);
                return (
                  <tr key={r.ruleId} className="hover:bg-[#FBF9F5]">
                    <td className="py-2.5 pr-3">
                      <span className="font-mono font-bold text-[#1A1A18] mr-1.5">{r.ruleId}</span>
                      <span className="text-[#3D3B36]">{r.name}</span>
                    </td>
                    <td className="py-2.5 pr-3 text-[#6D6A61]">{r.owner}</td>
                    <td className="py-2.5 text-right font-mono font-semibold">{r.exceptionCount}</td>
                    <td className="py-2.5 text-center">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                          r.status === 'VERIFIED_CLOSED'
                            ? 'bg-[#EDF6F2] text-[#115E46] border-[#B2D9C8]'
                            : 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]'
                        }`}
                      >
                        {r.status === 'VERIFIED_CLOSED' ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" /> VERIFIED_CLOSED
                          </>
                        ) : (
                          'OPEN'
                        )}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onToggleRemediation(r.ruleId)}
                        className="text-xs font-semibold text-[#115E46] hover:underline"
                      >
                        {fixed ? 'Re-Open' : 'Apply Fix'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Right: IA Tech Lead Interview Vault */}
      <div className="lg:col-span-4 bg-white border border-[#E5E0D5] rounded-xl p-5 shadow-[0_1px_2px_rgba(26,26,24,0.03)]">
        <div className="flex items-center gap-2 mb-3">
          <BookOpen className="w-4 h-4 text-[#115E46]" />
          <span className="text-[11px] font-semibold tracking-[0.08em] uppercase text-[#6D6A61]">
            IA TECH LEAD INTERVIEW VAULT
          </span>
        </div>
        <div className="space-y-2.5">
          {IA_INTERVIEW_VAULT.map((item) => {
            const isOpen = openQ === item.id;
            return (
              <div key={item.id} className="border border-[#EDE7DA] rounded-xl overflow-hidden bg-[#FBF9F5]">
                <button
                  type="button"
                  onClick={() => setOpenQ(isOpen ? '' : item.id)}
                  className="w-full p-3 text-left flex items-start justify-between gap-2 hover:bg-[#F6F3EB]"
                >
                  <div>
                    <span className="inline-block text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-[#EDF6F2] text-[#115E46] mb-1">
                      {item.tag}
                    </span>
                    <div className="text-xs font-semibold text-[#1A1A18]">{item.q}</div>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-[#6D6A61] shrink-0 mt-1" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#6D6A61] shrink-0 mt-1" />
                  )}
                </button>
                {isOpen && (
                  <div className="px-3 pb-3 pt-1 text-xs text-[#3D3B36] leading-relaxed bg-white border-t border-[#EDE7DA]">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
