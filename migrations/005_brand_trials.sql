-- A brand test owns exactly one synthetic shipment. The fingerprint binds
-- the tracking number to the sandbox key without storing that key here.
begin;
set local lock_timeout = '5s';
alter table rescue.tenants
  drop constraint tenants_kind_check,
  add constraint tenants_kind_check check (kind in ('eval','demo','trial')),
  add column trial_shipment text,
  add constraint trial_scope check (
    (kind = 'trial' and credential is null and tms_origin is not null)
    or (kind <> 'trial' and trial_shipment is null)
  );
create unique index one_trial_per_shipment on rescue.tenants(trial_shipment)
  where trial_shipment is not null;
create index trial_expiry on rescue.tenants(expires_at) where kind='trial';
commit;
