# Knowledge Transfer — BookYourAccountant

> A single onboarding document for a new engineer joining the **BookYourAccountant**
> rebuild. Read this top to bottom once (~30 minutes); afterwards use it as a map to
> the deeper docs. Everything here is drawn from the code as it stands on
> **2026-08-10** — where a number can drift (test counts, "% built"), it is marked as
> a snapshot, not a promise.

---

## 1. What the product is (in plain English)

**BookYourAccountant (BYA)** is a marketplace that connects Indian small businesses
(**MSMEs** — Micro, Small & Medium Enterprises) with **verified accountants**.

A business posts a piece of accounting work (bookkeeping, GST filing, payroll, an audit,
etc.); a verified accountant claims it, does it against a standard checklist, and gets
paid. The platform sits in the middle and handles:

- **Real money** — payments and payouts through **Razorpay** (India's Stripe).
- **Statutory maths** — Indian tax deductions (**TDS**), goods-and-services tax (**GST**),
  platform fees — all of which have legally-defined formulas.
- **Sensitive identity data (KYC)** — PAN numbers, bank details — which must be
  encrypted and kept inside India (the **DPDP** data-residency law).

Because real money and tax law are involved, correctness matters more than speed here.
A rounding bug is a financial defect, not a cosmetic one.

### Who the users are (three roles)

The system has exactly **three roles** (`packages/shared/src/schemas/user.ts` →
`USER_ROLES`):

| Role         | Who                     | Can do                                                                   |
| ------------ | ----------------------- | ------------------------------------------------------------------------ |
| `business`   | An MSME owner           | Post work, pay, track it, see a financial dashboard (MIS)                |
| `accountant` | A qualified accountant  | Pass a qualifying exam → get verified → claim & complete work → get paid |
| `admin`      | The BYA operations team | Verify accountants, resolve disputes, manage config. **Out-of-band**     |

`business` and `accountant` are **self-assignable** at sign-up; `admin` is never
self-assigned (`SELF_ASSIGNABLE_ROLES`). Roles are re-checked from the database on
**every** request — never trusted from the token alone.

---

## 2. The one thing you must understand before writing code

This repo is **a rebuild of a live production system**. The old app still serves paying
customers today. We are **replacing it, not redesigning it**.

There is a **PRIME DIRECTIVE**, spelled out in full in `CLAUDE.md`:

> **Do not drop a single feature.** Every feature the legacy app has must exist in the
> rebuild, or be dropped by an explicit, written, dated decision — **never by omission.**

The authority for "what the legacy app does" is a 23-section catalogue called
`FEATURE-INVENTORY.md` (it lives in the sibling `../BYA& Keiri/` folder — the frozen
legacy source). That file is the **parity contract**. If something is in it and not in the
rebuild, the rebuild is not done.

**The trap that will actually bite you:** the features most likely to be lost are the ones
that _don't currently work_ in the live app — code that was fully built but left
unreachable (no button points at it). You cannot find those by clicking around the live
app; you find them only by reading the inventory. So: **when in doubt, check the
inventory before assuming a feature doesn't exist.**

**Retention policy:** nothing is deleted during the rebuild. Even code that looks dead is
kept until one dedicated clean-up pass _after_ parity is reached. So you will not be asked
to delete legacy things — you carry them forward.

You do **not** need to memorise the inventory. You need to know it exists, that it is the
source of truth, and that "we forgot" is never an acceptable reason a feature is missing.

---

## 3. How we work here: vertical slices

**Build one area completely end-to-end — backend, frontend, a screen that opens in a
browser and works — before starting the next.** Do _not_ build horizontal layers (all the
APIs first, with nothing clickable).

And critically:

> **A slice is not done when it compiles. It is done when you have opened it in a browser
> and watched it work.**

This sounds obvious but it is the single most repeated lesson in this codebase (see §11).
A fully green test suite has **twice** coexisted with something completely broken — an API
that couldn't serve a single database request, and a marketing page that crashed on load.
Both passed CI. Neither worked. Running the real thing is not optional here.

---

## 4. Tech stack at a glance

| Layer           | Choice                                                                      |
| --------------- | --------------------------------------------------------------------------- |
| Language        | TypeScript (strict), Node 22+                                               |
| Package manager | **pnpm** workspaces + **Turborepo** (monorepo)                              |
| API             | **Fastify** 5 + **Mongoose** 9 → **MongoDB Atlas** (Mumbai region)          |
| Auth            | First-party **phone OTP + JWT** (HS256) + rotating refresh tokens           |
| Marketing site  | **Next.js** (SSR, for SEO) — `apps/web`                                     |
| Product app     | **Vite + React 19** SPA (also the **Capacitor** mobile source) — `apps/app` |
| Shared contract | **Zod** schemas + domain constants — `packages/shared`                      |
| Payments        | **Razorpay**                                                                |
| File storage    | **AWS S3** (presigned uploads)                                              |
| Notifications   | SMTP (email) / WhatsApp Cloud API / MSG91 (SMS)                             |
| Styling         | Tailwind CSS + a shared design-token package (`packages/ui`)                |
| Tests           | **Vitest**                                                                  |

> **Note on history:** the app used to run on **Firebase** (Auth + Firestore). Firebase is
> now **fully removed** — auth is first-party, data is in MongoDB Atlas. If you see
> "Firebase" in older docs or comments, it is historical. The identity field that used to
> be `firebaseUid` is now **`authUid`** everywhere.

---

## 5. Monorepo layout

```
bookyouraccountant/
├── apps/
│   ├── api/      Fastify API — the backend, MongoDB Atlas
│   ├── app/      Vite React SPA — the authenticated product (+ Capacitor mobile)
│   └── web/      Next.js — the public marketing site (SEO)
├── packages/
│   ├── shared/   Zod schemas + domain engines + all reference data  ← the contract
│   ├── ui/       design tokens, Tailwind preset, shared components
│   └── config/   eslint / tsconfig / tailwind presets
├── docs/         specs & plans for individual slices
├── CLAUDE.md         ← the master working-context doc (read this second)
├── COVERAGE.md       ← honest "what's built vs not" map
├── OPEN-ITEMS.md     ← known gaps & traps
├── PARITY-CHECKLIST.md
├── FIRESTORE-RULES-PARITY.md  ← the security-layer rebuild tracker
└── README.md
```

**Why two frontends?** They have opposite requirements and cannot be merged:

- The **marketing site** (`apps/web`) must be crawlable by Google → needs server-side
  rendering → **Next.js**.
- The **product** (`apps/app`) must ship as a static bundle inside a mobile app →
  **Capacitor** needs a static Vite build. Its logged-in pages are `noindex` anyway.

**`packages/shared` is the most important package.** It holds the _one_ copy of every Zod
schema, every pricing table, every SOP checklist, and every piece of reference data —
imported by the API **and** both frontends. This structurally prevents the client/server
drift that plagued the legacy code. When the API and a client need to agree on a shape,
that shape lives in `shared`.

> ⚠️ **`@bya/shared` resolves to its built `dist/`, not `src/`.** If you edit a shared file
> and re-run API tests, you are testing the _previous_ build. Run
> `pnpm --filter @bya/shared build` first, or just run `pnpm test` from the repo root
> (which builds first). This has caused a real false-pass before.

---

## 6. The API: how a request flows

The API (`apps/api`) is organised **layer-first**. A request moves through fixed layers,
each with one job. The rule that keeps it testable: **only models & repositories import
Mongoose; services hold the business rules; controllers are thin; routes only declare.**

```
HTTP request
   │
   ▼
routes/        declare the URL + which guard (preHandler) protects it
   │           e.g. apps/api/src/routes/accountants.routes.ts
   ▼
middlewares/   auth (verify JWT, load user, check role/blocked), validate body, handle errors
   │
   ▼
controllers/   thin: parse the request, call a service, shape the response
   │           e.g. controllers/accountants.controller.ts
   ▼
services/      ALL the business rules & authorization guards live here
   │           e.g. services/accountants.service.ts
   ▼
repositories/  the ONLY place that talks to Mongo (Mongoose queries)
   │           e.g. repositories/accountants.repository.ts
   ▼
models/        Mongoose schemas — the shape at rest
               e.g. models/accountant.model.ts
```

Supporting folders in `apps/api/src`:

| Folder          | What                                                                      |
| --------------- | ------------------------------------------------------------------------- |
| `config/`       | env parsing (`env.ts`), db connection (`db.ts`), logger (`logger.ts`)     |
| `integrations/` | the external-world adapters — S3, Razorpay, notifier, KMS, token verifier |
| `constants/`    | named constants (auth numbers, prefixes, limits) — never inline literals  |
| `helpers/`      | small pure utilities (crypto, jwt, …)                                     |
| `errors/`       | the `AppError` hierarchy and status→code mapping                          |
| `loaders/`      | composition wiring (building the integration adapters from env)           |
| `data/`         | the exam bank (server-only — it holds the answer key)                     |
| `security/`     | `denials.test.ts` — the authorization test suite (see §8)                 |

All routes are prefixed **`/v1`** (`API_V1_PREFIX`). Hitting `/` returns a self-describing
index of every endpoint; `/health` returns 200 when the DB is connected, **503 when it is
not** (a health check that cannot fail is the same as no check).

### The layers you'll add code to most

When you build a new endpoint you typically touch, in order: a **model** (if it's a new
collection) → a **repository** method → a **service** method (with its guard + a denial
test) → a **controller** handler → a **route** declaration → and usually a **Zod schema**
in `packages/shared`.

---

## 7. How authentication works (first-party OTP + JWT)

There is no third-party auth provider. The flow, all in `apps/api/src` (`auth.routes.ts`,
`auth.service.ts`, `integrations/token-verifier.ts`):

1. **`POST /v1/auth/otp/request`** — user submits their phone number. The server generates
   a 6-digit OTP, stores only a **salted hash** of it (never the plaintext), and sends it
   over SMS via **MSG91**. Rate-limited per phone (max 5/hour) _and_ per IP.
2. **`POST /v1/auth/otp/verify`** — user submits phone + OTP. On match, the server mints:
   - a short-lived **access token** — a signed **JWT** (HS256, 15-min life), sent on every
     later request as `Authorization: Bearer <token>`;
   - a long-lived **refresh token** — a 256-bit random string, returned once and stored
     only as a **sha256 hash**, TTL-indexed so Mongo expires it.
3. **`POST /v1/auth/refresh`** — swaps a valid refresh token for a new access token and a
   new refresh token (rotation). If a token is **reused** (a sign of theft), the whole
   token _family_ is revoked.
4. **`POST /v1/auth/logout`** — ends the session.

**Local-dev shortcut:** set `AUTH_DEV_ECHO_OTP=true` and the OTP is returned in the
`/otp/request` response, so you can sign in locally with no MSG91 account. Boot **refuses**
this flag under `NODE_ENV=production` — an echoed OTP is a full auth bypass.

Two secrets matter: `JWT_SECRET` (required, ≥32 chars — signs every token) and the MSG91
credentials (optional in dev thanks to the echo flag).

---

## 8. The security model — and its core risk

This is the part of the project most worth understanding deeply, because it is where the
rebuild is genuinely _risky_.

The legacy app had **two** lines of defence:

1. application code, **and**
2. **`firestore.rules`** — Firestore security rules that encoded real business logic (who
   can change what, which fields are immutable, experience-tier gating).

**Moving to a Node API deletes the second layer.** So the rule is:

> Every rule in the legacy `firestore.rules` is re-implemented as an explicit
> **service-layer guard**, each with a **unit test that asserts the denial** — i.e. a test
> that _attempts the attack_ and confirms it fails. This is a tracked deliverable, not a
> side effect of writing endpoints.

Those denial tests live in `apps/api/src/security/denials.test.ts`, and the tracker for
which rules have been rebuilt is `FIRESTORE-RULES-PARITY.md`.

There is a tool that proves the guards actually work: **`bash apps/api/scripts/verify-guards.sh`**.
It deliberately breaks each guard, confirms the corresponding test now fails, then restores
the file. Run it whenever you touch a guard. (It has repeatedly caught guards that were
"decorative" — passing tests that would have passed even with the guard deleted, because a
different layer was silently doing the work.)

**Two data-protection wins the rebuild already banked** (both were accepted risks in the
live app): accountant bank details are no longer world-readable (a safe-field serialiser
names exactly which fields go out — no `spread`), and KYC (PAN, bank) is **encrypted at
rest** with AES-256-GCM envelope encryption behind a KMS port.

---

## 9. The domain engines & reference data (`packages/shared`)

The "brain" of the product — the maths and the checklists — is a set of **pure functions**
(no I/O, fully unit-tested) in `packages/shared/src/domain/`:

| Engine                  | File            | What it computes                                         |
| ----------------------- | --------------- | -------------------------------------------------------- |
| `computeQuote`          | `pricing.ts`    | the price of a piece of work (slabs, synergy, discounts) |
| `buildSopTasks`         | `sop.ts`        | the standard-operating-procedure checklist for a job     |
| `computePayout`         | `payout.ts`     | what the accountant is paid after platform fee, GST, TDS |
| `computePayable`        | `coupon.ts`     | the payable amount after a coupon                        |
| the compliance calendar | `compliance.ts` | Indian statutory due dates (23 obligations)              |

Each of these is proven **byte-for-byte against "golden vectors"** captured from the frozen
legacy app (see `packages/shared/scripts/gen-*.mjs`). That means: we ran the old code,
recorded its exact outputs, and the new code must reproduce them exactly. This is how we
know the rebuild's tax maths matches the live app to the paise.

**Reference data** (`packages/shared/src/reference/` + the exam bank) — 12 hand-curated
datasets that would cost a domain expert real time to recreate: a **293-question exam
bank**, a **28-point bookkeeping SOP**, the **23-obligation compliance calendar**, pricing
dials, payout statutory rates, 36 states + 161 Indian cities, marketing copy, a chatbot
knowledge base. **All 12 are ported, each generated from the frozen source by a script and
never retyped**, each with a count-assertion test. **Regenerate, don't hand-edit** — the
generators are the source of truth.

### Money is always integer paise

**Never use floating-point for money.** All money is integer **paise** (1 rupee = 100
paise) in code, and `Decimal128` at rest in Mongo. Use the helpers in
`packages/shared/src/money.ts`; never write raw `a - b` on rupee amounts. A float bug here
is a financial defect.

---

## 10. Getting started locally

### Prerequisites

- **Node 22+** (`nvm use` reads `.nvmrc`).
- **pnpm** 9 (`corepack enable` will provide it).
- No Docker or Atlas account needed for local work — see the local DB note below.

### First run

```bash
nvm use                 # Node 22
pnpm install            # install the whole workspace
pnpm build              # build all packages (needed so dist/ exists)
pnpm test               # ~615 tests should pass (snapshot: 428 api + 180 shared + 7 ui)
```

### Run the apps

```bash
pnpm dev                       # runs all three apps together
# or one at a time:
pnpm --filter @bya/api dev     # API   → http://localhost:8080
pnpm --filter @bya/app dev     # SPA   → http://localhost:5173
pnpm --filter @bya/web dev     # site  → http://localhost:3000
```

### The API needs a `.env` and a database

```bash
cp apps/api/.env.example apps/api/.env
```

Then fill in the two things that have no safe default:

- **`MONGODB_URI`** — deliberately has no default (a fallback pointing at a real cluster
  would silently corrupt the wrong database).
- **`JWT_SECRET`** — required, ≥32 chars: `openssl rand -base64 48`.

For a **local database with no network**, run:

```bash
bash apps/api/scripts/local-db.sh    # starts a persistent mongod on port 27018
```

> ⚠️ **Transactions need a replica set.** `local-db.sh` starts a _standalone_ mongod, and
> several endpoints (exam submit, audited KYC/config writes) wrap their writes in a Mongo
> transaction — which **500s** against a standalone. Atlas and the test harness are replica
> sets, so this only bites a hand-run local server. For a full local walkthrough, run
> mongod as a single-node replica set (`--replSet rs0` + `replSetInitiate`, then
> `MONGODB_URI=…?replicaSet=rs0`). This is documented in `OPEN-ITEMS.md`.

### Verify the API actually works (not just compiles)

```bash
pnpm --filter @bya/api seed              # idempotent reference data
bash apps/api/scripts/smoke.sh           # boots the BUILT artifact against a real mongod
bash apps/api/scripts/verify-guards.sh   # proves the security guards can fail
```

**Run `smoke.sh` before calling anything done.** It boots `dist/server.js` against a real
mongod, seeds it, and checks health, the public catalogue, the 401s, rate-limit headers,
seed idempotency and a clean shutdown. A green `pnpm test` has coexisted with an API that
couldn't serve a single database request; `smoke.sh` is what catches that.

---

## 11. Commands cheat-sheet

```bash
pnpm dev          # run all three apps
pnpm test         # all tests (Vitest)
pnpm lint         # all packages
pnpm lint:root    # repo-root files — turbo does NOT cover these; run separately
pnpm typecheck    # all packages
pnpm build        # all packages
pnpm format       # prettier --write

# single package
pnpm --filter @bya/api <script>
```

Ports: **API 8080 · SPA 5173 · Web 3000.**

The full gate that must be green before anything ships: `format`, `typecheck`, `lint`,
`lint:root`, `test`, `build`, plus `smoke.sh` and `verify-guards.sh`.

---

## 12. The testing philosophy (read this — it's unusual)

This codebase has been burned repeatedly by **a green gate hiding a broken artifact**, and
the whole testing culture is built around not being fooled again. The recurring lesson:

> **When something passes, ask what it would look like if it were broken. If the answer is
> "the same", the check is worthless.**

Real examples that all passed CI while being completely broken (full list in `CLAUDE.md`
and `OPEN-ITEMS.md`):

- `server.ts` never called `connectDb()` — the process booted, `/health` said "ok", and
  every DB endpoint timed out. 232 tests green. Found only by **booting the artifact**.
- The marketing site crashed in the browser while `next build` passed. Found only by
  **opening the page**.
- A rate-limit plugin was registered with `void app.register(...)` — the `void` satisfied
  the lint rule while the plugin never attached. Zero rate limiting on a payments API.
- A `formatINR` regex `/ | /g` was "space OR space" — a tautology that stripped nothing,
  but passed because this Node's ICU happened to emit no space.

Practical rules that fall out of this:

1. **Test by risk, not coverage %.** Priority order: pure domain logic (pricing, payout,
   compliance dates) → authorization denials → integration → E2E on the ~5 critical paths.
2. **A denial test must attempt the attack**, not observe the happy path. "I got mine" is
   not "I could not get theirs".
3. **Verify the mechanism under test is the one doing the work** (e.g. `autoIndex` is off
   so an index test proves _our_ index-builder, not Mongoose's silent one).
4. **Open the page / boot the artifact.** Compiling ≠ working.

---

## 13. Conventions (lint-enforced, CI-gated)

These are enforced by ESLint and CI — they are not style preferences:

| Rule                                              | Why                                                         |
| ------------------------------------------------- | ----------------------------------------------------------- |
| TypeScript `strict`, no unjustified `any`         | Two production crashes here were undefined identifiers      |
| Files < ~300 lines, services < ~200               | The legacy `functions/index.js` is 1,245 unreviewable lines |
| **No silent `catch`** — handle, rethrow, or log   | ~20 swallowed errors in legacy code hid a broken feature    |
| Repositories are the only Mongoose importers      | Keeps services unit-testable                                |
| Domain constants live in `packages/shared`        | One copy of pricing / SOP / compliance data                 |
| Conventional Commits (`feat:`, `fix:`, `docs:` …) | Readable history                                            |
| **Never `--no-verify`, never `eslint-disable`**   | Fix the code, don't silence the check                       |

Import extensions differ by package (this trips everyone up once): `packages/shared` and
`apps/api` are **NodeNext** → relative imports need the **`.js`** extension. `apps/web` is
Next.js with bundler resolution → imports are **extensionless**. Using `.js` in the web app
breaks `next build`.

---

## 14. Current state — what's built, what's not

The rebuild is a **foundation plus the first product slice**, not feature-complete. The
blunt, honest map is **`COVERAGE.md`** — read it before assuming anything is done. The
headline: roughly **a quarter of the legacy backend behaviours are built** (5 of the 18
legacy Cloud Functions done, 3 partial, the rest deferred). "Not dropped" is not "done".

**Built and working:**

- The **API foundation** — env validation, Atlas connection, graceful shutdown, the
  security guards, structured logging with secret redaction.
- **First-party auth** — OTP + JWT + rotating refresh tokens.
- **7 API domains** — services, users, leads, config, accountants, businesses, exams, plus
  an append-only audit log.
- **The marketing site** (`apps/web`) — Home, About, Why, Dashboards, Contact, plus ~63
  programmatically-generated SEO pages (services × cities, compliance calendar).
- **Accountant onboarding + qualifying exam** in the SPA — phone sign-in → 20-question
  timed exam → register profile → verified. **Walked end-to-end in a browser.**
- **The integration layer** (with dummy credentials): S3 storage, notifications, Razorpay
  payments — each behind a gated port that fails loud or no-ops (never silently) when
  unconfigured.
- **All domain engines and all 12 reference datasets** (§9), golden-verified.

**Not built yet (the road ahead):**

- **The assignment engine (§7)** — the flagship: post work → pay → claim → SOP checklist →
  complete → payout. This is _the next big thing_ and its dependencies are all waiting.
- **The MIS financial dashboard (§9)** — needs `parseTemplate.js` ported (the one
  remaining un-ported reference asset).
- **The business dashboard, admin console, reviews, the chatbot UI.**
- **Migrating live production data** to Atlas, and the **Capacitor** mobile build.

---

## 15. Traps & gotchas (the short list that saves hours)

- **`@bya/shared` is imported as `dist/`.** Rebuild it after editing shared, or run
  `pnpm test` from root. (§5)
- **`local-db.sh` is a standalone mongod → transactional endpoints 500.** Use a single-node
  replica set for a full walkthrough. (§10)
- **`next dev` with webpack is broken on some machines** (`Cannot read properties of
undefined (reading 'call')`). `apps/web` dev uses `--turbopack`, which works. `next
build` is unaffected.
- **`pnpm lint` does NOT lint repo-root files** — turbo only walks workspaces. Run
  `pnpm lint:root` separately (CI does).
- **Every workspace package must emit `dist/`** (compiled JS, not raw `.ts`). A package that
  ships source pushes its build problem onto every consumer — this bug has happened twice.
- **Import extensions differ by package** (`.js` in api/shared, extensionless in web). (§13)
- **`apps/app` and `apps/web` have no `test` script — deliberately.** A `--passWithNoTests`
  script is a test that asserts nothing.
- The integration adapters (S3/Razorpay/notifier) run on **dummy credentials** today. Each
  lights up when its full set of env vars is present; otherwise it records a `skipped`/503
  rather than pretending to succeed.

---

## 16. Where to read more (the doc map)

Read these in roughly this order when you need depth:

| Document                             | What it gives you                                                   |
| ------------------------------------ | ------------------------------------------------------------------- |
| **`CLAUDE.md`**                      | The master working-context doc: prime directive, decisions, lessons |
| **`COVERAGE.md`**                    | The blunt "what's built vs deferred" map                            |
| **`OPEN-ITEMS.md`**                  | Known gaps and traps, ordered by when they hurt                     |
| **`PARITY-CHECKLIST.md`**            | The gate every phase must pass (feature-by-feature decisions)       |
| **`FIRESTORE-RULES-PARITY.md`**      | Which security rules have been rebuilt as service guards            |
| `docs/specs/*` & `docs/plans/*`      | Design & plan for individual slices                                 |
| `apps/api/.env.example`              | Every environment variable, documented inline                       |
| `../BYA& Keiri/FEATURE-INVENTORY.md` | The parity contract — what the legacy system does (frozen source)   |

---

## 17. A suggested first week

A safe on-ramp that touches every layer without risking anything:

1. **Get it running.** Do §10 end-to-end: install, build, test green, boot the API,
   `smoke.sh` green, open the marketing site at `:3000` and the SPA at `:5173`.
2. **Read the flow of one vertical slice** with the code open in front of you: pick the
   accountant exam. Follow it `routes/exams.routes.ts → controllers/exams.controller.ts →
services/exams.service.ts → repositories/exams.repository.ts`, then find its tests.
3. **Read one domain engine and its golden test** — `packages/shared/src/domain/payout.ts`
   and `payout.test.ts`. This is where correctness lives.
4. **Run `verify-guards.sh`** and read `security/denials.test.ts` to internalise the
   authorization model.
5. **Make a tiny, well-tested change** — e.g. add a field to an existing read endpoint's
   safe serialiser, with a test — and take it through the full gate (`format`, `typecheck`,
   `lint`, `lint:root`, `test`, `build`) plus `smoke.sh`.

Two habits to build from day one, because they are the culture of this repo:

- **Open the page / boot the artifact** — never trust a green tick alone.
- **When a feature seems missing, check the inventory before assuming** — some of the most
  important features are the invisible ones.

Welcome aboard. 🧮

---

## 18. Mini-glossary

**Domain (India / accounting):**

- **MSME** — Micro, Small & Medium Enterprise. The businesses BYA serves.
- **Accountant** — here, a qualified professional who does bookkeeping/tax/compliance work.
- **KYC** — "Know Your Customer": identity/verification data (PAN, bank details).
- **PAN** — Permanent Account Number, India's tax ID. Sensitive.
- **GST** — Goods & Services Tax (India's VAT). Has statutory filing deadlines.
- **TDS** — Tax Deducted at Source: tax withheld from a payment and remitted to the govt.
- **TCS** — Tax Collected at Source (a related withholding).
- **ITR / ROC** — Income Tax Return / Registrar of Companies filings.
- **SOP** — Standard Operating Procedure: the step-by-step checklist for a job.
- **MIS** — Management Information System: the financial dashboard for a business.
- **Compliance calendar** — the schedule of statutory due dates (GST, TDS, etc.).
- **DPDP** — India's Digital Personal Data Protection Act → data must stay in India
  (Mumbai / `ap-south-1`).
- **Razorpay** — the Indian payment gateway used for charges and payouts.
- **paise** — 1/100 of a rupee; the integer unit all money is stored in.

**Project / tech:**

- **Legacy / frozen** — the live production app in `../BYA& Keiri/`, read-only reference.
- **Parity** — matching the legacy app feature-for-feature.
- **Slice** — one feature built end-to-end (backend + frontend + working screen).
- **Golden vectors** — recorded outputs of the legacy app that the rebuild must reproduce exactly.
- **Guard** — a service-layer authorization check with a denial test.
- **Port / adapter** — an integration behind an interface (S3, Razorpay, notifier), with a
  real adapter and a fail-loud fallback, chosen by env.
- **`authUid`** — a user's identity key (formerly `firebaseUid`).
- **Assignment** — a piece of work a business posts and an accountant claims (the primary
  product model; "bookings" is the legacy alternative that was superseded).
  </content>
