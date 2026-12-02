"use strict";
// SQLite storage using Node's built-in driver (Node >= 22.13).
const { DatabaseSync } = require("node:sqlite");

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id          INTEGER PRIMARY KEY,
  email       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass_hash   TEXT NOT NULL,
  name        TEXT NOT NULL,
  institution TEXT NOT NULL DEFAULT '',
  title       TEXT NOT NULL DEFAULT '',
  field       TEXT NOT NULL DEFAULT '',
  sub         TEXT NOT NULL DEFAULT '',
  country     TEXT NOT NULL DEFAULT '',
  city        TEXT NOT NULL DEFAULT '',
  bio         TEXT NOT NULL DEFAULT '',
  interests   TEXT NOT NULL DEFAULT '',
  scholar_url TEXT NOT NULL DEFAULT '',
  orcid       TEXT NOT NULL DEFAULT '',
  openalex_id TEXT NOT NULL DEFAULT '',
  homepage    TEXT NOT NULL DEFAULT '',
  avatar      TEXT NOT NULL DEFAULT '',
  citations   INTEGER NOT NULL DEFAULT 0,
  h_index     INTEGER NOT NULL DEFAULT 0,
  works       INTEGER NOT NULL DEFAULT 0,
  is_demo     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS publications (
  id        INTEGER PRIMARY KEY,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title     TEXT NOT NULL,
  venue     TEXT NOT NULL DEFAULT '',
  year      INTEGER,
  url       TEXT NOT NULL DEFAULT '',
  citations INTEGER NOT NULL DEFAULT 0,
  source    TEXT NOT NULL DEFAULT 'manual'
);
CREATE INDEX IF NOT EXISTS pub_user ON publications(user_id);

CREATE TABLE IF NOT EXISTS attendance (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conf_id    TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('going','interested')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (user_id, conf_id)
);
CREATE INDEX IF NOT EXISTS att_conf ON attendance(conf_id);

