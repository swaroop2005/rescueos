-- Sandboxes issue independent credentials and shipment IDs. Preserve the
-- historical data, but never treat an unlabelled key as valid on a new host.
begin;
set local lock_timeout = '5s';
alter table rescue.tenants add column tms_origin text;
create unique index one_demo_per_origin on rescue.tenants (coalesce(tms_origin, 'legacy'))
  where kind='demo';
drop index rescue.one_demo;
commit;
