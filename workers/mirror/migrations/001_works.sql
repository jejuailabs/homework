-- The works layer of the teacher ontology (ONTOLOGY_FULL_MAP.md): one row per exhibition work and per picture added to a
-- class book, and one row per topic (a room or a homework) with its tags. Ids are the ones ontology_nodes uses
-- ('exhibition:<id>', 'assignment:<id>'), so both layers name the same thing.
-- Kept apart from ontology_nodes on purpose: thousands of works never crowd Berry's 30-node answers, and teachers who do
-- not use Berry get it too. It lives in the ourclass schema, which only the app's own role can read; names are masked
-- when something is handed to Berry, not here.
-- Run once as ourclass_app, before the mirror worker that fills it is deployed. Repeating it is harmless.
create table if not exists ourclass.ontology_topics (
  id text primary key,
  kind text not null check (kind in ('exhibition', 'assignment')),
  uid text not null,
  class_id text not null,
  title text not null,
  tags text[] not null default '{}',
  status text not null default '',
  src text not null unique,
  seen text,                          -- ourclass.docs.fs_update of the document this row was made from
  updated_at timestamptz not null default now()
);
create index if not exists ontology_topics_class on ourclass.ontology_topics (uid, class_id, kind);

create table if not exists ourclass.ontology_works (
  id text primary key,                -- the class book's own key: '<room>:<work>' or 'add:<id>'
  made text not null check (made in ('homework', 'exhibition', 'added')),
  room_id text not null default '',
  assignment_id text not null default '',
  student_id text not null default '',
  uid text not null default '',       -- added pictures only; a work belongs to whoever owns its room
  class_id text not null default '',
  batch_id text not null default '',  -- added pictures only: the title they were added under
  title text not null,
  tags text[] not null default '{}',
  kind text not null check (kind in ('photo', 'video')),
  has_text boolean not null default false,
  has_sound boolean not null default false,
  on_date text not null default '',
  ready boolean not null,             -- approved and has a picture
  src text not null unique,
  seen text,
  updated_at timestamptz not null default now()
);
create index if not exists ontology_works_room on ourclass.ontology_works (room_id);
create index if not exists ontology_works_added on ourclass.ontology_works (uid, class_id) where made = 'added';
