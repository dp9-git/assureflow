import {
  AuditDataset,
  AuditRuleResult,
  BenfordAnalysisResult,
  BenfordDigitStat,
  CorrelatedRootCauseIncident,
  EntityGraphCluster,
  ForensicAnalyticsReport,
  ModifiedZScoreSummary,
  PaymentTxn,
  RsfOutlierRecord,
  ThresholdBunchingResult,
} from './types';

const PA_CB_CAP_INR = 2_500_000;

/**
 * Union-Find (Disjoint Set) Entity-Graph Structuring detector for PAY-05.
 * Connects PA-CB transactions <= ₹25L that share either:
 *   - (senderId, beneficiaryId) pair
 *   - senderPan, iecCode, deviceFingerprint, or beneficiaryIban
 * within the rolling structuring window, then scans each connected component
 * for rolling window splits > ₹25L with >= 3 transfers.
 */
export function detectEntityGraphStructuring(
  transactions: PaymentTxn[],
  windowMins: number,
  capInr = PA_CB_CAP_INR
): EntityGraphCluster[] {
  const candidates: PaymentTxn[] = [];
  for (let i = 0; i < transactions.length; i += 1) {
    const tx = transactions[i];
    if (tx.railType === 'PA_CB' && tx.ledgerAmountInr <= capInr) {
      candidates.push(tx);
    }
  }
  const n = candidates.length;
  if (n < 3) return [];

  const windowMs = Math.max(1, windowMins) * 60 * 1000;

  // Disjoint Set Union
  const parent = new Int32Array(n);
  const rank = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) parent[i] = i;

  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) root = parent[root];
    let curr = x;
    while (parent[curr] !== root) {
      const next = parent[curr];
      parent[curr] = root;
      curr = next;
    }
    return root;
  };

  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    if (rank[ra] < rank[rb]) parent[ra] = rb;
    else if (rank[ra] > rank[rb]) parent[rb] = ra;
    else {
      parent[rb] = ra;
      rank[ra] += 1;
    }
  };

  type IdKind = 'PAN' | 'IEC' | 'DEVICE' | 'IBAN' | 'PAIR';
  const idBuckets = new Map<string, { type: IdKind; value: string; indices: number[] }>();

  const addBucket = (type: IdKind, rawVal: string | undefined, idx: number) => {
    const val = rawVal?.trim();
    if (!val) return;
    const key = `${type}:${val}`;
    const bucket = idBuckets.get(key);
    if (bucket) bucket.indices.push(idx);
    else idBuckets.set(key, { type, value: val, indices: [idx] });
  };

  for (let i = 0; i < n; i += 1) {
    const tx = candidates[i];
    addBucket('PAIR', `${tx.senderId}|${tx.beneficiaryId}`, i);
    addBucket('PAN', tx.senderPan, i);
    addBucket('IEC', tx.iecCode, i);
    addBucket('DEVICE', tx.deviceFingerprint, i);
    addBucket('IBAN', tx.beneficiaryIban, i);
  }

  // Only link transactions on the same shared identifier when adjacent in time (<= 2x windowMs)
  for (const bucket of idBuckets.values()) {
    if (bucket.indices.length < 2) continue;
    bucket.indices.sort((a, b) => candidates[a].timestampMs - candidates[b].timestampMs);
    for (let k = 1; k < bucket.indices.length; k += 1) {
      const prevIdx = bucket.indices[k - 1];
      const currIdx = bucket.indices[k];
      if (candidates[currIdx].timestampMs - candidates[prevIdx].timestampMs <= windowMs * 2) {
        union(prevIdx, currIdx);
      }
    }
  }

  // Group into connected components
  const components = new Map<number, number[]>();
  for (let i = 0; i < n; i += 1) {
    const root = find(i);
    const list = components.get(root);
    if (list) list.push(i);
    else components.set(root, [i]);
  }

  const clusters: EntityGraphCluster[] = [];
  let clusterSeq = 1;

  for (const memberIndices of components.values()) {
    if (memberIndices.length < 3) continue;
    memberIndices.sort((a, b) => candidates[a].timestampMs - candidates[b].timestampMs);

    let left = 0;
    let windowSum = 0;

    for (let right = 0; right < memberIndices.length; right += 1) {
      windowSum += candidates[memberIndices[right]].ledgerAmountInr;
      while (
        candidates[memberIndices[right]].timestampMs -
          candidates[memberIndices[left]].timestampMs >
        windowMs
      ) {
        windowSum -= candidates[memberIndices[left]].ledgerAmountInr;
        left += 1;
      }

      const countInWin = right - left + 1;
      if (countInWin >= 3 && windowSum > capInr) {
        const slice = memberIndices.slice(left, right + 1).map((idx) => candidates[idx]);
        const senders = Array.from(new Set(slice.map((t) => t.senderId)));
        const bens = Array.from(new Set(slice.map((t) => t.beneficiaryId)));

        // Identify exact shared graph identifiers connecting this window
        const sharedMap = new Map<string, { type: IdKind; value: string }>();
        const countValues = (type: IdKind, getter: (t: PaymentTxn) => string | undefined) => {
          const freq = new Map<string, number>();
          for (const t of slice) {
            const v = getter(t)?.trim();
            if (!v) continue;
            freq.set(v, (freq.get(v) ?? 0) + 1);
          }
          for (const [val, cnt] of freq.entries()) {
            if (cnt >= 2) sharedMap.set(`${type}:${val}`, { type, value: val });
          }
        };

        countValues('PAN', (t) => t.senderPan);
        countValues('DEVICE', (t) => t.deviceFingerprint);
        countValues('IBAN', (t) => t.beneficiaryIban);
        countValues('IEC', (t) => t.iecCode);
        if (sharedMap.size === 0) {
          sharedMap.set(`PAIR:${senders[0]}|${bens[0]}`, {
            type: 'PAIR',
            value: `${senders[0]}|${bens[0]}`,
          });
        }

        const spanMins = Math.max(
          1,
          Math.round((slice[slice.length - 1].timestampMs - slice[0].timestampMs) / 60_000)
        );

        clusters.push({
          clusterId: `EGRAPH-${String(clusterSeq).padStart(2, '0')}`,
          sharedIdentifiers: Array.from(sharedMap.values()),
          senderIds: senders,
          beneficiaryIds: bens,
          txnIds: slice.map((t) => t.txnId),
          txnCount: slice.length,
          cumulativeInr: windowSum,
          windowMinsActual: spanMins,
          isMultiHopMuleRing: senders.length > 1 || bens.length > 1,
        });
        clusterSeq += 1;
        break;
      }
    }
  }

  return clusters.sort((a, b) => b.cumulativeInr - a.cumulativeInr);
}

