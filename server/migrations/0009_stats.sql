-- klnda-spec.md §5.9. Back-office and pro-space aggregates.
CREATE MATERIALIZED VIEW daily_metrics AS
SELECT date_trunc('day', a.starts_at AT TIME ZONE 'Africa/Douala')::date AS day,
       a.business_id,
       count(*) FILTER (WHERE a.status IN ('CONFIRME','TERMINE'))       AS booked,
       count(*) FILTER (WHERE a.status = 'NO_SHOW')                     AS no_shows,
       count(*) FILTER (WHERE a.status = 'ANNULE')                      AS cancelled,
       sum(a.duration_minutes) FILTER (WHERE a.status IN ('CONFIRME','TERMINE')) AS booked_minutes
FROM appointments a GROUP BY 1,2;
CREATE UNIQUE INDEX daily_metrics_pk ON daily_metrics (day, business_id);
