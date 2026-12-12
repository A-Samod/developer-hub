# Developer Hub — Product & Implementation Plan

**Status:** Draft for review (nothing implemented yet)
**Date:** 12 Dec 2026
**Scope:** What to build next, in what order, and why. Includes draft schema, types and UI sketches.

---

## 0. TL;DR

| # | Theme | Verdict | Phase |
|---|---|---|---|
| A | Fix data-safety issues (1,000-row cap, import matching, atomic links) | **Must do first** | 0 |
| B | **Workspaces** (Office / Personal switcher) | **Yes** — small schema change, big value | 1 |
| C | **Git links on tasks** (branch / PR / commit) | **Yes** — paste-a-URL first, GitHub status later | 2 |
| D | **File attachments** | **Yes, but use Supabase Storage, not Cloudinary** | 3 |
| E | Faster daily flow: quick-add, recurring tasks, autosave drawer, standup summary | **Yes** | 2–4 |
| G | **Board view** for tasks (drag between status columns) | **Yes**, as an optional view | 2 |
| H | **List / Grid toggle** for Notes and Snippets | **Yes** | 4 |
| F | Secret-safe notes (mask credentials in previews) | **Yes** — cheap and important | 1 |

Guiding rule for everything below: **capture in one step, never lose data, never make the user press Save — on desktop and on phone.**

Every new or changed screen must be **mobile responsive** (see §6.0). Mockups show desktop only; the mobile behaviour below is the spec.

---

## 1. What the app is today (from code + screenshots)

- Next.js 15 + Supabase, single user, RLS by `user_id`, deployed on Vercel.
- Areas: Home, Tasks, Notes (Knowledge Base), Snippets, Settings; global search (⌘K chip).
- All data loaded into one client context (`HubProvider`), filtered in memory.
- Real usage pattern seen in screenshots:
  - Tasks are mostly **client/project work items** (`Advantis | AOE | JS Support | Malmi`, `Promise.lk | Reverse Proxy…`) — titles encode *client | topic | person*.
  - Only **1 open task vs 38 completed** — the "All" view is dominated by history.
  - Notes are **runbooks + environment info** (deploy steps, ngrok, SSH, tenant info).
  - Snippets are **long prompts / scripts** per client, not just one-liners.
  - Task detail uses an explicit **Save** button; description box is large and usually empty.

### Observations that drive this plan

1. Titles like `Client | Topic | Person` mean the app is missing a **Project/Client** field. Categories are being used for *type of work* (Bug Fix, Feature, BA Support), so client info leaks into the title.
2. Home stat cards (`1 / 1 / 11 / 9`) use the most valuable space for the least useful info.
3. A note preview on **Home and Notes list shows what looks like tenant keys/IDs in plain text**. Anyone looking at your screen sees them. (See §7.)
4. Office and personal items would be mixed in one list today — no way to separate them.

---

## 2. Inspiration — what to borrow (and what not)

| Tool | Borrow | Avoid |
|---|---|---|
| **Linear** | Short task IDs (`OFF-42`), **copy git branch name** from a task, keyboard-first, auto-link PRs to tasks | Cycles, teams, triage — too heavy for one person |
| **Todoist** | **Natural-language quick add** (`tomorrow !high #bug`), recurring tasks, Today / Upcoming | Karma, labels + filters + sections all at once |
| **Things 3** | Calm UI, **Today vs Upcoming vs Someday**, completed tasks out of sight | — |
| **Notion** | Link tasks ↔ docs, paste images into docs | Databases-of-everything complexity |
| **Jira** | Status workflow (you already have it) | Fields, screens, permissions |
| **Raycast** | Command palette that *acts* (create, copy, jump), not just searches | — |

**Positioning:** "Linear's speed + Todoist's capture + a personal runbook wiki", for one person, two contexts (office / personal).

---

## 3. Your suggestions — evaluated

### 3.1 Files via a free CDN (Cloudinary)

**Verdict: Yes to attachments, but use Supabase Storage instead of Cloudinary.**

