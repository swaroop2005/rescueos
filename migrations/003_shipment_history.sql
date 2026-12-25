-- One live conversation per shipment, including when a later scan arrives
-- while consent or a human decision is outstanding. Preserve extra reports
-- without opening a second chat or ever linking across shipment boundaries.
begin;
create index shipment_history on rescue.conversations(tenant,awb,opened_at desc);
alter table rescue.conversations add unique (tenant,id,awb);
create table rescue.related_reports (
  tenant text not null,
  external_id text not null,
  awb text not null,
  conversation uuid not null,
  requires_review boolean not null,
  primary key (tenant,external_id),
  foreign key (tenant,external_id,awb) references rescue.ndr_events(tenant,external_id,awb) on delete cascade,
  foreign key (tenant,conversation,awb) references rescue.conversations(tenant,id,awb) on delete cascade
);
create index related_by_case on rescue.related_reports(tenant,conversation) where requires_review;
grant select,insert on rescue.related_reports to rescue_runtime;
commit;
