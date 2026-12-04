import React from 'react';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import { AuditThresholds, DEFAULT_AUDIT_THRESHOLDS } from '../engine/types';

interface ThresholdTunerBarProps {
  thresholds: AuditThresholds;
  onChange: (next: AuditThresholds) => void;
}

export const ThresholdTunerBar: React.FC<ThresholdTunerBarProps> = ({ thresholds, onChange }) => {
  const isModified =
    thresholds.fxSlippageBps !== DEFAULT_AUDIT_THRESHOLDS.fxSlippageBps ||
    thresholds.structuringWindowMins !== DEFAULT_AUDIT_THRESHOLDS.structuringWindowMins ||
    thresholds.dormantDaysThreshold !== DEFAULT_AUDIT_THRESHOLDS.dormantDaysThreshold ||
    thresholds.reconToleranceInr !== DEFAULT_AUDIT_THRESHOLDS.reconToleranceInr;

  return (
    <div className="px-5 py-3 bg-[#F6F7F5] border-b border-[#E2E5DF] flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-2 text-xs font-bold text-[#163300]">
        <SlidersHorizontal className="w-3.5 h-3.5" />
        <span>Live Control Sensitivity Tuner</span>
      </div>

      <div className="flex flex-wrap items-center gap-5 text-xs tabular-nums">
        <label className="flex items-center gap-2">
          <span className="text-[#454745] font-medium">FX Drift ({thresholds.fxSlippageBps} bps):</span>
          <input
            type="range"
            min={5}
            max={80}
            step={5}
            value={thresholds.fxSlippageBps}
            onChange={(e) => onChange({ ...thresholds, fxSlippageBps: Number(e.target.value) })}
            className="w-24 accent-[#163300]"
          />
        </label>

        <label className="flex items-center gap-2">
          <span className="text-[#454745] font-medium">
            Structuring ({thresholds.structuringWindowMins}m):
          </span>
          <input
            type="range"
            min={5}
            max={60}
            step={5}
            value={thresholds.structuringWindowMins}
            onChange={(e) =>
              onChange({ ...thresholds, structuringWindowMins: Number(e.target.value) })
            }
            className="w-24 accent-[#163300]"
          />
        </label>

        <label className="flex items-center gap-2">
          <span className="text-[#454745] font-medium">
            Dormant ({thresholds.dormantDaysThreshold}d):
          </span>
          <input
            type="range"
            min={30}
            max={300}
            step={30}
            value={thresholds.dormantDaysThreshold}
            onChange={(e) =>
              onChange({ ...thresholds, dormantDaysThreshold: Number(e.target.value) })
            }
            className="w-24 accent-[#163300]"
          />
        </label>

        <label className="flex items-center gap-2">
          <span className="text-[#454745] font-medium">
            Recon Tol (₹{thresholds.reconToleranceInr.toLocaleString('en-IN')}):
          </span>
          <input
            type="range"
            min={1}
            max={25000}
            step={500}
            value={thresholds.reconToleranceInr}
            onChange={(e) => onChange({ ...thresholds, reconToleranceInr: Number(e.target.value) })}
            className="w-24 accent-[#163300]"
          />
        </label>

        {isModified && (
          <button
            type="button"
            onClick={() => onChange(DEFAULT_AUDIT_THRESHOLDS)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#163300] hover:underline"
          >
            <RotateCcw className="w-3 h-3" /> Reset
          </button>
        )}
      </div>
    </div>
  );
};
