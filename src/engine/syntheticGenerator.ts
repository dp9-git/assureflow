import {
  AuditDataset,
  DatasetScale,
  DataResidencyRecord,
  EscrowSnapshot,
  ItgcChangeRecord,
  PaymentTxn,
  PrivilegedAccessRecord,
  RemediationState,
} from './types';

const VALID_PURPOSES = ['P0802', 'P0803', 'P0807', 'P1004', 'P1006', 'P1007', 'P1014', 'P0102'];
const CURRENCIES: Array<{ code: PaymentTxn['sourceCurrency']; rate: number; country: string }> = [
  { code: 'USD', rate: 84.5, country: 'US' },
  { code: 'GBP', rate: 107.2, country: 'GB' },
  { code: 'EUR', rate: 91.4, country: 'DE' },
  { code: 'SGD', rate: 63.2, country: 'SG' },
];

/** Deterministic fast PRNG (Mulberry32) so 50K rows generate reproducibly in ~15ms */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generate a realistic, repeatable synthetic cross-border payment + ITGC dataset
 * scaled to 1,000 / 10,000 / 50,000 rows, with deliberate anomalies that disappear
 * cleanly when the corresponding RemediationState patch is enabled.
 */
export function generateSyntheticDataset(
  scale: DatasetScale,
  remediated: RemediationState = {}
): AuditDataset {
  const rand = mulberry32(20261130 + scale);
  const baseTs = Date.UTC(2026, 10, 29, 9, 0, 0);
  const transactions: PaymentTxn[] = new Array(scale);

  for (let i = 0; i < scale; i += 1) {
    const cur = CURRENCIES[i % CURRENCIES.length];
    // Log-uniform distribution across exactly 2 decades (₹20,000 to ₹2,000,000)
    // obeys Benford's Law naturally by mathematical theorem (MAD <= 0.012 when clean)
    const amountInr = Math.round(Math.pow(10, 4.30103 + rand() * 2.0));
    // Avoid accidental exact ₹1L multiples on normal rows
    const cleanAmount = amountInr % 100_000 === 0 ? amountInr + 1250 : amountInr;
    const slightSpread = 1 + (rand() - 0.5) * 0.002; // <= 10 bps normal
    const senderSlot = 1000 + (i % 4500);
    const benSlot = 5000 + (i % 3750);

    transactions[i] = {
      txnId: `TXN-${String(i + 1).padStart(6, '0')}`,
      timestampMs: baseTs + i * 1800,
      senderId: `SND-${senderSlot}`,
      beneficiaryId: `BEN-${benSlot}`,
      senderPan: `AAAC${String.fromCharCode(65 + (senderSlot % 26))}${String(1000 + senderSlot).slice(-4)}${String.fromCharCode(65 + ((senderSlot * 3) % 26))}`,
      iecCode: `0512${String(100000 + senderSlot).slice(-6)}`,
      deviceFingerprint: `DEV-FP-${String(senderSlot).padStart(4, '0')}`,
      beneficiaryIban: `${cur.country}29BANK${String(benSlot).padStart(8, '0')}`,
      sourceCurrency: cur.code,
      sourceCountry: cur.country,
      direction: 'INWARD',
      ledgerAmountInr: cleanAmount,
      fxEngineAmountInr: cleanAmount,
      partnerBankPayoutInr: cleanAmount,
      appliedFxRate: Number((cur.rate * slightSpread).toFixed(4)),
      midMarketFxRate: cur.rate,
      purposeCode: VALID_PURPOSES[i % VALID_PURPOSES.length],
      railType: 'PA_CB',
      settlementHours: 4 + Math.floor(rand() * 14),
      sanctionsHit: false,
      highRiskCorridor: false,
      eddApproved: true,
      accountDormantDays: Math.floor(rand() * 45),
    };
  }

  // Inject realistic control anomalies proportional to scale (removed when remediated[ruleId] is true)
  const factor = scale === 50000 ? 3 : scale === 10000 ? 2 : 1;

  // PAY-02: 3-Way Rail Recon Breaks
  if (!remediated['PAY-02']) {
    for (let k = 0; k < 4 * factor; k += 1) {
      const idx = 10 + k * 37;
      if (transactions[idx]) {
        transactions[idx].partnerBankPayoutInr -= 14_500 + k * 2100;
      }
    }
  }

  // PAY-03: PA-CB ₹25 Lakh Per-Tx Cap Breaches
  if (!remediated['PAY-03']) {
    for (let k = 0; k < 2 * factor; k += 1) {
      const idx = 25 + k * 41;
      if (transactions[idx]) {
        const breachAmt = 2_680_000 + k * 190_000;
        transactions[idx].ledgerAmountInr = breachAmt;
        transactions[idx].fxEngineAmountInr = breachAmt;
        transactions[idx].partnerBankPayoutInr = breachAmt;
      }
    }
  }

  // PAY-04: Missing / Invalid / Direction-Mismatched FEMA Purpose Codes
  if (!remediated['PAY-04']) {
    for (let k = 0; k < 5 * factor; k += 1) {
      const idx = 40 + k * 29;
      if (transactions[idx]) {
        if (k % 3 === 0) {
          transactions[idx].purposeCode = '';
        } else if (k % 3 === 1) {
          transactions[idx].purposeCode = 'S0802'; // Outward IDPMS code used wrongly on INWARD export
        } else {
          transactions[idx].purposeCode = 'INVALID_99';
        }
      }
    }
  }

  // PAY-05: Multi-Hop Entity-Graph Structuring + Threshold-Bunching / Benford Distortion Burst
  if (!remediated['PAY-05']) {
    const clusterTs = baseTs + 3_600_000;
    for (let c = 0; c < factor; c += 1) {
      const baseIdx = 120 + c * 150;
      const sharedPan = `MULEP99${c}1Z`;
      const sharedIec = `05998800${c}1`;
      const sharedDevice = `DEV-MULE-RING-${c + 1}`;
      const sharedIban = `AE0703312345678901234${c}9`;
      for (let j = 0; j < 3; j += 1) {
        const tx = transactions[baseIdx + j];
        if (tx) {
          // Distinct senderId & beneficiaryId on every leg -> invisible to naive pair rules, caught by Union-Find Entity-Graph!
          tx.senderId = `SND-MULE-${c + 1}${String.fromCharCode(65 + j)}`;
          tx.beneficiaryId = `BEN-MULE-${c + 1}${String.fromCharCode(65 + (j % 2))}`;
          tx.senderPan = sharedPan;
          tx.iecCode = sharedIec;
          tx.deviceFingerprint = sharedDevice;
          tx.beneficiaryIban = sharedIban;
          tx.timestampMs = clusterTs + c * 7_200_000 + j * 180_000; // 3 mins apart
          tx.ledgerAmountInr = 920_000;
          tx.fxEngineAmountInr = 920_000;
          tx.partnerBankPayoutInr = 920_000;
        }
      }
    }

    // Threshold-hugging (₹22.5L–₹24.95L) + Split-invoice (₹9.1L–₹9.4L) burst starting at index 700
    // (safe from PAY-02..06 / AML indices) so Benford MAD & Threshold Bunching trigger authentically
    const burstCount = Math.round(scale * 0.08);
    for (let m = 0; m < burstCount; m += 1) {
      const idx = 700 + m;
      const tx = transactions[idx];
      if (!tx) break;
      const amt = m % 2 === 0 ? 2_320_000 + ((m * 1733) % 165_000) : 912_000 + ((m * 911) % 72_000);
      tx.senderId = `SND-BUNCH-${m}`;
      tx.beneficiaryId = `BEN-BUNCH-${m}`;
      tx.senderPan = `BNCHP${String(10000 + m).slice(-4)}K`;
      tx.iecCode = `0911${String(100000 + m).slice(-6)}`;
      tx.deviceFingerprint = `DEV-BUNCH-${m}`;
      tx.beneficiaryIban = `GB99BUNCH${String(m).padStart(8, '0')}`;
      tx.ledgerAmountInr = amt;
      tx.fxEngineAmountInr = amt;
      tx.partnerBankPayoutInr = amt;
    }
  }

  // PAY-06: Silent FX Slippage > 25 bps
  if (!remediated['PAY-06']) {
    for (let k = 0; k < 4 * factor; k += 1) {
      const idx = 75 + k * 53;
      if (transactions[idx]) {
        transactions[idx].appliedFxRate = Number(
          (transactions[idx].midMarketFxRate * 1.0062).toFixed(4)
        ); // +62 bps drift
      }
    }
  }

  // AML-01: Sanctions Hit / High-Risk Corridor Without EDD
  if (!remediated['AML-01']) {
    for (let k = 0; k < 2 * factor; k += 1) {
      const idx = 90 + k * 61;
      if (transactions[idx]) {
        transactions[idx].sanctionsHit = k === 0;
        transactions[idx].highRiskCorridor = true;
        transactions[idx].sourceCountry = k === 0 ? 'KP-SHELL' : 'FATF-GREY';
        transactions[idx].eddApproved = false;
      }
    }
  }

  // AML-02: Dormant Account (>180d) High-Value Exact Round-Figure Wire (>= ₹10L) + BEC RSF Outlier
  if (!remediated['AML-02']) {
    for (let k = 0; k < 3 * factor; k += 1) {
      const idx = 105 + k * 47;
      if (transactions[idx]) {
        transactions[idx].accountDormantDays = 215 + k * 14;
        const roundAmt = 1_500_000 + k * 200_000;
        transactions[idx].ledgerAmountInr = roundAmt;
        transactions[idx].fxEngineAmountInr = roundAmt;
        transactions[idx].partnerBankPayoutInr = roundAmt;
      }
    }

    // Inject 2 BEC / Relative Size Factor (RSF >= 8x) outliers on normally small senders
    const rsfSenders = ['SND-RSF-01', 'SND-RSF-02'];
    for (let s = 0; s < rsfSenders.length; s += 1) {
      const basePos = 210 + s * 10;
      for (let leg = 0; leg < 4; leg += 1) {
        const tx = transactions[basePos + leg];
        if (!tx) continue;
        tx.senderId = rsfSenders[s];
        tx.senderPan = `RSFPN${1001 + s}M`;
        const amt = leg === 3 ? 1_950_000 : 125_000 + leg * 15_000;
        tx.ledgerAmountInr = amt;
        tx.fxEngineAmountInr = amt;
        tx.partnerBankPayoutInr = amt;
      }
    }
  }

  // PAY-01: ECA / Escrow Safeguarding Snapshot
  const escrow: EscrowSnapshot = remediated['PAY-01']
    ? {
        date: '2026-11-29',
        adBankName: 'HDFC Bank — AD-I Export Collection Account (ECA)',
        ecaBankBalanceInr: 142_500_000,
        unsettledMerchantLiabilityInr: 142_500_000,
        prematureFeeSweepInr: 0,
        interestCreditedInr: 0,
      }
    : {
        date: '2026-11-29',
        adBankName: 'HDFC Bank — AD-I Export Collection Account (ECA)',
        ecaBankBalanceInr: 139_700_000,
        unsettledMerchantLiabilityInr: 142_500_000, // ₹28L safeguarding deficit
        prematureFeeSweepInr: 850_000,
        interestCreditedInr: 0,
      };

  // ITGC-01 & ITGC-02: Production CI/CD Change Logs
  const changes: ItgcChangeRecord[] = [
    {
      deployId: 'DEP-8841',
      service: 'payout-routing-service',
      commitAuthor: 'dev.arjun@company.io',
      prodDeployApprover: 'lead.priya@company.io',
      changeTicketId: 'CHG-44102',
      commitTimestampMs: baseTs - 7_200_000,
      approvalTimestampMs: baseTs - 3_600_000,
    },
    {
      deployId: 'DEP-8842',
      service: 'fx-pricing-engine',
      commitAuthor: 'dev.rohit@company.io',
      prodDeployApprover: remediated['ITGC-01'] ? 'lead.ananya@company.io' : 'dev.rohit@company.io',
      changeTicketId: 'CHG-44108',
      commitTimestampMs: baseTs - 5_400_000,
      approvalTimestampMs: baseTs - 1_800_000,
    },
    {
      deployId: 'DEP-8843',
      service: 'eca-sweep-worker',
      commitAuthor: 'dev.kavya@company.io',
      prodDeployApprover: 'lead.priya@company.io',
      changeTicketId: remediated['ITGC-02'] ? 'CHG-44115' : null,
      commitTimestampMs: baseTs - 1_200_000,
      approvalTimestampMs: remediated['ITGC-02'] ? baseTs - 600_000 : baseTs - 3_000_000,
    },
  ];

  // ITGC-03: Privileged Access & Prod DB Write Logs
  const accessLogs: PrivilegedAccessRecord[] = [
    {
      userId: 'sre.vikram',
      role: 'K8S_PROD_DEPLOYER',
      department: 'SRE',
      hasProdDbWrite: false,
      daysInactive: 4,
      status: 'ACTIVE',
    },
    {
      userId: 'dba.legacy_contractor',
      role: 'LEDGER_DB_SUPERUSER',
      department: 'DBA',
      hasProdDbWrite: true,
      daysInactive: 142,
      status: remediated['ITGC-03'] ? 'REVOKED' : 'ACTIVE',
    },
    {
      userId: 'finops.manual_adj',
      role: 'PAYOUT_DB_WRITER',
      department: 'Finance Ops',
      hasProdDbWrite: !remediated['ITGC-03'],
      daysInactive: 6,
      status: 'ACTIVE',
    },
  ];

  // ITGC-04: RBI Data Localisation & 6-Hour Cyber Incident Reporting Posture
  const residencyLogs: DataResidencyRecord[] = [
    {
      serviceId: 'india-pa-cb-core-ledger',
      dataType: 'Domestic Payment & Customer KYC Data',
      primaryRegion: 'ap-south-1 (Mumbai)',
      indiaMirrorActive: true,
      openHighIncidentHoursUnreported: 0,
    },
    {
      serviceId: 'india-settlement-analytics-replica',
      dataType: 'Payment Instructions & PAN/Bank Metadata',
      primaryRegion: remediated['ITGC-04'] ? 'ap-south-2 (Hyderabad)' : 'eu-west-1 (Ireland)',
      indiaMirrorActive: Boolean(remediated['ITGC-04']),
      openHighIncidentHoursUnreported: remediated['ITGC-04'] ? 0 : 9.5,
    },
  ];

  return { transactions, escrow, changes, accessLogs, residencyLogs };
}