| | Supabase Storage | Cloudinary (free) |
|---|---|---|
| Already in stack | ✅ same project, same auth | ❌ new account, new SDK |
| Privacy | ✅ **private bucket + RLS**, signed URLs that expire | ⚠️ Unsigned uploads produce **public URLs**; signed uploads need the API secret on a server |
| Office docs (PDF, xlsx, logs) | ✅ any file type | ⚠️ built for images/video; raw files are second-class |
| Free tier | 1 GB storage, 50 MB per file | ~25 credits/month (storage + bandwidth + transforms) |
| Image transforms | Basic | ✅ excellent |
| Backup/export | Same place as data | Separate system to back up |

Office screenshots and client documents are **confidential**. Public CDN links that never expire are the wrong default. Supabase Storage keeps one auth system, one RLS model, one backup story. If image thumbnails ever matter, Supabase has image transforms on paid plans, or Cloudinary can be added later just for images.

**What to build**
- Attach files to **tasks and notes** (drag & drop, or paste a screenshot with ⌘V).
- Pasting an image into a Markdown editor uploads it and inserts `![](attachment:<id>)`; the preview renders it through a signed URL.
- Attachment list on task/note: icon, name, size, uploaded date, download, delete.
- Limits: 25 MB per file (app-side), show storage used in Settings.
- Delete note/task → delete its files (DB trigger queues paths; client removes them).

### 3.2 Git links on tasks (branch / PR)

**Verdict: Yes — high value for daily dev work. Do it in two steps.**

**Step 1 — paste a URL (no tokens, no API)**
- "Add link" on a task → paste any URL. The app recognises:
  - GitHub / GitLab / Bitbucket / Azure DevOps **PR / MR**, **branch**, **commit**, **issue**
  - Anything else → plain link with page title the user types
- Shown as chips: `PR #128 · workhub/api` · `branch feature/OFF-42-reverse-proxy` · `commit a1b2c3d`.
- **Copy branch name** button on every task (Linear-style):
  `feature/OFF-42-reverse-proxy-nginx` — prefix chosen from category (Bug Fix → `fix/`, Feature → `feature/`, else `task/`).
- Search finds tasks by branch name or PR number.

**Step 2 — live status (optional, later)**
- Supabase Edge Function with a GitHub fine-grained token (stored as a function secret, never in the browser) fetches PR state: open / draft / merged / closed, checks status.
- Optional: "When the PR merges, mark the task Done."
- Only worth it if most of your repos are on GitHub — **decision needed** (§10).

### 3.3 Office + personal in one app ("tenant switching")

**Verdict: Yes — call it *Workspaces*. Keep it simple: one user, many workspaces, no sharing.**

- Switcher at the top of the sidebar: `● Office ▾` → `Office`, `Personal`, `+ New workspace`.
- Each workspace has its **own tasks, notes, snippets, categories, saved views, task prefix and accent colour** (Office = blue, Personal = green), so you always know where you are.
- Last-used workspace remembered per device. Keyboard: `⌘1`, `⌘2` to switch.
- Search defaults to the current workspace, with a toggle **"All workspaces"**.
- Export can be per workspace or everything.
- **Not** in scope: inviting other people, roles. RLS stays `user_id = auth.uid()`, so this is safe and cheap. If sharing is ever needed, a `workspace_members` table can be added later without breaking anything.

Why not separate Supabase projects/accounts? Two logins, two backups, no cross-search. Workspaces give the separation without the friction.

---

## 4. Additional proposals (from previous review)

### 4.1 Projects (clients) inside a workspace — recommended
Your titles already encode the client (`Advantis | …`, `Promise.lk | …`). A **Project** field turns that into data:
- `Workspace (Office) → Project (Advantis) → Task`.
- Categories stay as *type of work* (Bug Fix, Feature, BA Support, Meetings).
- Filter / group by project; project page shows its tasks, notes, snippets together ("everything about Advantis").
- Optional per-project repo URL → git links and branch names know the repo.

### 4.2 Task flow
- **Quick-add with shorthand** (Todoist-style), on Tasks page and in ⌘K:
  `Fix invoice parser @advantis #bug !high tomorrow ~2h every mon`
  → project, category, priority, due, estimate, recurrence. Unknown tokens stay in the title.
