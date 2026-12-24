import { createHash } from "node:crypto";
import postgres from "postgres";

declare global {
  var __oosSql: ReturnType<typeof postgres> | undefined;
  var __oosMigrated: Promise<void> | undefined;
}

function client() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  if (!globalThis.__oosSql) {
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    globalThis.__oosSql = postgres(url, { ssl: local ? false : "require", max: 5, idle_timeout: 20, onnotice: () => {} });
  }
  return globalThis.__oosSql;
}

const SCHEMA = `
create extension if not exists pgcrypto;
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  name text not null default '',
  password_hash text not null,
  place text not null default 'Ljubljana',
  lat double precision not null default 46.0569,
  lon double precision not null default 14.5058,
  created_at timestamptz not null default now()
);
create table if not exists sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null
);
create table if not exists calendars (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  url text not null,
  color text not null,
  created_at timestamptz not null default now()
);
create table if not exists events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  title text not null,
  day date not null,
  start_time text,
  end_time text,
  place text,
  created_at timestamptz not null default now()
);
create index if not exists events_user_day on events(user_id, day);
create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  title text not null,
  day date,
  time text,
  done boolean not null default false,
  created_at timestamptz not null default now()
);
alter table users add column if not exists brief_hour int not null default 7;
alter table users add column if not exists morning_push boolean not null default false;
alter table users add column if not exists remind_minutes int;
alter table events add column if not exists kind text;
alter table calendars add column if not exists kind text not null default 'events';
alter table tasks add column if not exists source text;
create unique index if not exists tasks_source on tasks(user_id, source) where source is not null;
alter table calendars add column if not exists ics text;
alter table calendars add column if not exists local_times boolean not null default false;
create table if not exists hidden_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  type text not null,
  value text not null,
  label text not null,
  created_at timestamptz not null default now(),
  unique (user_id, type, value)
);
alter table users add column if not exists watchlist_init boolean not null default false;
create table if not exists push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create table if not exists briefs (
  user_id uuid not null references users(id) on delete cascade,
  day date not null,
  text text not null,
  ai boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);
-- Briefings written before the site switched to English are not reused.
alter table briefs add column if not exists lang text not null default 'sl';
-- Evening briefings are about the next day (day = the day they describe).
create table if not exists evening_briefs (
  user_id uuid not null references users(id) on delete cascade,
  day date not null,
  text text not null,
  ai boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table users add column if not exists evening_push boolean not null default false;
alter table users add column if not exists evening_hour int not null default 20;
-- What to wear: the user's own clothes, their style in words, and the outfit picked per day.
create table if not exists wardrobe_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  kind text not null,
  warmth int not null default 2,
  rain boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists wardrobe_items_user on wardrobe_items (user_id);
alter table users add column if not exists wear_style text not null default '';
-- Colour and pattern (null = guessed from the name), favourites, and pieces in the wash.
alter table wardrobe_items add column if not exists color text;
alter table wardrobe_items add column if not exists pattern boolean;
alter table wardrobe_items add column if not exists fav boolean not null default false;
alter table wardrobe_items add column if not exists away boolean not null default false;
-- Photos of wardrobe pieces and wishlist items: small JPEGs made in the browser.
create table if not exists wear_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  data bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists wear_photos_user on wear_photos (user_id);
alter table wardrobe_items add column if not exists photo_id uuid references wear_photos(id) on delete set null;
-- Clothes wishlist: what to buy, with price and link. Bought ones stay as history.
create table if not exists wear_wishlist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  kind text,
  link text,
  price numeric(8,2),
  first_price numeric(8,2),
  size text,
  priority int not null default 2,
  note text not null default '',
  photo_id uuid references wear_photos(id) on delete set null,
  bought_at date,
  bought_price numeric(8,2),
  created_at timestamptz not null default now()
);
create index if not exists wear_wishlist_user on wear_wishlist (user_id, created_at);
-- Portfolio holdings entered by hand (ones in the financial plan are read from it).
create table if not exists holdings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  symbol text,
  name text not null,
  quantity numeric,
  cost numeric,
  invested numeric,
  value numeric,
  created_at timestamptz not null default now()
);
create index if not exists holdings_user on holdings (user_id);
-- Monthly investing plans (cost averaging into an ETF): amount, day of the month, and the months done.
create table if not exists dca_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  symbol text not null,
  name text not null default '',
  amount numeric(10,2) not null,
  day int not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists dca_plans_user on dca_plans (user_id);
create table if not exists dca_log (
  plan_id uuid not null references dca_plans(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  month text not null,
  amount numeric(10,2) not null,
  price numeric,
  shares numeric,
  created_at timestamptz not null default now(),
  primary key (plan_id, month)
);
-- Budget: expenses entered on the site (ones in the financial plan are read from it) and the monthly limit.
create table if not exists expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  day date not null,
  amount numeric not null,
  category text not null default '',
  note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists expenses_user_day on expenses (user_id, day);
alter table users add column if not exists budget_limit numeric;
alter table users add column if not exists budget_limits jsonb;
create table if not exists outfits (
  user_id uuid not null references users(id) on delete cascade,
  day date not null,
  data jsonb not null,
  tries int not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);
create table if not exists sent_notifications (
  key text primary key,
  created_at timestamptz not null default now()
);
create table if not exists watchlist (
  user_id uuid not null references users(id) on delete cascade,
  symbol text not null,
  name text not null default '',
  position int not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, symbol)
);
create table if not exists finance_plans (
  user_id uuid primary key references users(id) on delete cascade,
  file_name text not null,
  sheets jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists onedrive_links (
  user_id uuid primary key references users(id) on delete cascade,
  refresh_enc text not null,
  drive_id text,
  item_id text,
  name text,
  ctag text,
  checked_at timestamptz,
  error text,
  connected_at timestamptz not null default now()
);
alter table finance_plans add column if not exists original bytea;
alter table onedrive_links add column if not exists web_url text;
create table if not exists notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  text text not null,
  created_at timestamptz not null default now()
);
alter table notes add column if not exists pinned boolean not null default false;
create table if not exists fuel_prices (
  k text primary key,
  at timestamptz not null default now(),
  source text not null default '',
  data jsonb not null
);
create table if not exists traffic_prefs (
  user_id uuid primary key references users(id) on delete cascade,
  roads text[] not null default '{}',
  radius_km int not null default 15,
  routes text[] not null default '{}',
  cameras text[] not null default '{}'
);
alter table traffic_prefs add column if not exists trips jsonb not null default '[]'::jsonb;
-- News: headlines from the feeds (shared by everyone), judged by rules and then by AI; refreshed at most every 10 min.
create table if not exists news_items (
  id text primary key,
  source text not null,
  title text not null,
  summary text not null default '',
  link text not null,
  published_at timestamptz not null,
  topic text not null,
  region text not null,
  level int not null,
  soft boolean not null default false,
  reasons jsonb not null default '[]'::jsonb,
  ai_level int,
  ai_topic text,
  ai_soft boolean,
  ai_why text,
  ai_done boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists news_items_published on news_items (published_at desc);
create table if not exists news_meta (
  k text primary key,
  at timestamptz not null default now(),
  info jsonb
);
alter table users add column if not exists news_prefs jsonb;
-- News saved for later: a copy, because headlines are pruned after 4 days.
create table if not exists news_saved (
  user_id uuid not null references users(id) on delete cascade,
  id text not null,
  title text not null,
  summary text not null default '',
  link text not null,
  source text not null,
  published_at timestamptz not null,
  topic text not null,
  region text not null,
  level int not null,
  saved_at timestamptz not null default now(),
  primary key (user_id, id)
);
-- Reminders: before tasks (minutes, null = off) and per event (minutes, null = no reminder for that event).
alter table users add column if not exists task_remind_minutes int;
-- Hourly rate (EUR) for the work month's pay.
alter table users add column if not exists hourly_rate numeric(8,2);
-- Which version of the briefing rules wrote a stored briefing; older ones are written again.
alter table briefs add column if not exists rules int not null default 1;
alter table evening_briefs add column if not exists rules int not null default 1;
-- Where the user is now (browser position, ~10 m), for the briefing's weather.
alter table users add column if not exists here_lat double precision;
alter table users add column if not exists here_lon double precision;
alter table users add column if not exists here_at timestamptz;
create table if not exists event_reminders (
  user_id uuid not null references users(id) on delete cascade,
  event_id text not null,
  minutes int,
  created_at timestamptz not null default now(),
  primary key (user_id, event_id)
);
-- The name of that place (village or town), looked up once when the position changes.
alter table users add column if not exists here_place text;
-- Work month: hours a work day counts (null = 8) and per-day changes (0 = not at work that day).
alter table users add column if not exists work_day_hours numeric(4,2);
create table if not exists work_hours (
  user_id uuid not null references users(id) on delete cascade,
  day date not null,
  hours numeric(4,2) not null,
  primary key (user_id, day)
);
-- Garage: cars the user wants (or owns), ads for them with their price history, and a service book.
create table if not exists garage_cars (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  years text,
  target_price numeric(10,2),
  fuel text not null default 'petrol',
  consumption numeric(5,2),
  engine_cc int,
  costs jsonb not null default '{}'::jsonb,
  owned boolean not null default false,
  bought_price numeric(10,2),
  bought_on date,
  bought_km int,
  km_now int,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists garage_cars_user on garage_cars (user_id);
create table if not exists garage_ads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  car_id uuid not null references garage_cars(id) on delete cascade,
  url text,
  title text not null,
  price numeric(10,2),
  year int,
  km int,
  fuel text,
  power_kw int,
  location text,
  image text,
  status text not null default 'active',
  auto_ok boolean not null default false,
  checked_at timestamptz,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists garage_ads_car on garage_ads (car_id);
create table if not exists garage_prices (
  ad_id uuid not null references garage_ads(id) on delete cascade,
  at timestamptz not null default now(),
  price numeric(10,2) not null
);
create index if not exists garage_prices_ad on garage_prices (ad_id, at);
create table if not exists garage_service (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  car_id uuid not null references garage_cars(id) on delete cascade,
  day date not null,
  km int,
  what text not null,
  cost numeric(10,2),
  next_day date,
  next_km int,
  created_at timestamptz not null default now()
);
create index if not exists garage_service_car on garage_service (car_id, day);
-- Garage settings: km a year and the user's own fuel prices.
alter table users add column if not exists garage_prefs jsonb;
-- Kitchen: recipes to try (and tried, with a rating) and a shopping list grouped by aisle.
create table if not exists recipes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  title text not null,
  url text,
  image text,
  servings int,
  minutes int,
  ingredients jsonb not null default '[]'::jsonb,
  steps jsonb not null default '[]'::jsonb,
  tags text,
  status text not null default 'try',
  rating int,
  note text,
  from_ai boolean not null default false,
  tried_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists recipes_user on recipes (user_id, created_at);
create table if not exists shopping_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  text text not null,
  aisle text not null default 'other',
  done boolean not null default false,
  recipe_id uuid references recipes(id) on delete set null,
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists shopping_items_user on shopping_items (user_id, done);
-- Foods the user doesn't eat, e.g. "apples, red wine": flagged in recipes, left out of ideas.
alter table users add column if not exists food_avoid text;
-- Student meals: the restaurants from studentska-prehrana.si (shared, refreshed daily), their page
-- (hours, today's menu) cached for a few hours, and the user's own meals ("I ate here").
create table if not exists meal_places (
  id int primary key,
  name text not null,
  address text,
  city text,
  lat double precision not null,
  lon double precision not null,
  price numeric(6,2),
  supplement numeric(6,2),
  services text not null default '',
  seen_at timestamptz not null default now()
);
create table if not exists meal_details (
  place_id int primary key,
  day date not null,
  data jsonb not null,
  fetched_at timestamptz not null default now()
);
create table if not exists meal_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  day date not null,
  place_id int,
  place_name text not null,
  price numeric(6,2),
  supplement numeric(6,2),
  created_at timestamptz not null default now(),
  unique (user_id, day)
);
alter table users add column if not exists meal_prefs jsonb;
-- Study: courses (ECTS, grade, e-classroom link) and exams / hand-ins with reminders 7 and 1 day before.
create table if not exists courses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  short text,
  ects numeric(4,1),
  year int,
  status text not null default 'active',
  grade int,
  link text,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists courses_user on courses (user_id, created_at);
create table if not exists exams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  course_id uuid references courses(id) on delete set null,
  title text not null,
  kind text not null default 'exam',
  day date not null,
  time text,
  place text,
  note text,
  done boolean not null default false,
  result text,
  source text,
  created_at timestamptz not null default now()
);
create index if not exists exams_user on exams (user_id, day);
create unique index if not exists exams_source on exams (user_id, source) where source is not null;
alter table users add column if not exists study_prefs jsonb;
create table if not exists music_albums (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  artist text not null,
  title text not null,
  link text,
  note text,
  status text not null default 'queue',
  rating int,
  cover text,
  plays int,
  lfm_url text,
  info_at timestamptz,
  from_ai boolean not null default false,
  created_at timestamptz not null default now(),
  heard_at timestamptz
);
create index if not exists music_albums_user on music_albums (user_id, created_at);
create table if not exists music_vinyl (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  artist text not null,
  title text not null,
  discogs_kind text,
  discogs_id int,
  release_id int,
  format text,
  year int,
  cover text,
  link text,
  note text,
  max_price numeric(8,2),
  lowest numeric(8,2),
  prev_lowest numeric(8,2),
  currency text,
  for_sale int,
  checked_at timestamptz,
  check_error text,
  got boolean not null default false,
  got_price numeric(8,2),
  got_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists music_vinyl_user on music_vinyl (user_id, created_at);
create index if not exists music_vinyl_due on music_vinyl (checked_at) where not got and release_id is not null;
alter table users add column if not exists music_prefs jsonb;
-- DIY: practical projects (room, car, builds) on a board: idea → doing → done, with steps and parts with prices.
create table if not exists diy_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  title text not null,
  category text not null default 'other',
  status text not null default 'idea',
  budget numeric,
  note text,
  link text,
  due date,
  started_at timestamptz,
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists diy_projects_user on diy_projects (user_id, status);
create table if not exists diy_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  project_id uuid not null references diy_projects(id) on delete cascade,
  type text not null,
  text text not null,
  price numeric,
  qty numeric not null default 1,
  link text,
  done boolean not null default false,
  done_at timestamptz,
  from_ai boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists diy_items_project on diy_items (project_id, type, created_at);
-- Week meal plan: one meal per day and slot (lunch, dinner): a recipe (servings cooked), leftovers of
-- one, a student meal, eating out or anything typed; price for the ones without a recipe. Recipes
-- keep what one batch cost, for the cost per serving.
alter table recipes add column if not exists cost numeric;
create table if not exists meal_plan (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  day date not null,
  slot text not null,
  kind text not null default 'recipe',
  recipe_id uuid references recipes(id) on delete set null,
  title text not null,
  servings int,
  price numeric,
  created_at timestamptz not null default now(),
  unique (user_id, day, slot)
);
-- Home-screen widgets (Scriptable on iPhone): a personal key, stored only as a SHA-256 hash, and when it
-- was made and last used. app_badge: show the count of tasks due on the app's icon.
alter table users add column if not exists widget_key text;
alter table users add column if not exists widget_key_at timestamptz;
alter table users add column if not exists widget_used_at timestamptz;
alter table users add column if not exists app_badge boolean not null default true;
-- The version of the widget script that last asked (null: one made before scripts said), so Settings can
-- say when the one on the phone is older.
alter table users add column if not exists widget_script smallint;
create unique index if not exists users_widget_key on users (widget_key) where widget_key is not null;
-- Quick add from the phone (Siri, Shortcuts, Scriptable): its own key, which can only add, stored as a SHA-256
-- hash. quick_n counts adds in the hour since quick_since, so a leaked key can't flood the account.
alter table users add column if not exists quick_key text;
alter table users add column if not exists quick_key_at timestamptz;
alter table users add column if not exists quick_used_at timestamptz;
alter table users add column if not exists quick_n int not null default 0;
alter table users add column if not exists quick_since timestamptz;
create unique index if not exists users_quick_key on users (quick_key) where quick_key is not null;
-- Hills: summits (climbed or wished for), routes up, dated climbs, planned trips with a packing list, and gear.
create table if not exists hill_peaks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  ele int,
  lat double precision,
  lon double precision,
  wish boolean not null default false,
  before int not null default 0,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists hill_peaks_user on hill_peaks (user_id);
create table if not exists hill_routes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  peak_id uuid not null references hill_peaks(id) on delete cascade,
  name text not null,
  start_name text,
  start_ele int,
  start_lat double precision,
  start_lon double precision,
  km numeric(6,1),
  km_est boolean not null default false,
  up int,
  minutes int,
  difficulty text,
  gear text,
  link text,
  note text,
  track jsonb,
  created_at timestamptz not null default now()
);
create index if not exists hill_routes_user on hill_routes (user_id, peak_id);
-- prec: how exactly the day is known (day, month or year), for climbs from years ago.
create table if not exists hill_climbs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  peak_id uuid not null references hill_peaks(id) on delete cascade,
  route_id uuid references hill_routes(id) on delete set null,
  day date not null,
  prec text not null default 'day',
  km numeric(6,1),
  up int,
  minutes int,
  with_who text,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists hill_climbs_user on hill_climbs (user_id, day);
create table if not exists hill_trips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  peak_id uuid not null references hill_peaks(id) on delete cascade,
  route_id uuid references hill_routes(id) on delete set null,
  day date not null,
  start_time text,
  pack jsonb not null default '[]',
  tip text,
  event_id uuid references events(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists hill_trips_user on hill_trips (user_id, day);
create table if not exists hill_gear (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  own boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists hill_gear_user on hill_gear (user_id, created_at);
-- The kind of path (marked, unmarked, via ferrata …) apart from its grade; where a trip starts, when it isn't its
-- route's start; and the summit's number on hribi.net.
alter table hill_routes add column if not exists kind text;
alter table hill_trips add column if not exists start_name text;
alter table hill_trips add column if not exists start_lat double precision;
alter table hill_trips add column if not exists start_lon double precision;
alter table hill_trips add column if not exists kind text;
alter table hill_peaks add column if not exists hribi int;
update hill_routes set kind = 'unmarked', difficulty = null where difficulty = 'unmarked';
`;

