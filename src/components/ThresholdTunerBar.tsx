import React from 'react';
import { AlertTriangle, Lock, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { AuditThresholds, POLICY_AUDIT_THRESHOLDS } from '../engine/types';

interface ThresholdTunerBarProps {
  thresholds: AuditThresholds;
  isSimulationMode: boolean;
  onChange: (next: AuditThresholds) => void;
}

export const ThresholdTunerBar: React.FC<ThresholdTunerBarProps> = ({
  thresholds,
  isSimulationMode,
  onChange,
}) => {
  const sliderAccent = isSimulationMode ? 'accent-[#D97706]' : 'accent-[#163300]';

  return (
    <div
      className={`border-b transition-colors duration-300 ${
        isSimulationMode ? 'border-[#EED3B1]' : 'border-[#E2E5DF]'
      }`}
    >
      <div
        className={`px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 transition-colors duration-300 ${
          isSimulationMode ? 'bg-[#FAECD6]' : 'bg-[#F6F7F5]'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 font-bold ${
              isSimulationMode ? 'text-[#9A3412]' : 'text-[#163300]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>What-If Sensitivity Simulation</span>
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono ${
              isSimulationMode
                ? 'bg-[#FFF7EB] border-[#EED3B1] text-[#78350F]'
                : 'bg-white border-[#E2E5DF] text-[#454745]'
            }`}
          >
            <Lock className="w-2.5 h-2.5 text-[#163300]" />
            Policy Locked: Recon ₹{POLICY_AUDIT_THRESHOLDS.reconToleranceInr} · FX{' '}
            {POLICY_AUDIT_THRESHOLDS.fxSlippageBps}bps · Struct{' '}
            {POLICY_AUDIT_THRESHOLDS.structuringWindowMins}m · Dormant{' '}
            {POLICY_AUDIT_THRESHOLDS.dormantDaysThreshold}d
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
          <label className="flex items-center gap-1.5">
            <span className="text-[#454745] font-medium">
              FX Drift ({thresholds.fxSlippageBps} bps):
            </span>
            <input
              type="range"
              aria-label="FX Drift Simulation Slider"
              min={5}
              max={80}
              step={5}
              value={thresholds.fxSlippageBps}
              onChange={(e) => onChange({ ...thresholds, fxSlippageBps: Number(e.target.value) })}
              className={`w-20 ${sliderAccent}`}
            />
          </label>

          <label className="flex items-center gap-1.5">
            <span className="text-[#454745] font-medium">
              Structuring ({thresholds.structuringWindowMins}m):
            </span>
            <input
              type="range"
              aria-label="Structuring Window Simulation Slider"
              min={5}
              max={60}
              step={5}
              value={thresholds.structuringWindowMins}
              onChange={(e) =>
                onChange({ ...thresholds, structuringWindowMins: Number(e.target.value) })
              }
              className={`w-20 ${sliderAccent}`}
            />
          </label>

          <label className="flex items-center gap-1.5">
            <span className="text-[#454745] font-medium">
              Dormant ({thresholds.dormantDaysThreshold}d):
            </span>
            <input
              type="range"
              aria-label="Dormant Days Simulation Slider"
              min={30}
              max={300}
              step={30}
              value={thresholds.dormantDaysThreshold}
              onChange={(e) =>
                onChange({ ...thresholds, dormantDaysThreshold: Number(e.target.value) })
              }
              className={`w-20 ${sliderAccent}`}
            />
          </label>

          <label className="flex items-center gap-1.5">
            <span className="text-[#454745] font-medium">
              Recon Tol (₹{thresholds.reconToleranceInr.toLocaleString('en-IN')}):
            </span>
            <input
              type="range"
              aria-label="Recon Tolerance Simulation Slider"
              min={1}
              max={25000}
              step={500}
              value={thresholds.reconToleranceInr}
              onChange={(e) =>
                onChange({ ...thresholds, reconToleranceInr: Number(e.target.value) })
              }
              className={`w-20 ${sliderAccent}`}
            />
          </label>

          {isSimulationMode && (
            <button
              type="button"
              onClick={() => onChange(POLICY_AUDIT_THRESHOLDS)}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#9A3412] hover:underline"
            >
              <RotateCcw className="w-3 h-3" /> Reset to Policy
            </button>
          )}
        </div>
      </div>

      {isSimulationMode && (
        <div className="px-4 py-2 bg-[#FDE68A]/75 border-t border-[#F59E0B]/60 text-[#78350F] text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#B45309]" />
            <span>
              <strong>SIMULATION MODE — Policy Status Unchanged.</strong> Amber viewport tint indicates
              active What-If thresholds; official Policy Health &amp; OPEN findings remain locked to
              Policy Thresholds.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onChange(POLICY_AUDIT_THRESHOLDS)}
            className="px-2.5 py-1 rounded bg-[#9A3412] text-white text-[11px] font-bold hover:bg-[#7C2D12] shrink-0"
          >
            Exit Simulation
          </button>
        </div>
      )}
    </div>
  );
};