- **Recurring tasks** (daily standup, weekly report, monthly timesheet). When completed, the next one is created.
- **Task drawer** instead of a full page; **autosave** (debounced 800 ms, "Saved ✓"), no Save button.
- **Short IDs**: `OFF-42`, `ME-7` (per-workspace prefix + counter). Used in branch names and search.
- **Default view = My day / Open**, completed collapsed. Today 38 completed rows push the 1 open task off-screen.
- **Waiting on** field for Blocked tasks (who / what you are blocked on).
- **Bulk actions**: complete, move to tomorrow, set project/category, archive.
- **Schedule (dates + optional time)** — see §4.6.

### 4.6 Scheduling — multi-day tasks and optional times

Today a task has only a due date. Real work needs three more things, all **optional**:

| Need | Example | How it is stored |
|---|---|---|
| A task that takes several days | "Invoice prompt v2" Fri 11 → Mon 14 Dec | `start_date` + `due_date` |
| A task at a set time (meetings, calls, demos) | "Advantis sprint review" today 14:00–15:00 | `start_time` + `end_time` (same day) |
| How much effort it is | 2 days of work, or 45 min | `estimate_minutes` (exists) — `~2d` = 2 × workday hours |

**Rules**
- Nothing is required. A task with no dates is "Anytime". A task with only `due_date` behaves exactly like today.
- `start_date ≤ due_date`. If only one date is set, it is the due date.
- **Time is optional.** No time = all-day. With times on a multi-day task, `start_time` belongs to the start date and `end_time` to the due date (e.g. Mon 14:00 → Tue 12:00).
- `end_time` needs `start_time`; on a single day `end_time > start_time`. A start time alone is fine ("at 15:00").
- **Duration** shown on cards is derived: `2 days`, `1 h`, `Mon → Tue`. **Effort** (`estimate_minutes`) is separate: a 2-day span can be 6 h of effort.
- **Workday hours** setting (Settings, default 8) converts `~1d` to 480 minutes.
- Times are stored without a time zone and shown in the app time zone (today fixed to Asia/Colombo; becomes a Settings value).

**Where it shows**
- **My day** includes a task when today falls between `start_date` and `due_date`, plus anything overdue. Multi-day tasks show `Day 2 of 3`.
- **Timed tasks sort first, by time**, then untimed tasks. A timed task that is happening now is highlighted on Home.
- **Overdue** only when `due_date` (and `end_time`, if set) is in the past — a task in the middle of its span is not overdue.
- **Upcoming** groups by day; a multi-day task appears once at its start with a span badge (`Mon 14 → Wed 16`).
- **Task row / board card:** time pill `14:00–15:00`, or span pill `Fri 11 → Mon 14 · day 2 of 3`, plus effort `~6h` if set.
- **Home → Today** becomes a light agenda: timed items with their times (meetings), then "Anytime today" tasks.
- **Standup summary** lists today's meetings under "Today".
- Recurring tasks keep their time (`Daily standup every weekday 09:30–09:45`).

**Not now:** a full calendar/week grid, reminders/notifications, Google/Outlook calendar sync. (A read-only week view is listed in Phase 5.)

### 4.3 Home
Replace the four stat cards with:
- **Today** list (checkable), overdue first.
- **Standup summary** — Yesterday done / Today planned / Blockers → *Copy as Markdown* (daily and weekly).
- **Pinned** notes & snippets.

### 4.4 Command palette (⌘K) that acts
New task / note / snippet, switch workspace, jump to saved view, copy a snippet directly, copy branch name of current task.

### 4.5 View modes — List / Board / Grid

Two views per page, not four. The choice is remembered per page and per workspace (`localStorage`) and lives in the URL (`?view=board`) so saved views keep it.

| Page | Views | Default |
|---|---|---|
| Tasks | **List** · **Board** | List |
| Notes | **List** · Grid | List |
| Snippets | List · **Grid** | Grid |

**Task board** (inspired by Kanban tools, adapted for one person):
- Same tasks, filters, workspace and project scope as the list — only the layout changes. No new tables.
- **Group by:** Status (default) or Project.
- **Status columns:** Todo → In progress → **Blocked** → Done. Done shows **this week only** (link "Show all completed"). Cancelled hidden.
- **Project columns:** one column per project + "No project"; status shown on the card.
- **Card:** ID (`OFF-44`), title, project or category chip, priority (only if High/Urgent), due pill, PR status, subtask progress, attachment count. No avatars or comment counts.
- **Drag & drop** between columns:
  - → Done: sets `completed_at` (existing logic); Undo toast.
  - → Blocked: small popover asks *Waiting on?* (optional).
  - → In progress: toast offers *Copy branch name*.
