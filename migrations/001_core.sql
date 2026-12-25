-- Run as the database owner after creating a restricted LOGIN role rescue_runtime.
-- A private schema keeps the tables out of the public Supabase Data API.
begin;
create schema rescue;
revoke all on schema rescue from public;
grant usage on schema rescue to rescue_runtime;
set local search_path = rescue, pg_catalog;

create table tenants (
  id text primary key,
  kind text not null check (kind in ('eval','demo')),
  credential text, expires_at timestamptz,
  created_at timestamptz not null default now(),
  next_page int not null default 1,
  last_page int, last_sync timestamptz,
  check (kind = 'demo' or expires_at is not null)
);
create unique index one_demo on tenants(kind) where kind='demo';

create table operators (
  tenant text references tenants on delete cascade,
  id text not null,
  role text not null check (role in ('guest','admin')),
  created_at timestamptz not null default now(),
  primary key(tenant,id)
);
create table brand_policies (
  tenant text references tenants on delete cascade,
  brand text not null, version int not null default 1,
  policy jsonb not null, updated_at timestamptz not null default now(),
  primary key(tenant,brand)
);

create table shipments (
  tenant text references tenants on delete cascade,
  awb text not null, brand text not null,
  contact text not null, -- keyed digest only
  city text not null, payment_mode text not null, amount_paise bigint not null,
  status text not null default 'NDR',
  updated_at timestamptz not null default now(),
  primary key (tenant,awb)
);
create index by_contact on shipments(tenant,contact);
create index by_brand on shipments(tenant,brand);
create table ndr_events (
  tenant text not null, external_id text not null, awb text not null,
  reason text not null, remark text not null, attempt int not null,
  failed_at timestamptz not null, ingested_at timestamptz not null default now(),
  primary key(tenant,external_id), unique(tenant,external_id,awb),
  foreign key(tenant,awb) references shipments on delete cascade
);
create index by_reason on ndr_events(tenant,reason,attempt);

create table conversations (
  tenant text not null, id uuid not null default gen_random_uuid(),
  ndr text not null, awb text not null,
  lang text not null, phase text not null check(phase in ('waiting','active','review','syncing','human','resolved','closed','opted_out')),
  owner text, private_to text,  -- a guest's interactive demo cases are private
  state text not null, -- authenticated ciphertext of the conversation state
  version int not null default 1,
  processing uuid, lease_until timestamptz,
  outcome text, last_touch timestamptz not null default now(),
  opened_at timestamptz not null default now(),
  replied_at timestamptz, resolved_at timestamptz, reminder_at timestamptz, due_at timestamptz,
  primary key(tenant,id), unique(id), unique(tenant,ndr),
  foreign key(tenant,ndr,awb) references ndr_events(tenant,external_id,awb) on delete cascade,
  foreign key(tenant,owner) references operators(tenant,id)
);
create unique index one_active on conversations(tenant,awb)
  where phase not in ('closed','resolved','opted_out');
create index inbox on conversations(tenant,phase,last_touch desc);
create index due on conversations(due_at) where due_at is not null;
create index recent on conversations(tenant,last_touch desc);

create table messages (
  tenant text not null, conversation uuid not null,
  id bigint generated always as identity, sender text not null check(sender in ('customer','agent','operator','system')),
  body text not null, source_id text, sent_at timestamptz not null default clock_timestamp(),
  primary key(tenant,conversation,id), unique(tenant,conversation,source_id),
  foreign key(tenant,conversation) references conversations on delete cascade
);

