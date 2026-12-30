# UIT Match

## Private preview branch

The local app retains SQLite. The default protected preview uses PostgreSQL, fictional addresses, a simulated inbox and built-in illustrations. Leave UIT_MAIL_MODE unset there.

For a separate owner-only mailbox test, use a fresh isolated Neon project and protected Preview with its own gate and runtime credentials. Apply server/migrations/owner-mail-only.sql as migration owner after 001 and 002, before any requests. This changes the database marker to version 2 and permits only one pseudonymous account. Never apply this to the existing preview.

Set server-only Preview variables UIT_MAIL_MODE=owner-only, UIT_MAIL_TO (one approved lowercase test inbox), UIT_MAIL_FROM (verified lowercase sender), and UIT_MAIL_SEND_KEY (domain-restricted Resend sending key). Keep UIT_MAIL_ENABLED unset. Verify free allowances and sender authorization first. Confirm receipt directly in the approved inbox before testing signup. Provider acceptance alone cannot establish receipt. This mode disables simulated verification and confers no campus or admin status. Run npm run test:owner-mail with UIT_TEST_PG_BIN for a disposable local test with mocked delivery.

Run `npm ci`, `npm run build`, `npm run build:preview` and `npm run check:preview`. With UIT_TEST_PG_BIN set to the local PostgreSQL 17 bin directory, run `npm run test:postgres` and `npm run test:preview`. These create disposable clusters. The latter checks the manifest and exercises the prepared app in Chrome.

Deploy only the isolated directory identified by work/preview-path.txt. Never publish the workspace or its unrestricted public assets. The preview uses a new procedural heart and the original hand plate documented in CHECKPOINT.md. No inherited model or tissue map is included.

