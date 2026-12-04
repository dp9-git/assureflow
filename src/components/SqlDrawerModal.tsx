import React, { useState } from 'react';
import { Check, Code2, Copy, X } from 'lucide-react';
import { PRODUCTION_SQL_CATALOG } from '../engine/sqlCatalog';
import { AuditRuleResult } from '../engine/types';

interface SqlDrawerModalProps {
  rule: AuditRuleResult | null;
  onClose: () => void;
}

export const SqlDrawerModal: React.FC<SqlDrawerModalProps> = ({ rule, onClose }) => {
  const [copied, setCopied] = useState(false);
  if (!rule) return null;

  const sql = PRODUCTION_SQL_CATALOG[rule.ruleId];

  const handleCopy = () => {
    navigator.clipboard?.writeText(sql);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#1A1A18]/40 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="bg-white border border-[#E5E0D5] rounded-2xl max-w-2xl w-full shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EDE7DA] flex items-center justify-between bg-[#FBF9F5]">
          <div className="flex items-center gap-2">
            <Code2 className="w-4 h-4 text-[#115E46]" />
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6D6A61]">
                PRODUCTION WAREHOUSE SQL / DUCKDB QUERY
              </div>
              <div className="text-sm font-semibold text-[#1A1A18]">
                {rule.ruleId} — {rule.name}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close SQL drawer"
            className="p-1.5 rounded-lg text-[#6D6A61] hover:bg-[#EDE7DA]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3">
          <p className="text-xs text-[#3D3B36] leading-relaxed">
            In production (100M+ rows/day), push this deterministic audit rule directly to{' '}
            <strong>Snowflake / BigQuery / DuckDB</strong> via scheduled Airflow/dbt jobs and stream
            only exceptions to Internal Audit.
          </p>
          <pre className="p-4 rounded-xl bg-[#1A1A18] text-[#EDF6F2] font-mono text-xs overflow-x-auto leading-relaxed">
            {sql}
          </pre>
          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-[#6D6A61]">Citation: {rule.citation}</span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#115E46] text-white text-xs font-semibold hover:bg-[#0A3B2B]"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied SQL' : 'Copy SQL'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
