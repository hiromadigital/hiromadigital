-- Read-only staging reconciliation in PHP, grouped by verified purchase month.
WITH sales AS (
 SELECT date_trunc('month',greatest(c.paid_at,c.completed_at) AT TIME ZONE 'Asia/Manila')::date AS period,
   sum(e.amount) AS affiliate,sum(e.override_amount) AS sponsorship,sum(e.pool_amount) AS funded,
   sum(CASE WHEN e.unit_price=249 THEN 0 WHEN e.event_kind='sale' THEN e.quantity ELSE -e.quantity END) AS repeat_bottles
 FROM v3_affiliate_events e JOIN v3_preview_receipts c ON c.member_id=e.buyer_id AND c.request_id=e.request_id
 GROUP BY 1
), awards AS (
 SELECT period,sum(centavos) AS distributed FROM v3_pool_awards GROUP BY period
)
SELECT s.*,coalesce(a.distributed,0)/100.0 AS settled_php,
 s.funded-coalesce(a.distributed,0)/100.0 AS outstanding_php,
 CASE WHEN s.funded<>5*s.repeat_bottles OR s.sponsorship<>10*s.repeat_bottles OR c.fund_centavos<>s.funded*100 THEN 'MISMATCH'
 WHEN c.period IS NULL THEN 'OPEN'
 WHEN c.shares=0 THEN 'HELD'
 WHEN coalesce(a.distributed,0)<>c.fund_centavos THEN 'MISMATCH' ELSE 'RECONCILED' END AS status
FROM sales s LEFT JOIN v3_pool_closes c USING(period) LEFT JOIN awards a USING(period)
ORDER BY s.period DESC;