/**
 * Benford's Law First-Digit Conformity Test (Nigrini MAD + Pearson Chi-Square, df=8).
 */
export function computeBenfordFirstDigit(transactions: PaymentTxn[]): BenfordAnalysisResult {
  const counts = new Array<number>(10).fill(0);
  let sampleSize = 0;

  for (let i = 0; i < transactions.length; i += 1) {
    const absAmt = Math.abs(transactions[i].ledgerAmountInr);
    if (!Number.isFinite(absAmt) || absAmt < 10) continue;
    let lead = absAmt;
    while (lead >= 10) lead = Math.floor(lead / 10);
    const d = Math.floor(lead);
    if (d >= 1 && d <= 9) {
      counts[d] += 1;
      sampleSize += 1;
    }
  }

  const digits: BenfordDigitStat[] = [];
  let absDiffSum = 0;
  let chiSquare = 0;
  const flaggedDigits: number[] = [];

  for (let d = 1; d <= 9; d += 1) {
    const expectedProb = Math.log10(1 + 1 / d);
    const observedProb = sampleSize > 0 ? counts[d] / sampleSize : 0;
    const expectedCount = sampleSize * expectedProb;
    const diff = Math.abs(observedProb - expectedProb);
    absDiffSum += diff;

    if (expectedCount > 0) {
      chiSquare += Math.pow(counts[d] - expectedCount, 2) / expectedCount;
    }

    const absDiffPct = Number((diff * 100).toFixed(2));
    if (absDiffPct >= 2.0 && sampleSize >= 50) {
      flaggedDigits.push(d);
    }

    digits.push({
      digit: d,
      observedCount: counts[d],
      observedPct: Number((observedProb * 100).toFixed(2)),
      expectedPct: Number((expectedProb * 100).toFixed(2)),
      absDiffPct,
    });
  }

  const mad = Number((absDiffSum / 9).toFixed(4));
  let conformity: BenfordAnalysisResult['conformity'] = 'CLOSE';
  if (mad > 0.015) conformity = 'NONCONFORMING';
  else if (mad > 0.012) conformity = 'MARGINAL';
  else if (mad > 0.006) conformity = 'ACCEPTABLE';

  return {
    sampleSize,
    digits,
    mad,
    chiSquare: Number(chiSquare.toFixed(2)),
    criticalChiSquare95: 15.507,
    conformity,
    flaggedDigits,
  };
}

