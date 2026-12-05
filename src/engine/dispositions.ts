import {
  AuditRuleResult,
  AuditorRole,
  ContinuousAuditReport,
  DispositionAuditEvent,
  DispositionStatus,
  NetAuditSummary,
  RuleId,
  RuleNetSummary,
} from './types';

export const ALL_RULE_EXCEPTIONS_KEY = 'ALL_RULE_EXCEPTIONS';

export interface AppendDispositionDraft {
  ruleId: RuleId;
  recordId: string;
  status: DispositionStatus | '';
  rationale: string;
  auditorRole: AuditorRole;
  reviewerSignOff: string;
  timestamp?: string;
}

export interface AppendDispositionResult {
  ok: boolean;
  error?: string;
  history: DispositionAuditEvent[];
  event?: DispositionAuditEvent;
}

/**
 * Validate and append an immutable audit-trail event for an exception-level disposition.
 * Requires an explicit status selection (Confirmed / False Positive / Risk Accepted),
 * non-blank auditor rationale, and reviewer sign-off. Never overwrites prior events.
 */
export function appendExceptionDisposition(
  history: DispositionAuditEvent[],
  draft: AppendDispositionDraft
): AppendDispositionResult {
  if (
    draft.status !== 'CONFIRMED_FINDING' &&
    draft.status !== 'FALSE_POSITIVE' &&
    draft.status !== 'RISK_ACCEPTED'
  ) {
    return {
      ok: false,
      error: 'Select a disposition status (Confirmed Finding, False Positive, or Risk Accepted).',
      history,
    };
  }

  const cleanRationale = (draft.rationale ?? '').trim();
  if (cleanRationale.length === 0) {
    return {
      ok: false,
      error: 'Auditor rationale is required and cannot be blank.',
      history,
    };
  }

  const cleanReviewer = (draft.reviewerSignOff ?? '').trim();
  if (cleanReviewer.length === 0) {
    return {
      ok: false,
      error: 'Reviewer sign-off name/role is required for Audit Trail compliance.',
      history,
    };
  }

  const cleanRecordId = (draft.recordId ?? '').trim();
  if (cleanRecordId.length === 0) {
    return {
      ok: false,
      error: 'Target exception record ID is required.',
      history,
    };
  }

  // Determine previous status for this (ruleId, recordId) pair from append-only history
  let previousStatus: DispositionStatus | 'UNREVIEWED' = 'UNREVIEWED';
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const ev = history[i];
    if (ev.ruleId === draft.ruleId && ev.recordId === cleanRecordId) {
      previousStatus = ev.newStatus;
      break;
    }
  }

  const ts =
    draft.timestamp ??
    `${new Date().toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })} ${new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })} IST`;

  const event: DispositionAuditEvent = {
    eventId: `DISP-${history.length + 1}-${draft.ruleId}`,
    ruleId: draft.ruleId,
    recordId: cleanRecordId,
    previousStatus,
    newStatus: draft.status,
    rationale: cleanRationale,
    auditorRole: draft.auditorRole,
    reviewerSignOff: cleanReviewer,
    timestamp: ts,
  };

  return {
    ok: true,
    history: [...history, event],
    event,
  };
}

/**
 * Resolve the effective status of an exception record from chronological append-only history.
 * A record-specific disposition overrides an earlier rule-wide disposition, and a later
 * rule-wide disposition overrides earlier ones.
 */
export function getLatestExceptionStatus(
  history: DispositionAuditEvent[],
  ruleId: RuleId,
  recordId: string
): DispositionStatus | 'UNREVIEWED' {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const ev = history[i];
    if (ev.ruleId !== ruleId) continue;
    if (ev.recordId === recordId || ev.recordId === ALL_RULE_EXCEPTIONS_KEY) {
      return ev.newStatus;
    }
  }
  return 'UNREVIEWED';
}

