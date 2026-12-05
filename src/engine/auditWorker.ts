import { parseTransactionsCsv, runContinuousAudit } from './auditRules';
import { generateSyntheticDataset } from './syntheticGenerator';
import {
  AuditThresholds,
  DatasetScale,
  POLICY_AUDIT_THRESHOLDS,
  RemediationState,
} from './types';

export interface AuditWorkerRequest {
  requestId: number;
  scale: DatasetScale;
  remediated: RemediationState;
  thresholds?: AuditThresholds;
  customCsvText?: string | null;
}

self.onmessage = (event: MessageEvent<AuditWorkerRequest>) => {
  const { requestId, scale, remediated, thresholds, customCsvText } = event.data;
  try {
    const dataset = generateSyntheticDataset(scale, remediated);
    const isCustomCsv = Boolean(customCsvText);
    if (customCsvText) {
      dataset.transactions = parseTransactionsCsv(customCsvText);
    }
    const report = runContinuousAudit(dataset, thresholds ?? POLICY_AUDIT_THRESHOLDS, {
      isCustomCsv,
    });
    self.postMessage({ requestId, ok: true, report });
  } catch (err) {
    self.postMessage({
      requestId,
      ok: false,
      error: err instanceof Error ? err.message : 'Worker audit failed',
    });
  }
};