/**
 * Relative Size Factor (RSF = Max / Second-Max per Sender, n >= 3).
 * Catches BEC / hijacked-account wire outliers sitting below static ₹25L limits.
 */
export function computeRelativeSizeFactor(
  transactions: PaymentTxn[],
  threshold = 5.0
): RsfOutlierRecord[] {
  const bySender = new Map<
    string,
    { count: number; max: number; maxId: string; second: number; pan?: string }
  >();

  for (let i = 0; i < transactions.length; i += 1) {
    const tx = transactions[i];
    const amt = tx.ledgerAmountInr;
    const rec = bySender.get(tx.senderId) ?? {
      count: 0,
      max: -1,
      maxId: '',
      second: -1,
      pan: tx.senderPan,
    };
    rec.count += 1;
    if (amt > rec.max) {
      rec.second = rec.max;
      rec.max = amt;
      rec.maxId = tx.txnId;
    } else if (amt > rec.second) {
      rec.second = amt;
    }
    bySender.set(tx.senderId, rec);
  }

  const outliers: RsfOutlierRecord[] = [];
  for (const [senderId, rec] of bySender.entries()) {
    if (rec.count < 3 || rec.second <= 0) continue;
    const rsf = rec.max / rec.second;
    if (rsf >= threshold) {
      outliers.push({
        senderId,
        senderPan: rec.pan,
        txnCount: rec.count,
        maxTxnId: rec.maxId,
        maxAmountInr: rec.max,
        secondMaxAmountInr: rec.second,
        rsfRatio: Number(rsf.toFixed(2)),
      });
    }
  }

  return outliers.sort((a, b) => b.rsfRatio - a.rsfRatio).slice(0, 15);
}

