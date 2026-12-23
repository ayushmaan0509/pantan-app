-- QR batches get a reversible On/Off switch (ADR-0014 §7). Part of the QR module (ADR-0006): with
-- 20261128000004_qr.sql, 20261129000012_admin_qr.sql and 20261201000015_box_qr.sql, the only code
-- that issues, checks, uses or counts codes.
--
-- Off is the old void (voided_at set): qr.check refuses the batch's product and box codes with
-- INVALID (meta.reason VOID), and they stop counting as issued. On clears voided_at, so they scan
-- again. Codes already scanned stay scanned: qr.used is never touched. qr.void_batch stays, as Off.

-- Turns a batch on or off; doing either twice is harmless. Returns qr.batch_json.
create function qr.set_batch_active(p_batch_id text, p_active boolean) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_id text := upper(trim(coalesce(p_batch_id, '')));
begin
  if p_active is null then
    perform app.fail('VALIDATION', 'On or off?', '{"field":"active"}');
  end if;
  update qr.batches
  set voided_at = case when p_active then null else coalesce(voided_at, app.clock()) end
  where id = v_id;
  if not found then
    perform app.fail('NOT_FOUND', 'Batch not found.');
  end if;
  return qr.batch_json(v_id);
end $$;

-- Like everything in the qr schema: not callable by the API roles.
revoke all on all functions in schema qr from public, anon, authenticated;
