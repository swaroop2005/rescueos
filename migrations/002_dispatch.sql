begin;

create table rescue.scheduler (
 name text primary key,
 lease_until timestamptz,
 ticked_at timestamptz,
 succeeded_at timestamptz,
 note text
);
grant select,insert,update on rescue.scheduler to rescue_runtime;
create index stale_turns on rescue.conversations(lease_until) where processing is not null;
create index case_access on rescue.conversations(tenant,private_to);
create index active_queue on rescue.conversations(tenant,replied_at,phase);
create index messages_by_conversation on rescue.messages(conversation,id);
create index tenant_failure_time on rescue.ndr_events(tenant,failed_at);
create index all_actions on rescue.actions(tenant,status,kind);
commit;