function medianOfSorted(sorted: number[]): number {
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Robust Modified Z-Score (Iglewicz & Hoaglin, MAD-based) on FX Slippage bps.
 * Flags |M_i| > 3.5 without distortion from extreme rate outliers.
 */
export function computeFxModifiedZScores(transactions: PaymentTxn[]): ModifiedZScoreSummary {
  const rows: Array<{ txnId: string; sourceCurrency: string; bps: number }> = [];
  for (let i = 0; i < transactions.length; i += 1) {
    const tx = transactions[i];
    if (tx.midMarketFxRate <= 0) continue;
    const bps = (Math.abs(tx.appliedFxRate - tx.midMarketFxRate) / tx.midMarketFxRate) * 10_000;
    rows.push({ txnId: tx.txnId, sourceCurrency: tx.sourceCurrency, bps });
  }
  if (rows.length === 0) {
    return { medianBps: 0, madBps: 0, outlierCount: 0, topOutliers: [] };
  }

  const sortedBps = rows.map((r) => r.bps).sort((a, b) => a - b);
  const medianBps = medianOfSorted(sortedBps);

  const absDevs = sortedBps.map((v) => Math.abs(v - medianBps)).sort((a, b) => a - b);
  const rawMad = medianOfSorted(absDevs);
  const scaleMad = Math.max(0.25, rawMad);

  const outliers: ModifiedZScoreSummary['topOutliers'] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const m = (0.6745 * (rows[i].bps - medianBps)) / scaleMad;
    if (Math.abs(m) > 3.5) {
      outliers.push({
        txnId: rows[i].txnId,
        sourceCurrency: rows[i].sourceCurrency,
        slippageBps: Number(rows[i].bps.toFixed(2)),
        modifiedZScore: Number(m.toFixed(2)),
      });
    }
  }

  outliers.sort((a, b) => Math.abs(b.modifiedZScore) - Math.abs(a.modifiedZScore));
  return {
    medianBps: Number(medianBps.toFixed(2)),
    madBps: Number(rawMad.toFixed(2)),
    outlierCount: outliers.length,
    topOutliers: outliers.slice(0, 10),
  };
}

/**
 * Regulatory Threshold-Bunching Ratio:
 * Density of PA-CB transactions in [90%..100%] of ₹25L cap (₹22.5L–₹25L)
 * vs adjacent control band [80%..90%) (₹20L–₹22.5L).
 */
export function computeThresholdBunching(
  transactions: PaymentTxn[],
  capInr = PA_CB_CAP_INR
): ThresholdBunchingResult {
  const nearLow = capInr * 0.9;
  const ctrlLow = capInr * 0.8;

  let nearCapBandCount = 0;
  let nearCapVolumeInr = 0;
  let controlBandCount = 0;

  for (let i = 0; i < transactions.length; i += 1) {
    const tx = transactions[i];
    if (tx.railType !== 'PA_CB') continue;
    const amt = tx.ledgerAmountInr;
    if (amt >= nearLow && amt <= capInr) {
      nearCapBandCount += 1;
      nearCapVolumeInr += amt;
    } else if (amt >= ctrlLow && amt < nearLow) {
      controlBandCount += 1;
    }
  }

  const bunchingRatio = Number((nearCapBandCount / Math.max(1, controlBandCount)).toFixed(2));
  return {
    capInr,
    nearCapBandCount,
    controlBandCount,
    bunchingRatio,
    isFlagged: nearCapBandCount >= 5 && bunchingRatio >= 2.5,
    nearCapVolumeInr,
  };
}

/**
 * Cross-Domain Causal Correlation linking ITGC unauthorized production deploys
 * to direct financial breaks, plus CERT-In 6-Hour Cyber Incident Clock.
 */