const SCHEMA_VERSION = createHash("sha256").update(SCHEMA).digest("hex").slice(0, 16);

/**
 * Creates or updates the tables. Several serverless instances start together after a deploy, and
 * when each ran every ALTER TABLE at once Postgres sometimes reported a deadlock (40P01). So:
 * - a stored version lets every start after the first skip the ALTERs (no table locks at all);
 * - a lock wait is capped at 5 s, and a deadlock or lock timeout is retried a few times.
 * Kept as one simple multi-statement query (an implicit transaction), like before.
 */
async function migrate(sql: ReturnType<typeof postgres>) {
  try {
    const rows = await sql.unsafe(`select version from oos_schema where id = 1`);
    if (rows[0]?.version === SCHEMA_VERSION) return;
  } catch {
    // first run on this database: oos_schema doesn't exist yet
  }
  const script = `set local lock_timeout = '5s';
${SCHEMA}
create table if not exists oos_schema (id int primary key, version text not null);
insert into oos_schema (id, version) values (1, '${SCHEMA_VERSION}') on conflict (id) do update set version = excluded.version;`;
  for (let attempt = 0; ; attempt++) {
    try {
      await sql.unsafe(script);
      return;
    } catch (e) {
      const code = (e as { code?: string }).code;
      if ((code !== "40P01" && code !== "55P03") || attempt >= 3) throw e;
      await new Promise((r) => setTimeout(r, 300 + Math.random() * 1200));
    }
  }
}

/** Returns the SQL client, creating the tables on first use. */
export async function db() {
  const sql = client();
  if (!globalThis.__oosMigrated) {
    const p = migrate(sql);
    globalThis.__oosMigrated = p;
    p.catch(() => {
      globalThis.__oosMigrated = undefined;
    });
  }
  await globalThis.__oosMigrated;
  return sql;
}