create table actions (
  tenant text not null, conversation uuid not null,
  id uuid not null default gen_random_uuid(), kind text not null
    check (kind in ('reattempt','address','payment-mode','rto','opt-out')),
  proposal_version int not null, approved_message bigint not null,
  payload text not null, -- authenticated ciphertext. id is the Idempotency-Key
  status text not null default 'pending' check(status in ('pending','sending','verified','blocked','cancelled')),
  attempts int not null default 0, lease_until timestamptz, lease_id uuid,
  next_try timestamptz not null default now(), created_at timestamptz not null default now(),
  verified_at timestamptz, evidence jsonb, error_code text,
  primary key(tenant,conversation,id),
  unique(id), unique(tenant,conversation,proposal_version,kind),
  foreign key(tenant,conversation,approved_message) references messages on delete cascade
);
create index reconcile on actions(next_try) where status in ('pending','sending');
create table timeline_events (
  tenant text not null, conversation uuid not null,
  id bigint generated always as identity, actor text not null, label text not null,
  detail text not null default '', at timestamptz not null default clock_timestamp(),
  primary key(tenant,conversation,id),
  foreign key(tenant,conversation) references conversations on delete cascade
);
create table opt_outs (
  tenant text not null, contact text not null,
  conversation uuid not null, at timestamptz not null default now(), synced_at timestamptz,
  primary key(tenant,contact),
  foreign key(tenant,conversation) references conversations on delete cascade
);
create table chat_access_tokens (
  tenant text not null, conversation uuid not null,
  digest text primary key, expires_at timestamptz not null,
  redeemed_at timestamptz,
  foreign key(tenant,conversation) references conversations on delete cascade
);
create index chat_expiry on chat_access_tokens(expires_at);

create table ai_usage (
  tenant text not null, conversation uuid not null, id bigint generated always as identity,
  model text not null, input_tokens int not null, output_tokens int not null, latency_ms int not null,
  estimated_inr numeric(14,8) not null, at timestamptz not null default now(),
  primary key(tenant,conversation,id),
  foreign key(tenant,conversation) references conversations on delete cascade
);
create table evaluation_runs (
  tenant text references tenants on delete cascade, id text not null,
  mode text not null, revision text not null, at timestamptz not null default now(),
  summary jsonb not null, primary key(tenant,id)
);
create table evaluation_results (
  tenant text not null, run text not null, scenario text not null,
  result jsonb not null, primary key(tenant,run,scenario),
  foreign key(tenant,run) references evaluation_runs on delete cascade
);

-- One rolling window per credential across all executions. No calls to TMS in SQL.
create table request_windows (
  bucket text primary key,
  hits timestamptz[] not null default '{}',
  blocked_until timestamptz not null default '-infinity',
  touched timestamptz not null default now()
);
create function reserve(bucket_id text, ceiling int, pause_ms int default 0)
returns int language plpgsql set search_path=rescue,pg_catalog as $$
declare
  calls timestamptz[];
  blocked timestamptz;
  tick timestamptz;
begin
  insert into request_windows(bucket) values (bucket_id) on conflict do nothing;
  select hits, blocked_until into calls,blocked from request_windows where bucket=bucket_id for update;
  tick := clock_timestamp();
  calls := array(select t from unnest(calls) t where t>tick-interval '60 seconds' order by t);
  if pause_ms>0 then
    blocked:=greatest(blocked,tick + pause_ms * interval '1 millisecond');
    update request_windows set blocked_until=blocked,touched=tick where bucket=bucket_id;
  end if;
  if cardinality(calls)>=ceiling then blocked:=greatest(blocked,calls[cardinality(calls)-ceiling+1]+interval '60 seconds'); end if;
  if blocked>tick then return ceil(extract(epoch from (blocked-tick))*1000)::int; end if;
  update request_windows set hits=array_append(calls,tick),touched=tick where bucket=bucket_id;
  return 0;
end $$;

revoke all on all tables in schema rescue from public;
revoke execute on all functions in schema rescue from public;
grant select, insert, update, delete on all tables in schema rescue to rescue_runtime;
grant usage,select on all sequences in schema rescue to rescue_runtime;
grant execute on function reserve(text,int,int) to rescue_runtime;
revoke update, delete on timeline_events,messages,ai_usage from rescue_runtime;
revoke update on actions from rescue_runtime;
grant update(status,attempts,lease_until,lease_id,next_try,verified_at,evidence,error_code) on actions to rescue_runtime;
commit;