export function correlateItgcToFinancialIncidents(
  dataset: AuditDataset,
  ruleResults: Array<Pick<AuditRuleResult, 'ruleId' | 'exceptionCount' | 'financialExposureInr' | 'policyStatus'>>
): {
  incidents: CorrelatedRootCauseIncident[];
  certInClock: ForensicAnalyticsReport['certInClock'];
} {
  const byId = new Map(ruleResults.map((r) => [r.ruleId, r]));
  const incidents: CorrelatedRootCauseIncident[] = [];

  const maxResidencyIncident = dataset.residencyLogs.reduce(
    (best, r) =>
      r.openHighIncidentHoursUnreported > best.hours
        ? { hours: r.openHighIncidentHoursUnreported, service: r.serviceId }
        : best,
    { hours: 0, service: 'india-pa-cb-core-ledger' }
  );

  const certInClock: ForensicAnalyticsReport['certInClock'] = {
    slaHours: 6,
    maxOpenHours: maxResidencyIncident.hours,
    breached: maxResidencyIncident.hours > 6,
    affectedService: maxResidencyIncident.service,
  };

  // Incident 1: DEP-8842 (Self-approved fx-pricing-engine release) -> PAY-06 (+62 bps FX drift)
  const fxDeploy = dataset.changes.find((c) => c.service === 'fx-pricing-engine');
  const pay06 = byId.get('PAY-06');
  const itgc01 = byId.get('ITGC-01');
  if (
    fxDeploy &&
    pay06 &&
    itgc01 &&
    (itgc01.policyStatus === 'OPEN' || pay06.policyStatus === 'OPEN')
  ) {
    incidents.push({
      incidentId: 'INC-CAUSAL-01',
      title: `Self-Approved Deploy (${fxDeploy.deployId}) → Silent FX Rate Drift (+62 bps)`,
      severity: 'HIGH',
      itgcRuleId: 'ITGC-01',
      deployId: fxDeploy.deployId,
      service: fxDeploy.service,
      financialRuleId: 'PAY-06',
      directImpactInr: pay06.financialExposureInr,
      timelineSummary: `${fxDeploy.commitAuthor} self-approved ${fxDeploy.service} (${fxDeploy.deployId}); ${pay06.exceptionCount} cross-border quotes subsequently drifted > 25 bps.`,
      certInSlaBreached: false,
      unreportedIncidentHours: 0,
    });
  }

  // Incident 2: DEP-8843 (Unapproved eca-sweep-worker release) -> PAY-01 (Premature ECA Sweep)
  const ecaDeploy = dataset.changes.find((c) => c.service === 'eca-sweep-worker');
  const pay01 = byId.get('PAY-01');
  const itgc02 = byId.get('ITGC-02');
  if (
    ecaDeploy &&
    pay01 &&
    itgc02 &&
    (itgc02.policyStatus === 'OPEN' || pay01.policyStatus === 'OPEN')
  ) {
    incidents.push({
      incidentId: 'INC-CAUSAL-02',
      title: `Unapproved Backdated Release (${ecaDeploy.deployId}) → ECA Safeguarding Shortfall`,
      severity: 'HIGH',
      itgcRuleId: 'ITGC-02',
      deployId: ecaDeploy.deployId,
      service: ecaDeploy.service,
      financialRuleId: 'PAY-01',
      directImpactInr: pay01.financialExposureInr,
      timelineSummary: `${ecaDeploy.service} deployed without CAB ticket (commit after approval); premature ₹${dataset.escrow.prematureFeeSweepInr.toLocaleString('en-IN')} fee sweep contributed to ₹${pay01.financialExposureInr.toLocaleString('en-IN')} net ECA deficit.`,
      certInSlaBreached: certInClock.breached,
      unreportedIncidentHours: certInClock.maxOpenHours,
    });
  }

  return { incidents, certInClock };
}

/**
 * Execute all forensic statistical & causal tests in a single Web-Worker-safe pass.
 */
export function runForensicAnalytics(
  dataset: AuditDataset,
  ruleResults: Array<Pick<AuditRuleResult, 'ruleId' | 'exceptionCount' | 'financialExposureInr' | 'policyStatus'>>,
  entityGraphClusters: EntityGraphCluster[]
): ForensicAnalyticsReport {
  const benford = computeBenfordFirstDigit(dataset.transactions);
  const rsfOutliers = computeRelativeSizeFactor(dataset.transactions, 5.0);
  const fxModifiedZ = computeFxModifiedZScores(dataset.transactions);
  const thresholdBunching = computeThresholdBunching(dataset.transactions, PA_CB_CAP_INR);
  const { incidents, certInClock } = correlateItgcToFinancialIncidents(dataset, ruleResults);

  return {
    entityGraphClusters,
    benford,
    rsfOutliers,
    fxModifiedZ,
    thresholdBunching,
    correlatedIncidents: incidents,
    certInClock,
  };
}
