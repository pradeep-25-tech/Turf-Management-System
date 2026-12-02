-- ============================================================================
-- TurfGrid Free Cloud Schema for Supabase (PostgreSQL + RLS + Realtime)
-- Paste into Supabase Dashboard -> SQL Editor -> Run
-- ============================================================================

create extension if not exists pgcrypto;

create table if not exists public.turfs (
  id text primary key,
  owner_id uuid references auth.users(id),
  name text not null,
  sport text not null,
  category text,
  neighborhood text not null,
  city text not null,
  surface text not null,
  certification text,
  dimensions text not null,
  capacity text not null,
  default_players integer not null default 14,
  lighting_lux text not null,
  shock_absorption text,
  parking_bays text,
  base_rate integer not null,
  prime_rate integer not null,
  rating numeric(2,1) not null default 5.0,
  review_count integer not null default 1,
  status text not null default 'active',
  moderation_status text not null default 'approved' check (moderation_status in ('approved', 'suspended')),
  featured boolean not null default false,
  vip_eligible boolean not null default true,
  image text not null,
  gallery jsonb not null default '[]'::jsonb,
  address text default '',
  map_url text default '',
  price_overrides jsonb not null default '{}'::jsonb,
  is_archived boolean not null default false,
  amenities jsonb not null default '[]'::jsonb,
  rules jsonb not null default '[]'::jsonb
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  email text unique not null,
  phone text not null,
  role text not null default 'customer' check (role in ('customer', 'player', 'owner', 'admin')),
  vip_member boolean not null default false,
  favorite_sport text default 'Football',
  account_status text not null default 'active' check (account_status in ('active', 'suspended')),
  verification_status text not null default 'none' check (verification_status in ('none', 'pending', 'verified', 'rejected')),
  business_name text default '',
  business_city text default '',
  license_number text default '',
  created_at timestamptz not null default now()
);

create table if not exists public.bookings (
  id text primary key,
  user_id uuid references auth.users(id),
  series_id text,
  series_index integer,
  series_total integer,
  turf_id text not null references public.turfs(id),
  turf_name text not null,
  sport text not null,
  booking_date date not null,
  hours jsonb not null,
  player_name text not null,
  player_phone text not null,
  addon_ids jsonb not null default '[]'::jsonb,
  promo_code text default '',
  vip_member boolean not null default false,
  payment_method text not null,
  payment_mode text not null,
  payment_order_id text,
  payment_txn_id text,
  grand_total integer not null,
  payable_now integer not null,
  balance_at_venue integer not null,
  status text not null default 'confirmed',
  checked_in boolean not null default false,
  checkin_pin text not null,
  custom_tag text default '',
  gate_payment_method text default '',
  platform_fee integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.reviews (
  id text primary key,
  turf_id text not null references public.turfs(id) on delete cascade,
  user_id uuid references auth.users(id),
  author text not null,
  rating integer not null check (rating between 1 and 5),
  comment text not null,
  owner_reply text default '',
  owner_reply_at timestamptz,
  date date not null default current_date
);

create table if not exists public.promo_codes (
  code text primary key,
  promo_type text not null default 'percent',
  value integer not null,
  max_discount integer not null,
  min_subtotal integer not null default 0,
  label text default '',
  active boolean not null default true,
  expires_at timestamptz,
  usage_limit integer not null default 0,
  used_count integer not null default 0
);

create table if not exists public.audit_logs (
  id text primary key,
  actor_id text not null,
  actor_email text not null,
  action text not null,
  target_type text not null,
  target_id text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.support_tickets (
  id text primary key,
  user_id text not null,
  booking_id text default '',
  turf_id text default '',
  subject text not null,
  message text not null,
  status text not null default 'open',
  admin_note text default '',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

-- ACID Composite Primary Key prevents concurrent double-bookings
create table if not exists public.booking_slots (
  turf_id text not null references public.turfs(id),
  slot_date date not null,
  slot_hour integer not null,
  booking_id text not null references public.bookings(id) on delete cascade,
  primary key (turf_id, slot_date, slot_hour)
);

create table if not exists public.blocked_slots (
  turf_id text not null references public.turfs(id),
  slot_date date not null,
  slot_hour integer not null,
  reason text not null,
  primary key (turf_id, slot_date, slot_hour)
);

create table if not exists public.slot_waitlist (
  id uuid primary key default gen_random_uuid(),
  turf_id text not null references public.turfs(id),
  slot_date date not null,
  slot_hour integer not null,
  user_id uuid not null references auth.users(id),
  status text not null default 'waiting',
  created_at timestamptz not null default now(),
  unique (turf_id, slot_date, slot_hour, user_id)
);

create table if not exists public.open_matches (
  id text primary key,
  booking_id text unique not null references public.bookings(id) on delete cascade,
  turf_id text not null references public.turfs(id),
  captain_id uuid not null references auth.users(id),
  captain_name text not null,
  sport text not null,
  match_date date not null,
  hours jsonb not null,
  skill_level text not null default 'Intermediate',
  total_spots integer not null,
  spots_filled integer not null default 1,
  price_per_spot integer not null,
  notes text default '',
  status text not null default 'open',
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  kind text not null,
  title text not null,
  message text not null,
  link_hash text not null default '#/',
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.turfs enable row level security;
alter table public.profiles enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_slots enable row level security;
alter table public.blocked_slots enable row level security;
alter table public.open_matches enable row level security;
alter table public.notifications enable row level security;

create policy "Public read turfs" on public.turfs for select using (true);
create policy "Public read active slot locks" on public.booking_slots for select using (true);
create policy "Public read blocked slots" on public.blocked_slots for select using (true);
create policy "Public read open matches" on public.open_matches for select using (true);
create policy "Users read own profile" on public.profiles for select using (auth.uid() = id);
create policy "Users read own bookings" on public.bookings for select using (auth.uid() = user_id);
create policy "Users read own notifications" on public.notifications for select using (auth.uid() = user_id);

-- Enable Realtime updates across browsers
alter publication supabase_realtime add table public.booking_slots, public.blocked_slots, public.open_matches, public.notifications;