Before upload, verify owner-only Vercel Hobby access, Standard Protection and a previous deployment on the existing UIT Match project. A [first deployment goes to production](https://vercel.com/docs/deployments/environments), so stop if a fresh project is required. Use only a new [Neon Free](https://neon.com/pricing) project in Singapore and a new empty database named uit_match_preview. Apply the two numbered SQL migrations as migration owner in order. Enable login for the restricted SQL role uit_preview_runtime with a separately generated password via a secure prompt. Never use an owner connection in the app.

Use only sensitive project-scoped Preview variables UIT_PREVIEW_PROJECT (matching VERCEL_PROJECT_ID), UIT_PREVIEW_DB_HOST (specific pooled Singapore host), UIT_PREVIEW_DATABASE_URL (runtime role only) and UIT_PREVIEW_GATE (independent random 32-byte base64url code). No real mail or Blob variables. Keep secrets out of source, CLI arguments and logs. The package checks the environment and requires its generated deployment host. Confirm anonymous denial for root, assets, API and media before any synthetic sessions. Verify the hosted workflow and charges separately. Stop at sign-in, paid terms, shared credentials or public exposure.

A local campus dating web app for the University of Information Technology. Read [the local test results and launch gates](READINESS.md) for setup, privacy boundaries, verification status, visual assets and launch blockers. The feature notes below describe the original application.

## Quick start

Use Node 24. From the workspace root run `npm ci` and `npm run dev`, then open <http://127.0.0.1:5173/>. The API runs on port 4000. Do not reset or seed an existing database.

Run `npm test` for isolated API tests. Run `npm run build` then `npm run preview:local` for fictional profiles at <http://127.0.0.1:4178/>. Real email requires an authorized sender. This local build refuses serverless or whole-database Blob persistence.

## The base app

- **Campus-only signup.** Registration is rejected unless the address ends in `@uit.edu.mm` or
  `@student.uit.edu.mm`. Set `ALLOWED_EMAIL_DOMAINS` to run it for another university.
- **Profiles** with photos, major, study year, bio and interests.
- **Swipe deck** — drag a card, use the buttons, or the arrow keys. Mutual likes create a match.
- **Chat** on every match, with unread counts.
- **Safety**: block, report and unmatch.

## Free Time Match

Students fill in the UIT lecture grid — six periods plus lunch — marking when they have no class.
Only the overlap is ever shown to someone else.

### On a profile card

```
Zin Mar Oo, 21
Business Information Systems · Year 3          ❤️ 63%
🎓 Both year 3   ☕ Coffee
🕐 5 overlapping free periods · Weekday lunch breaks
```

The compatibility percentage blends the signals the app already had with the new one:

| Factor | Weight |
| --- | --- |
| Shared interests | 35% |
| Major and study year | 15% |
| Age proximity | 10% |
| Same university | 10% |
| Overlapping free time | 30% |

If either person has Free Time Match switched off, the free-time weight is redistributed across the
other factors rather than scoring that person a zero.

### Plan a Date

After a mutual match, either person can open **Plan a date**, pick from ☕ Coffee, 🍕 Food, 🎬 Movie,
🚶 Campus walk, 📚 Study together, 🎮 Gaming or 🎨 University event, and get ideas ranked by their
shared interests, when they are both free, their budget, and whether they prefer on-campus or nearby.
Suggesting an idea posts it into the chat, and the other person accepts or declines.

## Privacy model

The timetable is the most sensitive thing in the app, so access to it is tiered:

| Who is asking | What they get |
| --- | --- |
| You | Your own grid, editable |
| Anyone browsing your card | A **count** of periods you both have free, plus a coarse hint like "Weekday lunch breaks" |
| Someone you have matched with | The specific periods you have **in common** |
| Anyone at all | Never your full timetable |

- There is no endpoint that returns another user's availability rows. `overlapCells()` computes the
  intersection server-side and only the intersection ever leaves the process.
- Even the coarse hint is derived from the intersection, so it cannot describe a time when only one
  of you is free.
- Turning Free Time Match off removes you from comparison in both directions immediately.
- Date ideas describe a *kind* of place ("a tea shop near the gate"), never an address. The app has no
  location tracking and none was added.

## Architecture

The two workspaces use Node SQLite, scrypt password hashing and Sharp image processing.

```
server/src
  config.js          domains, majors, interests, days, slots, activities, budgets
  db.js              schema + additive migrations
  auth.js            scrypt hashing, campus email check, revocable sessions
  freetime.js        timetable storage, overlap intersection, privacy tiers
  compatibility.js   scoring + the chips shown on a card
  dateideas.js       activity catalogue + ranking
  routes/            auth · profile (incl. availability) · discover · matches
  seed.js            clears the database (never creates fake students)

web/src
  pages/             AuthPage · OnboardingPage · DiscoverPage · MatchesPage
                     ChatPage · FreeTimePage · ProfilePage
  components/        SwipeCard · MatchModal · AvailabilityGrid · PlanDatePanel · NavBar
  entrance/          cinematic intro
```

Free Time Match was added to the existing schema additively — two new tables (`availability`,
`date_plans`) and three new `profiles` columns applied through `ensureColumn()`. No existing table was
restructured.

### API

| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/api/auth/signup` · `/login` · `/logout` | UIT domains only |
| `GET` | `/api/auth/me` | current user + profile |
| `GET`/`PUT` | `/api/profile/me` | create and edit profile |
| `POST`/`DELETE` | `/api/profile/photos` | upload, max 6 |
| `GET`/`PUT` | `/api/profile/availability` | **your own** timetable and settings |
| `GET` | `/api/discover` | deck with compatibility + overlap count |
| `POST` | `/api/swipes` | like / pass / superlike, returns a match |
| `GET` | `/api/matches` · `/api/matches/:id` | detail reveals shared slots |
| `GET`/`POST` | `/api/matches/:id/messages` | short-polled |
| `GET` | `/api/matches/:id/date-ideas` | `?activity=&budget=&venue=` |
| `POST` | `/api/matches/:id/plans` · `/api/plans/:id/respond` | propose / accept / decline |
| `POST` | `/api/blocks` · `/api/reports` | safety |

## Known limitations

Chat uses short polling. Campus email ownership remains unverified. See [the checkpoint notes](CHECKPOINT.md#before-launch) before using real accounts.
