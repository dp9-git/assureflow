/**
 * RBI FETERS (Foreign Exchange Transactions Electronic Reporting System) Purpose Code Master List,
 * FEMA 1999, EDPMS (Export Data Processing & Monitoring System — Inward P-codes) &
 * IDPMS (Import Data Processing & Monitoring System — Outward S-codes).
 * Source: Reserve Bank of India (rbi.org.in) — Uniform Purpose Code Reporting for AD-I / PA-CB.
 */
export interface RbiPurposeCodeEntry {
  code: string;
  direction: 'INWARD' | 'OUTWARD';
  system: 'EDPMS' | 'IDPMS' | 'FETERS_INWARD' | 'FETERS_OUTWARD';
  group: string;
  description: string;
}

export const RBI_PURPOSE_CODES: readonly RbiPurposeCodeEntry[] = [
  // ================= INWARD REMITTANCES (P-CODES) =================
  // Exports (EDPMS / Merchandise)
  { code: 'P0101', direction: 'INWARD', system: 'EDPMS', group: 'Exports', description: 'Value of export bills negotiated / purchased / discounted etc. (covered under GR/PP/SOFTEX/EDF)' },
  { code: 'P0102', direction: 'INWARD', system: 'EDPMS', group: 'Exports', description: 'Realisation of export bills (in respect of goods) sent on collection (full invoice value)' },
  { code: 'P0103', direction: 'INWARD', system: 'EDPMS', group: 'Exports', description: 'Advance receipts against export contracts, which will be covered later by GR/PP/SOFTEX/EDF' },
  { code: 'P0104', direction: 'INWARD', system: 'EDPMS', group: 'Exports', description: 'Receipts against export of goods not covered by the GR/PP/SOFTEX/EDF system' },
  { code: 'P0105', direction: 'INWARD', system: 'EDPMS', group: 'Exports', description: 'Export bills (in respect of goods) sent on collection — partial invoice value' },
  { code: 'P0107', direction: 'INWARD', system: 'EDPMS', group: 'Exports', description: 'Realisation of NPD export bills (export of goods sent on collection)' },
  { code: 'P0108', direction: 'INWARD', system: 'EDPMS', group: 'Exports', description: 'Goods sold under merchanting / Receipt against export leg of merchanting trade' },
  { code: 'P0109', direction: 'INWARD', system: 'EDPMS', group: 'Exports', description: 'Export realisation on account of exports to Nepal / Bhutan' },

  // Transport & Travel Inward
  { code: 'P0201', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Transport', description: 'Receipts of surplus freight / passenger fare by Indian shipping companies operating abroad' },
  { code: 'P0202', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Transport', description: 'Purchases on account of operating expenses of Foreign Shipping companies operating in India' },
  { code: 'P0301', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Travel', description: 'Purchases towards travel (foreign tourists in India)' },
  { code: 'P0302', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Travel', description: 'Business travel receipts' },
  { code: 'P0601', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Insurance', description: 'Life Insurance premium receipts in India' },
  { code: 'P0701', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Financial Services', description: 'Financial intermediation except investment banking — Bank charges, collection charges' },
  { code: 'P0702', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Financial Services', description: 'Investment banking — brokerage, under writing commission etc.' },

  // Telecommunication, Computer & Information Services Inward (EDPMS / Services)
  { code: 'P0801', direction: 'INWARD', system: 'EDPMS', group: 'Computer & Info Services', description: 'Hardware consultancy / implementation' },
  { code: 'P0802', direction: 'INWARD', system: 'EDPMS', group: 'Computer & Info Services', description: 'Software implementation and consultancy (other than those covered in SOFTEX form)' },
  { code: 'P0803', direction: 'INWARD', system: 'EDPMS', group: 'Computer & Info Services', description: 'Data base, data processing charges' },
  { code: 'P0804', direction: 'INWARD', system: 'EDPMS', group: 'Computer & Info Services', description: 'Repair and maintenance of computer and software' },
  { code: 'P0805', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Computer & Info Services', description: 'News agency services' },
  { code: 'P0806', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Computer & Info Services', description: 'Other information services — Subscription to newspapers, periodicals' },
  { code: 'P0807', direction: 'INWARD', system: 'EDPMS', group: 'Computer & Info Services', description: 'Off-site software exports (SaaS, software development & IT exports)' },

  // Charges for use of Intellectual Property Inward
  { code: 'P0901', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Intellectual Property', description: 'Franchises services — patents, copyrights, trade marks etc.' },
  { code: 'P0902', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Intellectual Property', description: 'Payment for use, through licensing arrangements, of produced originals or prototypes' },

  // Other Business Services Inward
  { code: 'P1002', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Other Business Services', description: 'Trade related services — commission on exports / imports' },
  { code: 'P1003', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Other Business Services', description: 'Operational leasing services (other than financial leasing) without operating crew' },
  { code: 'P1004', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Other Business Services', description: 'Legal services' },
  { code: 'P1005', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Other Business Services', description: 'Accounting, auditing, book-keeping services' },
  { code: 'P1006', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Other Business Services', description: 'Business and management consultancy and public relations services' },
  { code: 'P1007', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Other Business Services', description: 'Advertising, trade fair, market research and public opinion polling service' },
  { code: 'P1008', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Other Business Services', description: 'Research & Development services' },
  { code: 'P1009', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Other Business Services', description: 'Architectural services' },
  { code: 'P1010', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Other Business Services', description: 'Agricultural services like protection against insects & disease' },
  { code: 'P1014', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Other Business Services', description: 'Engineering services' },
  { code: 'P1015', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Other Business Services', description: 'Tax consulting services' },
  { code: 'P1016', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Other Business Services', description: 'Market research and public opinion polling service' },
  { code: 'P1019', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Other Business Services', description: 'Technical testing and analysis services' },
  { code: 'P1020', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Other Business Services', description: 'Other technical services including scientific/space services' },

  // Personal, Cultural & Transfers Inward
  { code: 'P1101', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Personal & Cultural', description: 'Audio-visual and related services — Motion picture and videotape production' },
  { code: 'P1301', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Transfers', description: 'Inward remittance from Indian non-residents towards family maintenance and savings' },
  { code: 'P1302', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Transfers', description: 'Personal gifts and donations' },
  { code: 'P1303', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Transfers', description: 'Donations to religious and charitable institutions in India' },
  { code: 'P1304', direction: 'INWARD', system: 'FETERS_INWARD', group: 'Transfers', description: 'Grants and donations to governments and charitable institutions' },

  // ================= OUTWARD REMITTANCES (S-CODES) =================
  // Imports (IDPMS / Merchandise)
  { code: 'S0101', direction: 'OUTWARD', system: 'IDPMS', group: 'Imports', description: 'Advance payment against imports made to countries other than Nepal and Bhutan' },
  { code: 'S0102', direction: 'OUTWARD', system: 'IDPMS', group: 'Imports', description: 'Payment towards imports — settlement of invoice other than Nepal and Bhutan' },
  { code: 'S0103', direction: 'OUTWARD', system: 'IDPMS', group: 'Imports', description: 'Imports by diplomatic missions' },
  { code: 'S0104', direction: 'OUTWARD', system: 'IDPMS', group: 'Imports', description: 'Intermediary trade / Payment against import leg of merchanting trade' },
  { code: 'S0108', direction: 'OUTWARD', system: 'IDPMS', group: 'Imports', description: 'Goods acquired under merchanting / Payment against import leg' },
  { code: 'S0109', direction: 'OUTWARD', system: 'IDPMS', group: 'Imports', description: 'Payments made towards imports from Nepal and Bhutan' },

  // Transport, Travel, Financial Services Outward
  { code: 'S0201', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Transport', description: 'Payments for surplus freight/passenger fare by foreign shipping companies' },
  { code: 'S0301', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Travel', description: 'Business travel' },
  { code: 'S0303', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Travel', description: 'Travel for pilgrimage' },
  { code: 'S0304', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Travel', description: 'Travel for medical treatment' },
  { code: 'S0305', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Travel', description: 'Travel for education (including fees, hostel expenses etc.)' },
  { code: 'S0601', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Insurance', description: 'Life Insurance premium except term insurance' },
  { code: 'S0701', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Financial Services', description: 'Financial intermediation except investment banking — Bank charges, collection charges' },

  // Telecommunication, Computer & Information Services Outward
  { code: 'S0801', direction: 'OUTWARD', system: 'IDPMS', group: 'Computer & Info Services', description: 'Hardware consultancy / implementation' },
  { code: 'S0802', direction: 'OUTWARD', system: 'IDPMS', group: 'Computer & Info Services', description: 'Software consultancy / implementation (other than those covered in SOFTEX form)' },
  { code: 'S0803', direction: 'OUTWARD', system: 'IDPMS', group: 'Computer & Info Services', description: 'Data base, data processing charges' },
  { code: 'S0804', direction: 'OUTWARD', system: 'IDPMS', group: 'Computer & Info Services', description: 'Repair and maintenance of computer and software' },
  { code: 'S0805', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Computer & Info Services', description: 'News agency services' },
  { code: 'S0806', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Computer & Info Services', description: 'Other information services — Subscription to newspapers, periodicals' },
  { code: 'S0807', direction: 'OUTWARD', system: 'IDPMS', group: 'Computer & Info Services', description: 'Off-site software imports' },

  // Intellectual Property & Other Business Services Outward
  { code: 'S0901', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Intellectual Property', description: 'Franchises services — patents, copyrights, trade marks etc.' },
  { code: 'S0902', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Intellectual Property', description: 'Payment for use, through licensing arrangements, of produced originals/prototypes' },
  { code: 'S1002', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Other Business Services', description: 'Trade related services — commission on exports / imports' },
  { code: 'S1004', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Other Business Services', description: 'Legal services' },
  { code: 'S1005', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Other Business Services', description: 'Accounting, auditing, book-keeping services' },
  { code: 'S1006', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Other Business Services', description: 'Business and management consultancy and public relations services' },
  { code: 'S1007', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Other Business Services', description: 'Advertising, trade fair, market research and public opinion polling service' },
  { code: 'S1008', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Other Business Services', description: 'Research & Development services' },
  { code: 'S1014', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Other Business Services', description: 'Engineering services' },
  { code: 'S1015', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Other Business Services', description: 'Tax consulting services' },
  { code: 'S1019', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Other Business Services', description: 'Technical testing and analysis services' },
  { code: 'S1020', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Other Business Services', description: 'Other technical services including scientific/space services' },

  // Transfers & Personal Outward (LRS / Family Maintenance)
  { code: 'S1101', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Personal & Cultural', description: 'Audio-visual and related services — Motion picture & videotape production' },
  { code: 'S1301', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Transfers', description: 'Remittance for family maintenance and savings' },
  { code: 'S1302', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Transfers', description: 'Remittance towards personal gifts and donations' },
  { code: 'S1303', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Transfers', description: 'Remittance towards donations to religious and charitable institutions abroad' },
  { code: 'S1304', direction: 'OUTWARD', system: 'FETERS_OUTWARD', group: 'Transfers', description: 'Remittance towards grants and donations to other governments/charitable institutions' },
];

export const RBI_PURPOSE_CODE_MAP: ReadonlyMap<string, RbiPurposeCodeEntry> = new Map(
  RBI_PURPOSE_CODES.map((entry) => [entry.code, entry])
);

export interface PurposeCodeValidationResult {
  valid: boolean;
  reason?: string;
  entry?: RbiPurposeCodeEntry;
}

/**
 * Validate an RBI FETERS Purpose Code against the official Inward (P-codes / EDPMS)
 * vs Outward (S-codes / IDPMS) master table under FEMA 1999.
 */
export function validateRbiPurposeCode(
  code: string,
  direction: 'INWARD' | 'OUTWARD' = 'INWARD'
): PurposeCodeValidationResult {
  const normalized = (code ?? '').trim().toUpperCase();
  if (!normalized) {
    return {
      valid: false,
      reason: `Blank RBI FETERS Purpose Code on ${direction} remittance`,
    };
  }

  const entry = RBI_PURPOSE_CODE_MAP.get(normalized);
  if (!entry) {
    return {
      valid: false,
      reason: `Unmapped RBI Purpose Code "${normalized}" (not in FETERS/EDPMS/IDPMS master)`,
    };
  }

  if (entry.direction !== direction) {
    const expectedPrefix = direction === 'INWARD' ? 'P-code (EDPMS)' : 'S-code (IDPMS)';
    return {
      valid: false,
      reason: `Direction mismatch: ${entry.direction} code "${normalized}" (${entry.system}) used on ${direction} rail — expected ${expectedPrefix}`,
      entry,
    };
  }

  return { valid: true, entry };
}