function summarizeRuleDispositions(
  rule: AuditRuleResult,
  history: DispositionAuditEvent[]
): RuleNetSummary {
  const grossExceptions = rule.exceptionCount;

  // Find latest rule-level event (any record) for status display
  let latestStatus: DispositionStatus | 'UNREVIEWED' = 'UNREVIEWED';
  for (let i = history.length - 1; i >= 0; i -= 1) {
    if (history[i].ruleId === rule.ruleId) {
      latestStatus = history[i].newStatus;
      break;
    }
  }

  if (grossExceptions === 0) {
    return {
      grossExceptions: 0,
      falsePositiveCount: 0,
      riskAcceptedCount: 0,
      confirmedCount: 0,
      netValidatedCount: 0,
      netExposureInr: 0,
      latestStatus,
    };
  }

  // Check if the most recent disposition covering the rule as a bulk action applies to un-sampled overflow rows
  let latestBulkStatus: DispositionStatus | 'UNREVIEWED' = 'UNREVIEWED';
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const ev = history[i];
    if (ev.ruleId === rule.ruleId && ev.recordId === ALL_RULE_EXCEPTIONS_KEY) {
      latestBulkStatus = ev.newStatus;
      break;
    }
  }

  let sampleFpCount = 0;
  let sampleFpExposureInr = 0;
  let riskAcceptedCount = 0;
  let confirmedCount = 0;

  for (const s of rule.samples) {
    const st = getLatestExceptionStatus(history, rule.ruleId, s.recordId);
    if (st === 'FALSE_POSITIVE') {
      sampleFpCount += 1;
      sampleFpExposureInr += s.exposureInr;
    } else if (st === 'RISK_ACCEPTED') {
      riskAcceptedCount += 1;
    } else if (st === 'CONFIRMED_FINDING') {
      confirmedCount += 1;
    }
  }

  let falsePositiveCount = Math.min(grossExceptions, sampleFpCount);
  let fpExposureInr = Math.min(rule.financialExposureInr, sampleFpExposureInr);

  // If a bulk rule-level False Positive disposition covers the entire rule without sample-level overrides
  const overflowCount = Math.max(0, grossExceptions - rule.samples.length);
  if (overflowCount > 0 && latestBulkStatus === 'FALSE_POSITIVE') {
    falsePositiveCount = Math.min(grossExceptions, sampleFpCount + overflowCount);
    const overflowExposure = Math.max(
      0,
      rule.financialExposureInr - rule.samples.reduce((acc, s) => acc + s.exposureInr, 0)
    );
    fpExposureInr = Math.min(rule.financialExposureInr, sampleFpExposureInr + overflowExposure);
  }
  if (overflowCount > 0 && latestBulkStatus === 'RISK_ACCEPTED') {
    riskAcceptedCount += overflowCount;
  }
  if (overflowCount > 0 && latestBulkStatus === 'CONFIRMED_FINDING') {
    confirmedCount += overflowCount;
  }

  const netValidatedCount = Math.max(0, grossExceptions - falsePositiveCount);
  const netExposureInr = Math.max(0, rule.financialExposureInr - fpExposureInr);

  return {
    grossExceptions,
    falsePositiveCount,
    riskAcceptedCount,
    confirmedCount,
    netValidatedCount,
    netExposureInr,
    latestStatus,
  };
}

/**
 * Aggregate Gross vs Net Validated Findings and split exposures cleanly across all 12 rules
 * based on immutable append-only disposition history.
 */
export function computeNetAuditSummary(
  report: ContinuousAuditReport,
  history: DispositionAuditEvent[]
): NetAuditSummary {
  const perRule = {} as Record<RuleId, RuleNetSummary>;

  let grossExceptions = 0;
  let falsePositiveExceptions = 0;
  let riskAcceptedExceptions = 0;
  let netValidatedFindings = 0;
  let grossDirectExposureInr = 0;
  let netDirectExposureInr = 0;
  let grossRegulatoryVolumeInr = 0;
  let netRegulatoryVolumeInr = 0;

  for (const r of report.ruleResults) {
    const summary = summarizeRuleDispositions(r, history);
    perRule[r.ruleId] = summary;

    grossExceptions += summary.grossExceptions;
    falsePositiveExceptions += summary.falsePositiveCount;
    riskAcceptedExceptions += summary.riskAcceptedCount;
    netValidatedFindings += summary.netValidatedCount;

    if (r.exposureCategory === 'DIRECT_FINANCIAL') {
      grossDirectExposureInr += r.financialExposureInr;
      netDirectExposureInr += summary.netExposureInr;
    } else if (r.exposureCategory === 'REGULATORY_VOLUME') {
      grossRegulatoryVolumeInr += r.financialExposureInr;
      netRegulatoryVolumeInr += summary.netExposureInr;
    }
  }

  return {
    grossExceptions,
    falsePositiveExceptions,
    riskAcceptedExceptions,
    netValidatedFindings,
    grossDirectExposureInr,
    netDirectExposureInr,
    grossRegulatoryVolumeInr,
    netRegulatoryVolumeInr,
    perRule,
  };
}
