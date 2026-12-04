import { RuleId } from './types';

/**
 * Exact Production Warehouse SQL / DuckDB queries for all 12 AssureFlow audit rules.
 * Designed for Snowflake / BigQuery / DuckDB on 100M+ row payment & ITGC tables.
 */
export const PRODUCTION_SQL_CATALOG: Record<RuleId, string> = {
  'PAY-01': `-- PAY-01: RBI PA-CB Export Collection Account (ECA) Safeguarding Check
SELECT
  snapshot_date,
  ad_bank_name,
  eca_bank_balance_inr,
  unsettled_merchant_liability_inr,
  (unsettled_merchant_liability_inr - eca_bank_balance_inr) AS safeguarding_deficit_inr,
  premature_fee_sweep_inr,
  interest_credited_inr
FROM treasury.pa_cb_eca_daily_snapshots
WHERE eca_bank_balance_inr < unsettled_merchant_liability_inr
   OR premature_fee_sweep_inr > 0
   OR interest_credited_inr > 0;`,

  'PAY-02': `-- PAY-02: 3-Way Cross-Border Rail Reconciliation (Ledger vs FX vs Partner Bank)
SELECT
  txn_id,
  ledger_amount_inr,
  fx_engine_amount_inr,
  partner_bank_payout_inr,
  GREATEST(
    ABS(ledger_amount_inr - fx_engine_amount_inr),
    ABS(fx_engine_amount_inr - partner_bank_payout_inr)
  ) AS max_break_inr
FROM payments.cross_border_txns
WHERE ABS(ledger_amount_inr - fx_engine_amount_inr) > 1.00
   OR ABS(fx_engine_amount_inr - partner_bank_payout_inr) > 1.00;`,

  'PAY-03': `-- PAY-03: RBI PA-CB ₹25 Lakh Per-Transaction Cap Breach
SELECT txn_id, sender_id, beneficiary_id, ledger_amount_inr, rail_type
FROM payments.cross_border_txns
WHERE rail_type = 'PA_CB'
  AND ledger_amount_inr > 2500000;`,

  'PAY-04': `-- PAY-04: FEMA / EDPMS Valid RBI Purpose Code Check
SELECT txn_id, sender_id, ledger_amount_inr, purpose_code
FROM payments.cross_border_txns
WHERE purpose_code IS NULL
   OR purpose_code NOT IN ('P0802', 'P0803', 'P1004', 'P1007', 'P1014', 'P0102');`,

  'PAY-05': `-- PAY-05: Structuring / Split-Payment Velocity (> ₹25L in 15-min window)
WITH rolling AS (
  SELECT
    txn_id, sender_id, beneficiary_id, txn_ts, ledger_amount_inr,
    COUNT(*) OVER (
      PARTITION BY sender_id, beneficiary_id
      ORDER BY txn_ts
      RANGE BETWEEN INTERVAL '15 minutes' PRECEDING AND CURRENT ROW
    ) AS txns_in_15m,
    SUM(ledger_amount_inr) OVER (
      PARTITION BY sender_id, beneficiary_id
      ORDER BY txn_ts
      RANGE BETWEEN INTERVAL '15 minutes' PRECEDING AND CURRENT ROW
    ) AS sum_inr_in_15m
  FROM payments.cross_border_txns
  WHERE rail_type = 'PA_CB' AND ledger_amount_inr <= 2500000
)
SELECT * FROM rolling
WHERE txns_in_15m >= 3 AND sum_inr_in_15m > 2500000;`,

  'PAY-06': `-- PAY-06: Silent FX Rate Slippage (> 25 bps off Mid-Market)
SELECT
  txn_id, source_currency, applied_fx_rate, mid_market_fx_rate,
  ROUND(ABS(applied_fx_rate - mid_market_fx_rate) / mid_market_fx_rate * 10000, 2) AS slippage_bps
FROM payments.cross_border_txns
WHERE ABS(applied_fx_rate - mid_market_fx_rate) / mid_market_fx_rate * 10000 > 25;`,

  'AML-01': `-- AML-01: OFAC/UN/FIU-IND Sanctions Hit or High-Risk Corridor Without EDD
SELECT txn_id, sender_id, source_country, ledger_amount_inr, sanctions_hit, edd_approved
FROM payments.cross_border_txns
WHERE sanctions_hit = TRUE
   OR (high_risk_corridor = TRUE AND edd_approved = FALSE);`,

  'AML-02': `-- AML-02: Dormant Account (>180d) High-Value Exact Round-Figure Wire (FIU-IND STR)
SELECT txn_id, beneficiary_id, account_dormant_days, ledger_amount_inr
FROM payments.cross_border_txns
WHERE account_dormant_days > 180
  AND ledger_amount_inr >= 1000000
  AND MOD(CAST(ledger_amount_inr AS BIGINT), 100000) = 0;`,

  'ITGC-01': `-- ITGC-01: CI/CD Segregation of Duties (Commit Author == Prod Deploy Approver)
SELECT deploy_id, service_name, commit_author, prod_deploy_approver
FROM secops.prod_deployments
WHERE LOWER(commit_author) = LOWER(prod_deploy_approver);`,

  'ITGC-02': `-- ITGC-02: Unapproved or Backdated Production Release
SELECT deploy_id, service_name, change_ticket_id, commit_ts, approval_ts
FROM secops.prod_deployments
WHERE change_ticket_id IS NULL
   OR TRIM(change_ticket_id) = ''
   OR commit_ts > approval_ts;`,

  'ITGC-03': `-- ITGC-03: Dormant Privileged Access (>90d) or Finance Ops Prod DB Write
SELECT user_id, role_name, department, days_inactive, has_prod_db_write
FROM iam.privileged_access_snapshot
WHERE status = 'ACTIVE'
  AND (
    (has_prod_db_write = TRUE AND days_inactive > 90)
    OR (department = 'Finance Ops' AND has_prod_db_write = TRUE)
  );`,

  'ITGC-04': `-- ITGC-04: RBI Data Localisation (2017-18/153) & 6-Hr Cyber Incident SLA (DPSS/2026-27/475)
SELECT service_id, data_type, primary_region, india_mirror_active, open_high_incident_hours
FROM cloud.data_residency_posture
WHERE (primary_region NOT LIKE 'ap-south-%' AND india_mirror_active = FALSE)
   OR open_high_incident_hours > 6;`,
};