- **Order inside a column:** priority, then due date. No manual ordering (avoids a `position` column).
- **Add:** small **+** in each column header opens quick-add with that status / project pre-filled.
- **Keyboard:** arrows move focus between cards/columns, `m` + `1–4` moves the focused card, `e` opens the drawer.
- **Library:** `@dnd-kit/core` + `@dnd-kit/sortable` (accessible, touch + keyboard). Check whether the Settings category drag-reorder can share it.
- **Phone:** columns become horizontal swipe pages (one column per screen, scroll-snap); long-press a card → **Move to…** sheet instead of dragging.

**Grid view for Notes / Snippets:**
- Responsive card grid: `repeat(auto-fill, minmax(300px, 1fr))` → 3 columns desktop, 2 tablet, 1 phone.
- Note card: title, 3-line preview (or first image), project + category chips, updated date; sensitive notes stay masked.
- Snippet card: title, language + project chips, 6-line highlighted preview, **Copy** button, star.
- List view stays dense: one row per item with title, one-line preview and chips.

---

## 5. Data model — draft migration

> Draft only. Final migration will be split into small files and tested on a copy of the DB first.

```sql
-- ============ Phase 1: workspaces ============
create table public.workspaces (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null,
  slug        text not null,                 -- 'office', 'personal'
  task_prefix text not null default 'TSK',   -- 'OFF', 'ME'
  color       text not null default '#1f6feb',
  position    int  not null default 0,
  next_task_number int not null default 1,
  created_at  timestamptz not null default now(),
  unique (user_id, slug),
  unique (user_id, task_prefix)
);
alter table public.workspaces enable row level security;
create policy workspaces_own on public.workspaces
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Add workspace_id everywhere (nullable first, backfill, then NOT NULL)
alter table public.categories add column workspace_id uuid references public.workspaces(id) on delete cascade;
alter table public.notes      add column workspace_id uuid references public.workspaces(id) on delete cascade;
alter table public.snippets   add column workspace_id uuid references public.workspaces(id) on delete cascade;
alter table public.tasks      add column workspace_id uuid references public.workspaces(id) on delete cascade;

-- Backfill: every existing row goes to a new 'Office' workspace
insert into public.workspaces (user_id, name, slug, task_prefix, color)
select distinct user_id, 'Office', 'office', 'OFF', '#1f6feb' from public.tasks
union
select distinct user_id, 'Office', 'office', 'OFF', '#1f6feb' from public.notes
on conflict do nothing;

update public.tasks    t set workspace_id = w.id from public.workspaces w where w.user_id = t.user_id and w.slug = 'office';
update public.notes    t set workspace_id = w.id from public.workspaces w where w.user_id = t.user_id and w.slug = 'office';
update public.snippets t set workspace_id = w.id from public.workspaces w where w.user_id = t.user_id and w.slug = 'office';
update public.categories t set workspace_id = w.id from public.workspaces w where w.user_id = t.user_id and w.slug = 'office';
-- then: alter column workspace_id set not null; add (user_id, workspace_id, updated_at) indexes

-- Short task numbers: OFF-42
alter table public.tasks add column number int;
-- trigger: on insert, number := workspaces.next_task_number, then increment (row-locked)
-- backfill existing tasks by created_at order
create unique index tasks_workspace_number_idx on public.tasks (workspace_id, number);

-- ============ Phase 1: projects (optional but recommended) ============
create table public.projects (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name         text not null,
  color        text not null default '#64748b',
  repo_url     text,                      -- default repo for branch/PR links
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  unique (workspace_id, name)
);
alter table public.tasks    add column project_id uuid references public.projects(id) on delete set null;
alter table public.notes    add column project_id uuid references public.projects(id) on delete set null;
alter table public.snippets add column project_id uuid references public.projects(id) on delete set null;

-- ============ Phase 2: git / external links ============
create type public.link_kind as enum ('pull_request', 'branch', 'commit', 'issue', 'url');
create type public.link_provider as enum ('github', 'gitlab', 'bitbucket', 'azure_devops', 'other');

create table public.task_links (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  task_id    uuid not null references public.tasks(id) on delete cascade,
  url        text not null,
  kind       public.link_kind not null default 'url',
  provider   public.link_provider not null default 'other',
  repo       text,            -- 'workhub/api'
  ref        text,            -- '128' | 'feature/OFF-42-x' | 'a1b2c3d'
  title      text,
  status     text,            -- 'open' | 'merged' | 'closed' (Phase 2b, from Edge Function)
  status_checked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (task_id, url)
);
-- RLS: user_id = auth.uid()

-- ============ Phase 2: recurrence ============
alter table public.tasks add column recurrence jsonb;     -- {"freq":"weekly","interval":1,"byweekday":["mo"]}
alter table public.tasks add column recurrence_parent_id uuid references public.tasks(id) on delete set null;
alter table public.tasks add column waiting_on text;
alter table public.tasks add column subtasks jsonb not null default '[]'; -- move out of description HTML comment

-- ============ Phase 2: scheduling (all optional) ============
alter table public.tasks add column start_date date;      -- null = single-day / due-only task
alter table public.tasks add column start_time time;      -- null = all-day
alter table public.tasks add column end_time   time;      -- applies to due_date
alter table public.tasks add constraint tasks_date_range_check
  check (start_date is null or due_date is null or start_date <= due_date);
alter table public.tasks add constraint tasks_time_check
  check (end_time is null or start_time is not null);
alter table public.tasks add constraint tasks_same_day_time_check
  check (end_time is null or coalesce(start_date, due_date) <> due_date or end_time > start_time);
create index tasks_user_schedule_idx on public.tasks (user_id, workspace_id, due_date, start_date);
-- workday hours for "~2d" estimates live in user preferences (Settings), default 8

-- ============ Phase 3: attachments ============
-- Storage bucket 'attachments' (private). Object path: {user_id}/{workspace_id}/{uuid}-{filename}
create table public.attachments (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  owner_type   text not null check (owner_type in ('task', 'note')),
  owner_id     uuid not null,
  storage_path text not null unique,
  file_name    text not null,
  mime_type    text,
  size_bytes   bigint not null check (size_bytes <= 26214400),  -- 25 MB
  created_at   timestamptz not null default now()
);
-- RLS on table: user_id = auth.uid()
-- Storage policy: (storage.foldername(name))[1] = auth.uid()::text

-- ============ Phase 1: sensitive notes ============
alter table public.notes add column is_sensitive boolean not null default false;
```