CREATE TABLE IF NOT EXISTS groups (
  id          INTEGER PRIMARY KEY,
  conf_id     TEXT NOT NULL,
  owner_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  from_city   TEXT NOT NULL DEFAULT '',
  depart_date TEXT NOT NULL DEFAULT '',
  capacity    INTEGER NOT NULL DEFAULT 6,
  note        TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS group_conf ON groups(conf_id);

-- Chat rooms: 'conf:<confId>', 'group:<groupId>', 'dm:<smallerUserId>:<largerUserId>'
CREATE TABLE IF NOT EXISTS room_members (
  room      TEXT NOT NULL,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read INTEGER NOT NULL DEFAULT 0,
  joined_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (room, user_id)
);
CREATE INDEX IF NOT EXISTS member_user ON room_members(user_id);

CREATE TABLE IF NOT EXISTS messages (
  id         INTEGER PRIMARY KEY,
  room       TEXT NOT NULL,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS msg_room ON messages(room, id);

CREATE TABLE IF NOT EXISTS photos (
  id         INTEGER PRIMARY KEY,
  conf_id    TEXT NOT NULL,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file       TEXT NOT NULL,
  caption    TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS photo_conf ON photos(conf_id);

-- People in conference photos. Tagging yourself counts at once; a tag by someone
-- else waits until the tagged person approves it, and anyone can remove a tag of themselves.
CREATE TABLE IF NOT EXISTS photo_tags (
  photo_id   INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tagged_by  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status     TEXT NOT NULL CHECK (status IN ('pending','approved')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (photo_id, user_id)
);
CREATE INDEX IF NOT EXISTS tag_user ON photo_tags(user_id, status);

-- Friends: one row per pair (a < b). A relation (colleague, co-author, classmate,
-- advisor and student) is proposed by one of them and shown only once the other confirms.
CREATE TABLE IF NOT EXISTS friends (
  a            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  b            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requested_by INTEGER NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('pending','accepted')),
  relation     TEXT NOT NULL DEFAULT '',
  advisor      INTEGER,
  relation_by  INTEGER,
  relation_ok  INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (a, b),
  CHECK (a < b)
);
CREATE INDEX IF NOT EXISTS friends_b ON friends(b);

-- Advisors or students who aren't on Confeine yet, added by a scholar to their family tree by name.
-- role is what the person is to created_by. When someone registers and claims one, the creator confirms
-- (so nobody can step into another's tree), and it becomes a confirmed advisor/student friendship.
CREATE TABLE IF NOT EXISTS placeholders (
  id          INTEGER PRIMARY KEY,
  created_by  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('advisor','student')),
  name        TEXT NOT NULL,
  institution TEXT NOT NULL DEFAULT '',
  claimed_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS placeholder_by ON placeholders(created_by);

-- Invitations to a conference: to a scholar on the site (to_user), or a link anyone
-- can open (token). Accepting marks the conference and joins the inviter's travel group.
CREATE TABLE IF NOT EXISTS invites (
  id         INTEGER PRIMARY KEY,
  conf_id    TEXT NOT NULL,
  from_user  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user    INTEGER REFERENCES users(id) ON DELETE CASCADE,
  token      TEXT UNIQUE,
  group_id   INTEGER,
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
  uses       INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS inv_to ON invites(to_user, status);
`;

// Columns added after the first release; added to existing databases on start.
const USER_COLUMNS = {
  work_email: "TEXT NOT NULL DEFAULT ''",
  work_email_verified: "INTEGER NOT NULL DEFAULT 0",
  show_email: "INTEGER NOT NULL DEFAULT 1",
  facebook: "TEXT NOT NULL DEFAULT ''",
  instagram: "TEXT NOT NULL DEFAULT ''",
  twitter: "TEXT NOT NULL DEFAULT ''",
  linkedin: "TEXT NOT NULL DEFAULT ''",
  researchgate: "TEXT NOT NULL DEFAULT ''",
  wechat: "TEXT NOT NULL DEFAULT ''",
  topics: "TEXT NOT NULL DEFAULT '[]'",
  i10_index: "INTEGER NOT NULL DEFAULT 0",
  metrics_updated: "TEXT NOT NULL DEFAULT ''",
  banned: "INTEGER NOT NULL DEFAULT 0",
  terms_accepted_at: "TEXT NOT NULL DEFAULT ''",
  // Who can see this scholar's advisors and students in the academic family tree (1 = everyone).
  show_advisors: "INTEGER NOT NULL DEFAULT 1",
  show_students: "INTEGER NOT NULL DEFAULT 1",
  // As a student: the year I started and the degree (filled in at sign-up), used for every advisor/student link.
  cohort: "INTEGER",
  degree: "TEXT NOT NULL DEFAULT ''",
  // Email reminders (server/notify.js): one switch per kind, the unsubscribe-link token, and when the last digest went out.
  email_invite: "INTEGER NOT NULL DEFAULT 1",
  email_friend: "INTEGER NOT NULL DEFAULT 1",
  email_relation: "INTEGER NOT NULL DEFAULT 1",
  email_photo: "INTEGER NOT NULL DEFAULT 1",
  email_forum: "INTEGER NOT NULL DEFAULT 1",
  email_token: "TEXT NOT NULL DEFAULT ''",
  last_email_at: "INTEGER NOT NULL DEFAULT 0",
  // Submission deadlines (server/deadlines.js): reminder days before each deadline, whether conferences I attend
  // count as followed, the email switch, the private calendar-feed token and when the weekly field round-up last ran.
  cfp_lead: "TEXT NOT NULL DEFAULT '7,1'",
  cfp_attending: "INTEGER NOT NULL DEFAULT 1",
  email_deadline: "INTEGER NOT NULL DEFAULT 1",
  email_newconf: "INTEGER NOT NULL DEFAULT 1", // new conferences in the fields I subscribe to
  cal_token: "TEXT NOT NULL DEFAULT ''",
  cfp_digest_at: "INTEGER NOT NULL DEFAULT 0",
  email_meet: "INTEGER NOT NULL DEFAULT 1",
  // Language for emails: '' until the person picks one on the site, then 'en' or 'zh'.
  lang: "TEXT NOT NULL DEFAULT ''",
  // Industry collaboration (server/industry.js): a scholar's opt-in, the kinds of collaboration welcome, and a short note.
  industry_open: "INTEGER NOT NULL DEFAULT 0",
  industry_kinds: "TEXT NOT NULL DEFAULT '[]'",
  industry_note: "TEXT NOT NULL DEFAULT ''",
  // 1 from sign-up until the scholar finishes or skips the short welcome steps (#/welcome).
  onboarding: "INTEGER NOT NULL DEFAULT 0",
  // At the conference (server/onsite.js): minutes before a saved talk or meeting to remind me (0 = off),
  // and the permanent link to my business card.
  remind_minutes: "INTEGER NOT NULL DEFAULT 10",
  card_token: "TEXT NOT NULL DEFAULT ''",
};

const EXTRA = `
CREATE TABLE IF NOT EXISTS submissions (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  data        TEXT NOT NULL,
  review_note TEXT NOT NULL DEFAULT '',
  reviewer_id INTEGER,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS sub_status ON submissions(status);
CREATE TABLE IF NOT EXISTS blocks (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (user_id, blocked_id)
);
CREATE TABLE IF NOT EXISTS reports (
  id          INTEGER PRIMARY KEY,
  reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('user','message','photo','group','topic','post')),
  target      TEXT NOT NULL,
  reason      TEXT NOT NULL,
  details     TEXT NOT NULL DEFAULT '',
  snapshot    TEXT NOT NULL DEFAULT '{}',
  status      TEXT NOT NULL DEFAULT 'open',
  resolution  TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS report_status ON reports(status, id);
-- Submission coaching inquiries from a conference page ("Planning to submit here?"). Guests may send one too.
CREATE TABLE IF NOT EXISTS coaching_requests (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER REFERENCES users(id) ON DELETE CASCADE,
  conf_id     TEXT NOT NULL,
  name        TEXT NOT NULL,
  email       TEXT NOT NULL,
  institution TEXT NOT NULL DEFAULT '',
  stage       TEXT NOT NULL DEFAULT '',
  services    TEXT NOT NULL DEFAULT '[]',
  message     TEXT NOT NULL DEFAULT '',
  lang        TEXT NOT NULL DEFAULT 'en',
  status      TEXT NOT NULL DEFAULT 'new',
  admin_note  TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at  TEXT
);
CREATE INDEX IF NOT EXISTS coaching_status ON coaching_requests(status, id);
CREATE TABLE IF NOT EXISTS devices (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform   TEXT NOT NULL CHECK (platform IN ('ios','android')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  last_seen  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS device_user ON devices(user_id);
-- Email reminders waiting to go out in the next digest (see server/notify.js).
CREATE TABLE IF NOT EXISTS email_queue (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  actor_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ref        TEXT NOT NULL,
  zh         TEXT NOT NULL,
  en         TEXT NOT NULL,
  link       TEXT NOT NULL DEFAULT '#/messages',
  created_at INTEGER NOT NULL,
  sent_at    INTEGER
);
CREATE INDEX IF NOT EXISTS email_queue_user ON email_queue(user_id, sent_at);
-- At the conference (server/onsite.js). The programme: talks entered in the data center, times in UTC,
-- shown in the conference's time zone. talk_changes keeps each move, new time and cancellation so
-- everyone who saved a talk sees what changed.
CREATE TABLE IF NOT EXISTS programme (
  conf_id    TEXT PRIMARY KEY,
  tz         TEXT NOT NULL DEFAULT '',
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS talks (
  id         INTEGER PRIMARY KEY,
  conf_id    TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'talk',
  title      TEXT NOT NULL,
  session    TEXT NOT NULL DEFAULT '',
  speakers   TEXT NOT NULL DEFAULT '',
  abstract   TEXT NOT NULL DEFAULT '',
  room       TEXT NOT NULL DEFAULT '',
  link       TEXT NOT NULL DEFAULT '',
  starts_at  INTEGER NOT NULL,
  ends_at    INTEGER NOT NULL,
  status     TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','cancelled')),
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS talks_conf ON talks(conf_id, starts_at);
CREATE TABLE IF NOT EXISTS talk_saves (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  talk_id    INTEGER NOT NULL REFERENCES talks(id) ON DELETE CASCADE,
  reminded   INTEGER NOT NULL DEFAULT 0,
  seen_at    INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, talk_id)
);
CREATE INDEX IF NOT EXISTS talk_saves_talk ON talk_saves(talk_id);
CREATE TABLE IF NOT EXISTS talk_changes (
  id      INTEGER PRIMARY KEY,
  talk_id INTEGER NOT NULL REFERENCES talks(id) ON DELETE CASCADE,
  what    TEXT NOT NULL CHECK (what IN ('room','time','status')),
  before  TEXT NOT NULL DEFAULT '',
  after   TEXT NOT NULL DEFAULT '',
  at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS talk_changes_talk ON talk_changes(talk_id);
-- "I'm here" at a conference: seen by everyone there or only friends; open_to_meet lets others ask for a meeting.
CREATE TABLE IF NOT EXISTS presence (
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conf_id      TEXT NOT NULL,
  visible      TEXT NOT NULL DEFAULT 'everyone' CHECK (visible IN ('everyone','friends')),
  note         TEXT NOT NULL DEFAULT '',
  open_to_meet INTEGER NOT NULL DEFAULT 1,
  since        INTEGER NOT NULL,
  PRIMARY KEY (user_id, conf_id)
);
CREATE INDEX IF NOT EXISTS presence_conf ON presence(conf_id);
CREATE TABLE IF NOT EXISTS meetings (
  id            INTEGER PRIMARY KEY,
  conf_id       TEXT NOT NULL,
  from_user     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  starts_at     INTEGER NOT NULL,
  minutes       INTEGER NOT NULL DEFAULT 30,
  place         TEXT NOT NULL DEFAULT '',
  note          TEXT NOT NULL DEFAULT '',
  reply         TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','cancelled')),
  reminded_from INTEGER NOT NULL DEFAULT 0,
  reminded_to   INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  answered_at   TEXT
);
CREATE INDEX IF NOT EXISTS meetings_to ON meetings(to_user, status);
CREATE INDEX IF NOT EXISTS meetings_from ON meetings(from_user);
-- Business cards I've collected: scanned in person (via 'scan', saved both ways) or opened from a link.
CREATE TABLE IF NOT EXISTS card_contacts (
  owner_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conf_id    TEXT NOT NULL DEFAULT '',
  via        TEXT NOT NULL CHECK (via IN ('scan','link')),
  note       TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, contact_id)
);
-- "Forgot password" links: only a hash of the token is kept, valid for an hour, used once.
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS email_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email      TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

-- Conference forum (server/forum.js). A topic is a talk or session (with its speaker and slides)
-- or a general discussion. Posts are questions and comments; a reply points at its top-level post.
CREATE TABLE IF NOT EXISTS forum_topics (
  id           INTEGER PRIMARY KEY,
  conf_id      TEXT NOT NULL,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('talk','general')),
  title        TEXT NOT NULL,
  body         TEXT NOT NULL DEFAULT '',
  session      TEXT NOT NULL DEFAULT '',
  talk_date    TEXT NOT NULL DEFAULT '',
  -- A speaker on Confeine counts (badge, slides) only after they confirm; speaker_name is free text.
  speaker_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  speaker_ok   INTEGER NOT NULL DEFAULT 0,
  speaker_name TEXT NOT NULL DEFAULT '',
  paper_url    TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  edited_at    TEXT,
  last_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ftopic_conf ON forum_topics(conf_id, kind, last_at);
CREATE TABLE IF NOT EXISTS forum_posts (
  id         INTEGER PRIMARY KEY,
  topic_id   INTEGER NOT NULL REFERENCES forum_topics(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id  INTEGER,
  body       TEXT NOT NULL,
  mentions   TEXT NOT NULL DEFAULT '[]',
  deleted    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  edited_at  TEXT
);
CREATE INDEX IF NOT EXISTS fpost_topic ON forum_posts(topic_id, id);
CREATE TABLE IF NOT EXISTS forum_votes (
  kind    TEXT NOT NULL CHECK (kind IN ('topic','post')),
  target  INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (kind, target, user_id)
);
CREATE TABLE IF NOT EXISTS forum_files (
  id         INTEGER PRIMARY KEY,
  topic_id   INTEGER NOT NULL REFERENCES forum_topics(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('slides','paper','poster','other')),
  name       TEXT NOT NULL,
  file       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS ffile_topic ON forum_files(topic_id);
-- Following a topic brings its new posts to Messages. following = 0 remembers an unfollow, so posting again doesn't re-follow.
CREATE TABLE IF NOT EXISTS forum_follows (
  topic_id INTEGER NOT NULL REFERENCES forum_topics(id) ON DELETE CASCADE,
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  following INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (topic_id, user_id)
);
-- What's new for me in the forum. Plain replies in a followed topic are merged into one unread note per topic (n counts them).
CREATE TABLE IF NOT EXISTS forum_notes (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic_id   INTEGER NOT NULL REFERENCES forum_topics(id) ON DELETE CASCADE,
  post_id    INTEGER,
  kind       TEXT NOT NULL CHECK (kind IN ('reply','mention','speaker','answer','activity')),
  n          INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  read_at    INTEGER
);
CREATE INDEX IF NOT EXISTS fnote_user ON forum_notes(user_id, read_at);
-- Trip planner (server/travel.js): one saved budget and checklist per scholar and conference.
CREATE TABLE IF NOT EXISTS trip_plans (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conf_id    TEXT NOT NULL,
  plan       TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (user_id, conf_id)
);
-- Room sharing: an opt-in listing per conference. Gender is optional and only used to filter matches.
CREATE TABLE IF NOT EXISTS room_shares (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conf_id     TEXT NOT NULL,
  check_in    TEXT NOT NULL,
  check_out   TEXT NOT NULL,
  gender      TEXT NOT NULL DEFAULT '' CHECK (gender IN ('','woman','man','nonbinary')),
  same_gender INTEGER NOT NULL DEFAULT 0,
  budget_usd  INTEGER,
  note        TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (conf_id, user_id)
);
-- My talks (server/records.js): a scholar claims a talk in the programme; it counts once confirmed
-- (automatically when the name matches and the account is verified, otherwise by the data center).
CREATE TABLE IF NOT EXISTS talk_claims (
  talk_id     INTEGER NOT NULL REFERENCES talks(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','rejected')),
  created_at  INTEGER NOT NULL,
  reviewed_at INTEGER,
  PRIMARY KEY (talk_id, user_id)
);
CREATE INDEX IF NOT EXISTS tclaim_user ON talk_claims(user_id, status);
-- Programmes transcribed by attendees from the printed programme (photo or PDF read by AI), for the data center to check.
CREATE TABLE IF NOT EXISTS programme_contribs (
  id         INTEGER PRIMARY KEY,
  conf_id    TEXT NOT NULL,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  rows       INTEGER NOT NULL DEFAULT 0,
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','reverted')),
  created_at INTEGER NOT NULL
);
-- Conference record: private documents kept for reimbursement and archiving (only the owner can open them).
CREATE TABLE IF NOT EXISTS record_files (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conf_id    TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'other' CHECK (kind IN ('registration','invoice','receipt','certificate','itinerary','acceptance','other')),
  title      TEXT NOT NULL DEFAULT '',
  issuer     TEXT NOT NULL DEFAULT '',
  doc_date   TEXT NOT NULL DEFAULT '',
  amount     TEXT NOT NULL DEFAULT '',
  currency   TEXT NOT NULL DEFAULT '',
  note       TEXT NOT NULL DEFAULT '',
  name       TEXT NOT NULL,
  file       TEXT NOT NULL,
  mime       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  read_by_ai INTEGER NOT NULL DEFAULT 0,
  sensitive  INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rfile_user ON record_files(user_id, conf_id);
-- Private notes on a conference or a talk: notes, literature leads and collaboration ideas (with an optional follow-up date).
CREATE TABLE IF NOT EXISTS conf_notes (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conf_id     TEXT NOT NULL,
  talk_id     INTEGER REFERENCES talks(id) ON DELETE SET NULL,
  kind        TEXT NOT NULL DEFAULT 'note' CHECK (kind IN ('note','reference','idea')),
  body        TEXT NOT NULL DEFAULT '',
  ref         TEXT NOT NULL DEFAULT '',
  person_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  follow_up   TEXT NOT NULL DEFAULT '',
  reminded    INTEGER NOT NULL DEFAULT 0,
  done        INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS cnote_user ON conf_notes(user_id, conf_id);
-- Organisation accounts (server/industry.js): a company verified by the data center, with a paid subscription,
-- can find scholars who opted in to industry collaboration and send them a proposal. Contact details are shared
-- only when the scholar accepts.
CREATE TABLE IF NOT EXISTS orgs (
  id           INTEGER PRIMARY KEY,
  user_id      INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  reg_no       TEXT NOT NULL DEFAULT '',
  country      TEXT NOT NULL DEFAULT '',
  website      TEXT NOT NULL DEFAULT '',
  industry     TEXT NOT NULL DEFAULT '',
  about        TEXT NOT NULL DEFAULT '',
  contact_name TEXT NOT NULL DEFAULT '',
  contact_role TEXT NOT NULL DEFAULT '',
  licence_file TEXT NOT NULL DEFAULT '',
  licence_mime TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected','suspended')),
  review_note  TEXT NOT NULL DEFAULT '',
  paid_until   TEXT NOT NULL DEFAULT '',
  quota        INTEGER NOT NULL DEFAULT 20,
  created_at   INTEGER NOT NULL,
  reviewed_at  INTEGER
);
CREATE TABLE IF NOT EXISTS proposals (
  id          INTEGER PRIMARY KEY,
  org_id      INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  from_user   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('funding','consulting','licensing','talk','joint','other')),
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  budget      TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','withdrawn')),
  reply       TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  answered_at INTEGER,
  seen_at     INTEGER
);
CREATE INDEX IF NOT EXISTS prop_to ON proposals(to_user, status);
CREATE INDEX IF NOT EXISTS prop_org ON proposals(org_id, created_at);
-- Paid expert consultations (server/consult.js). A scholar opts in, sets their own services and prices and gets a
-- public booking page (/x/<slug>). Payout details live with the payment provider (payout_acct is its account id).
CREATE TABLE IF NOT EXISTS experts (
  user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  slug          TEXT NOT NULL UNIQUE,
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused','suspended')),
  headline      TEXT NOT NULL DEFAULT '',
  expertise     TEXT NOT NULL DEFAULT '',
  languages     TEXT NOT NULL DEFAULT '',
  response_days INTEGER NOT NULL DEFAULT 3,
  currency      TEXT NOT NULL DEFAULT 'USD',
  page_style    TEXT NOT NULL DEFAULT 'profile',
  terms_version TEXT NOT NULL DEFAULT '',
  terms_at      INTEGER,
  policy_ok     INTEGER NOT NULL DEFAULT 0,
  payout_acct   TEXT NOT NULL DEFAULT '',
  payouts_ready INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS expert_services (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('hourly','fixed','quote')),
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price       INTEGER,            -- minor units (cents); per hour for 'hourly', the whole service for 'fixed', 'from' for 'quote'
  max_hours   INTEGER NOT NULL DEFAULT 4,
  sort        INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS esvc_user ON expert_services(user_id, sort);
CREATE TABLE IF NOT EXISTS consults (
  id              INTEGER PRIMARY KEY,
  expert_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  service_id      INTEGER,
  kind            TEXT NOT NULL,
  service_title   TEXT NOT NULL,
  title           TEXT NOT NULL,
  brief           TEXT NOT NULL,
  hours           INTEGER,
  budget          TEXT NOT NULL DEFAULT '',
  preferred_times TEXT NOT NULL DEFAULT '',
  company         TEXT NOT NULL DEFAULT '',
  company_country TEXT NOT NULL DEFAULT '',
  billing_email   TEXT NOT NULL DEFAULT '',
  billing_address TEXT NOT NULL DEFAULT '',
  tax_id          TEXT NOT NULL DEFAULT '',
  currency        TEXT NOT NULL,
  amount          INTEGER,
  fee             INTEGER,
  payout          INTEGER,
  status          TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','awaiting_payment','funded','delivered','released','declined','cancelled','disputed','refunded')),
  expert_note     TEXT NOT NULL DEFAULT '',
  schedule_note   TEXT NOT NULL DEFAULT '',
  delivery_note   TEXT NOT NULL DEFAULT '',
  dispute_note    TEXT NOT NULL DEFAULT '',
  close_reason    TEXT NOT NULL DEFAULT '',
  provider        TEXT NOT NULL DEFAULT '',
  checkout_id     TEXT NOT NULL DEFAULT '',
  payment_ref     TEXT NOT NULL DEFAULT '',
  charge_ref      TEXT NOT NULL DEFAULT '',
  invoice_no      TEXT NOT NULL DEFAULT '',
  payout_status   TEXT NOT NULL DEFAULT '' CHECK (payout_status IN ('','pending','paid')),
  payout_ref      TEXT NOT NULL DEFAULT '',
  refund_ref      TEXT NOT NULL DEFAULT '',
  created_at      INTEGER NOT NULL,
  accepted_at     INTEGER,
  funded_at       INTEGER,
  delivered_at    INTEGER,
  release_due_at  INTEGER,
  released_at     INTEGER,
  paid_out_at     INTEGER,
  closed_at       INTEGER
);
CREATE INDEX IF NOT EXISTS consult_expert ON consults(expert_id, status);
CREATE INDEX IF NOT EXISTS consult_client ON consults(client_id, status);
`;

// Advisor/student relations carry the student's cohort (year they started) and degree,
// so an advisor's many students can be told apart and classmates can find each other.
const TABLE_COLUMNS = {
  friends: { cohort: "INTEGER", degree: "TEXT NOT NULL DEFAULT ''" },
  placeholders: { cohort: "INTEGER", degree: "TEXT NOT NULL DEFAULT ''" },
  // A forum topic can belong to a talk in the conference programme (talks table, server/onsite.js).
  forum_topics: { talk_id: "INTEGER" },
  // Who supplied the programme: '' (data center or organizer) or 'attendee' (transcribed from the printed programme).
  programme: { source: "TEXT NOT NULL DEFAULT ''", source_user: "INTEGER" },
};

function open(file) {
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  const have = new Set(db.prepare("PRAGMA table_info(users)").all().map((c) => c.name));
  for (const [col, def] of Object.entries(USER_COLUMNS)) {
    if (!have.has(col)) db.exec(`ALTER TABLE users ADD COLUMN ${col} ${def}`);
  }
  // Reports of forum topics and posts: databases from before the forum have a narrower CHECK on reports.kind.
  const rep = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'reports'").get();
  if (rep && !rep.sql.includes("'post'")) {
    db.exec("BEGIN");
    try {
      db.exec("ALTER TABLE reports RENAME TO reports_old");
      db.exec(EXTRA.slice(EXTRA.indexOf("CREATE TABLE IF NOT EXISTS reports"), EXTRA.indexOf("CREATE INDEX IF NOT EXISTS report_status")));
      db.exec("INSERT INTO reports SELECT * FROM reports_old; DROP TABLE reports_old;");
      db.exec("COMMIT");
    } catch (e) { db.exec("ROLLBACK"); throw e; }
  }
  db.exec(EXTRA);
  // Columns added to other tables after their first release.
  for (const [table, cols] of Object.entries(TABLE_COLUMNS)) {
    const got = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    for (const [col, def] of Object.entries(cols)) {
      if (!got.has(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
    }
  }
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS ftopic_talk ON forum_topics(talk_id) WHERE talk_id IS NOT NULL");
  // Blocking ends a friendship (and the relation on it); clear any left from before that rule.
  db.exec(`DELETE FROM friends WHERE EXISTS (SELECT 1 FROM blocks k WHERE (k.user_id = friends.a AND k.blocked_id = friends.b)
                                                                  OR (k.user_id = friends.b AND k.blocked_id = friends.a))`);
  return db;
}

module.exports = { open };