Data-safety fixes (Phase 0) also add: delete trigger cleaning `task_resources`, and an RPC `set_task_resources(task_id, resources jsonb)` that replaces links in one transaction.

---

## 6. UI drafts

Mockups (desktop, light theme): [Developer Hub UI suggestions canvas](https://claude.ai/artifact/23UhE8EiQqZc1aAmr7y6HH)

### 6.0 Mobile responsive rules (apply to every screen)

Breakpoints follow Tailwind: phone `< 768px`, tablet `768–1023px`, desktop `≥ 1024px`.

| Element | Desktop | Phone |
|---|---|---|
| Sidebar | Permanent, 240px | Hamburger drawer (already exists); **workspace switcher at the top of the drawer** and in the header |
| Header search | Full field + ⌘K chip | Search icon → full-screen search sheet |
| Quick-add | Inline bar above list | Floating **+** button → bottom sheet with the same shorthand input and chips |
| Task list rows | One line of meta (project, category, git chips) | Title + due on line 1; project · category on line 2; git/attachment chips collapse to icon counts |
| View tabs (My day, Upcoming…) | Tab row | Horizontally scrollable pill row |
| Task board | All columns side by side | One column per screen, swipe with scroll-snap; long-press card → **Move to…** sheet |
| Notes / Snippets grid | 3 columns | 1 column (2 on tablet) |
| Filters / Group / Save view | Buttons beside tabs | One **Filters** button → bottom sheet |
| Bulk actions | Dark bar above list | Long-press a row to enter select mode; action bar pinned to bottom |
| Task drawer | Right-side panel, list stays visible | **Full-screen sheet** with a back arrow; same autosave |
| Field grid in drawer | 3 columns | 2 columns, then 1 below 380px |
| Home | Standup full width, Today + Pinned side by side | Everything stacks: Standup → Today → Pinned |
| Command palette | Centered dialog | Full-screen sheet; keyboard shortcuts hidden |
| Keyboard shortcut hints | Shown | Hidden (touch) |
| Attachments | Drag & drop + paste | "Attach" opens camera / photo library / files |
| Touch targets | — | Minimum 44 × 44px for checkboxes, row actions, chips that act |
| Tables / long code | — | Scroll inside their own box (`overflow-x: auto`), never the page |

Acceptance for every phase: usable at **375px wide** (iPhone SE/mini) with no horizontal page scroll, no text clipped, and every action reachable without a keyboard.

### 6.1 Sidebar with workspace switcher
```
┌──────────────────────────┐
│ ● Office            ▾    │  ← click: Office / Personal / + New   (⌘1 ⌘2)
├──────────────────────────┤
│ ⌂ Home                   │
│ ☰ Tasks              3   │
│ ▤ Notes             11   │
│ ‹› Snippets           9   │
│                          │
│ PROJECTS                 │
│   ● Advantis         2   │
│   ● Promise.lk       1   │
│   ● LB Finance           │
│                          │
│ SAVED VIEWS              │
│   Blocked · High+        │
│   This week              │
├──────────────────────────┤
│ ⚙ Settings      ☾  ⎋     │
└──────────────────────────┘
```
Accent colour of the whole app follows the workspace (subtle: active nav pill + switcher dot).

### 6.2 Tasks list
```
Tasks                                              [ + New task ]
┌──────────────────────────────────────────────────────────────┐
│ + Fix invoice parser @advantis #bug !high tomorrow           │  quick add
│   [Advantis] [Bug Fix] [High] [Due Sun 13 Dec]     ↵ add     │  parsed chips
└──────────────────────────────────────────────────────────────┘
 My day 3 │ Upcoming 5 │ Blocked 1 │ All open 9 │ Completed      Filters · Group: Due

 OVERDUE · 1
 ☐ OFF-41  Reverse proxy (Nginx) local      Promise.lk · Testing · Blocked   23 Nov
           waiting on: infra team   ⎇ feature/OFF-41-reverse-proxy   PR #12 ● open
 TODAY · 2
 ☐ OFF-44  Invoice prompt v2                 Advantis · Feature   ◷ 0:42      Today
 ☐ ME-7    Renew passport appointment        (Personal workspace shows only when "All")

 COMPLETED TODAY · 1                                                     Show ▸
```

### 6.3 Task drawer (autosave)
```
┌───────────────────────────────── OFF-41 ── Saved ✓ ─ ⤢ ─ × ┐
│ Reverse proxy (Nginx) local                                │
│ Status  Blocked ▾    Priority Medium ▾   Repeats Never ▾   │
│ Project Promise.lk ▾ Category Testing ▾  Effort ~6h        │
│ When    Mon 14 Dec → Tue 15 Dec · 2 days   [+ Add time]    │
│ Waiting on  infra team                                     │
│                                                            │
│ GIT                                     [⎘ Copy branch]    │
│  ⎇ feature/OFF-41-reverse-proxy-nginx                      │
│  ⇅ PR #12 · promise/web · open              [+ Add link]   │
│                                                            │
│ SUBTASKS 1/3                                               │
│  ☑ Install nginx locally                                   │
│  ☐ Map /api to :4001                                       │
│  ☐ Document in runbook                                     │
│                                                            │
│ DESCRIPTION  (Markdown, paste images here)                 │
│                                                            │
│ ATTACHMENTS                                 [+ Attach]     │
│  ▣ nginx.conf          2 KB   ↓  ×                         │
│  ▣ error-screenshot.png 340 KB ↓  ×                        │
│                                                            │
│ LINKED  Note · Reverse proxy runbook   Snippet · ngrok     │
└────────────────────────────────────────────────────────────┘
```

### 6.4 Home
```
Saturday, 12 Dec 2026 · Office                      [+ Task] [+ Note]
┌ STANDUP ─────────────────────────────── Daily|Weekly  Copy MD ┐
│ Yesterday ✓            Today                 Blockers          │
│ • AOE JS support       • Invoice prompt v2   • Reverse proxy   │
│ • Delmege demo         • OFF-41 follow-up      (infra team)    │
└────────────────────────────────────────────────────────────────┘
┌ TODAY ───────────────────────────┐ ┌ PINNED ──────────────────┐
│ ☐ Reverse proxy (Nginx)  Overdue │ │ Note · Release checklist │
│ ☐ Invoice prompt v2      Today   │ │ Snippet · ngrok http 4001│
└──────────────────────────────────┘ └──────────────────────────┘
```

### 6.4b Task board
```
Tasks   [ List | Board ]   Group: Status ▾   Project: All ▾
┌ TODO · 2 ──── + ┐┌ IN PROGRESS · 1 + ┐┌ BLOCKED · 1 ── + ┐┌ DONE · THIS WEEK 3 ┐
│ OFF-45          ││ OFF-44            ││ OFF-41           ││ OFF-40 ✓          │
│ SLT bill totals ││ Invoice prompt v2 ││ Reverse proxy    ││ Delmege demo      │
│ LB Finance  Today│ Advantis   High   ││ Promise.lk       ││ OFF-39 ✓          │
│ ⎇ fix/OFF-45…   ││ PR #31 draft · 1/3││ waiting: infra   ││ AOE JS support    │
│ OFF-46 ↻        ││                   ││ PR #12 open      ││ Show all (38) →   │
└─────────────────┘└───────────────────┘└──────────────────┘└───────────────────┘
```

### 6.4c Snippets grid with view toggle
```
Snippets   [ List | Grid ]   Language ▾  Project ▾  ★
┌ Invoice prompt V1 ────── ☆ ┐┌ Merge document to table ─ ☆ ┐┌ SLT bill prompt ──── ☆ ┐
│ JavaScript · Advantis      ││ JavaScript · Advantis       ││ Text · LB Finance      │
│ function main(input) {     ││ function main(input) {      ││ Extract every charge…  │
│   // HOW TO DEPLOY …       ││   const category = …        ││ For each line return…  │
│                    [Copy]  ││                     [Copy]  ││                [Copy]  │
└────────────────────────────┘└─────────────────────────────┘└────────────────────────┘
```

### 6.5 Quick-add grammar (draft)

| Token | Meaning | Example |
|---|---|---|
| `@name` | Project (fuzzy match) | `@advantis` |
| `#name` | Category | `#bug`, `#ba` |
| `!low` `!med` `!high` `!urgent` / `!1`–`!4` | Priority | `!high` |
| `today` `tomorrow` `mon`…`sun` `next week` `13 dec` `in 3 days` | Due date | `fri` |
| `mon-wed` `14-16 dec` `today-fri` / `for 2d` | Date range (start → due) | `mon-tue` |
| `at 15:00` `at 3pm` `10:00-11:00` `10-11am` | Time (optional) | `14:00-15:00` |
| `~30m` `~2h` `~1d` | Effort estimate (`d` = workday hours) | `~45m` |
| `every day` / `every weekday` / `every mon` / `every month` | Recurrence | `every weekday` |
| `^personal` | Workspace (override current) | `^personal` |

Parsing happens client-side with live chips; `Tab` opens fields to correct anything.

---

## 7. Security & privacy items

1. **Sensitive notes.** The *Tenant Info* note shows IDs/keys in previews on Home and Notes. Add `is_sensitive`:
   - Previews show `•••• hidden` and the note is excluded from Home "Recent".
   - Body is blurred until you click **Reveal** (per session).
   - Long term: keep real secrets in a password manager; notes hold *where* to find them.
2. Attachments: private bucket, signed URLs (5 min), path prefixed by `user_id`.
3. Git status tokens live only in a Supabase Edge Function secret.
4. Validate the `?next=` redirect after login is a relative path.
5. Keep public sign-ups disabled (README already says so).

---

## 8. Phased roadmap

Each phase is shippable on its own. Rough effort for one developer, evenings.

### Phase 0 — Safety (≈ 2–3 days) **do first**
- Paginate initial load beyond 1,000 rows; export reads straight from DB.
- Import matches by `id` first, then title; keep `completed_at`, `archived_at`, resources.
- `set_task_resources` RPC (atomic); cleanup trigger for deleted notes/snippets.
- Surface ignored errors (seed, import replace).
- Add ESLint + `tsc --noEmit` + Vitest for `dates`, `completedTasks`, import merge; GitHub Action on push.

**Done when:** export of a DB with 1,500 tasks contains 1,500 tasks; import round-trip is lossless.

### Phase 1 — Workspaces, projects, sensitive notes (≈ 4–5 days)
- Migration + backfill to "Office"; create "Personal".
- Sidebar switcher, per-workspace accent, `⌘1/⌘2`, remembered per device.
- All queries scoped by `workspace_id`; search toggle "All workspaces".
- Projects CRUD in Settings; project field on task/note/snippet; group/filter by project.
- Short task IDs (`OFF-42`).
- `is_sensitive` notes.

**Done when:** switching workspace changes every list, count and search in < 200 ms with no reload.

### Phase 2 — Daily flow + git links (≈ 5–6 days)
- Task drawer with autosave; full page kept for deep links.
- Default view My day / Open; completed collapsed.
- Quick-add grammar; recurring tasks; `waiting_on`; subtasks moved to `jsonb` column.
- **Scheduling:** start date, optional start/end time, effort in m/h/d; "When" picker; My day/overdue/Upcoming rules from §4.6; agenda on Home.
- Git links (paste URL, parse, chips) + Copy branch name.
- Bulk actions; keyboard shortcuts (`j/k/x/e/n`).
- **Board view** (List | Board toggle, group by status or project, drag between columns with `@dnd-kit`, Move-to sheet on phone).

**Done when:** a task can be created, linked to a PR and branch, and completed without touching the mouse; dragging a card to Done in Board view completes it and Undo restores it.

### Phase 3 — Attachments (≈ 3 days)
- Private `attachments` bucket + table + policies.
- Drag/drop and paste-to-upload on tasks and notes; inline images in Markdown preview.
- Storage usage in Settings; file cleanup on delete.

### Phase 4 — Home & palette (≈ 3 days)
- Standup summary (daily/weekly, copy as Markdown).
- ⌘K actions (create, switch workspace, copy snippet, copy branch).
- Pinned items.
- **List / Grid toggle** on Notes and Snippets (shared `ViewToggle` component, remembered per page + workspace).

### Phase 5 — Optional
- GitHub PR status via Edge Function; auto-complete task on merge.
- Time tracking (timer + log, uses `estimate_minutes`).
- Read-only **Week view** (timed tasks on a 7-day grid, multi-day tasks as bars); `.ics` export of timed tasks.
- PWA (installable, offline read).
- Scheduled DB backups (GitHub Action → `pg_dump` to private storage).
- Move data layer to TanStack Query; server-side filtering.

---

## 9. Explicitly *not* doing (to stay simple)

- Multi-user / team sharing, roles, comments.
- Sprints, story points, Gantt, swimlanes, WIP limits, manual card ordering. (A simple Board *view* is in Phase 2.)
- Cloudinary or any second storage provider.
- Custom fields builder.
- Notifications/email reminders (maybe later as a daily digest).

---

## 10. Decisions needed from you before implementation

1. **Projects** — add a Project field (recommended), or keep client names in titles?
2. **Git hosting** — mostly GitHub? GitLab / Bitbucket / Azure DevOps too? (decides whether Phase 5 PR status is worth it)
3. **Branch name format** — `feature/OFF-42-short-title` OK? Prefix per category?
4. **Workspace names/prefixes** — `Office (OFF)` + `Personal (ME)`?
5. **Attachments** — Supabase Storage (recommended) vs Cloudinary — confirm.
6. **Default Tasks view** — My day, or All open?
7. **Order** — Phase 0 → 1 → 2 → 3 → 4 as above, or pull attachments/git earlier?
8. **Workday hours** — 8 h for `~1d` estimates? Should weekends count inside a multi-day span ("day 2 of 3")?

---

## 11. Risks

| Risk | Mitigation |
|---|---|
| Workspace migration touches every table | Run on a Supabase branch / copy first; nullable → backfill → NOT NULL; export JSON before running |
| Free tier limits (500 MB DB, 1 GB storage) | Storage meter in Settings; 25 MB file cap; compress pasted screenshots client-side |
| Free project pauses after inactivity | Scheduled backup job doubles as keep-alive |
| Quick-add mis-parses titles | Live chips show what was parsed; `\` escapes a token; unknown tokens stay in title |
| Time zone confusion with timed tasks | Store date + time without zone, show in one app time zone; add a zone setting before any calendar sync |
| Autosave overwrites | Debounce + `updated_at` check; on conflict show "Changed elsewhere — reload?" |
