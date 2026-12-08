# Smart Student Assessment Feedback System

A web application that lets university instructors turn assessment results into **personalised, data-grounded feedback** for every student — and lets students see their results, strengths, gaps, recommendations and progress over time.

Built with **Next.js 15 (App Router, Server Actions) · React 19 · TypeScript · Tailwind CSS 4 · Supabase (Postgres + Auth + RLS) · Resend · OpenAI (optional)**, and set up for **GitHub → Vercel** continuous deployment.

---

## Contents

1. [Features](#features)
2. [End-to-end workflow](#end-to-end-workflow)
3. [Architecture](#architecture)
4. [External services & credentials](#external-services--credentials)
5. [Local setup](#local-setup)
6. [Deploying to Vercel](#deploying-to-vercel)
7. [Testing](#testing)
8. [Security & privacy](#security--privacy)
9. [Data import formats](#data-import-formats)
10. [Project structure](#project-structure)

---

## Features

### Instructor
- **Courses** – create/edit/delete courses; define **Course Learning Outcomes (CLOs)**.
- **Students** – add students manually or **import CSV / Excel (.xlsx)** lists. Student accounts are created automatically.
- **Assessments** – quizzes, midterm & final exams, assignments, individual & group projects, practical and lab assessments, each with max score, pass mark and CLO target.
- **Questions / rubric criteria** – marks, topic, model answer, common mistakes, lecture reference, and **mapping to one or more CLOs**.
- **Grade entry & import** – spreadsheet-style grid with per-question scores and marker notes, or CSV/XLSX import.
- **Feedback generation** – one click generates a structured report for every graded student (see below), optionally polished by AI.
- **Review & approve** – edit any section, approve individually or in bulk. Only approved feedback can be published.
- **Publish & notify** – publishing makes feedback visible to the student and emails them a link (no grades in the email). Delivery status is recorded and notifications can be **resent**.
- **Tracking** – who has been emailed, delivery status, when each student first opened their feedback and how many times.
- **Analytics** – average / median / highest / lowest, pass rate, grade distribution, performance by question, CLO achievement (per assessment and course-wide), students needing support, and trends across assessments. Filter by course, assessment, student and CLO.

### Student
- Secure login (password or emailed magic link).
- Dashboard with progress chart, course averages and new-feedback alerts.
- Feedback report per assessment: overall performance, strengths, areas for improvement, recommendations, encouraging message, CLO achievement and question-by-question results.
- Feedback history across all courses.
- Students can only ever see **their own, published** results and feedback (enforced in the database).

### Feedback generation module
Each report contains the five required sections and is generated from:
score & percentage · per-question scores · CLO mapping · correct/incorrect responses · marker notes · instructor-recorded common mistakes · class averages · the student's previous result in the course.

- The **rule-based engine** ([`lib/feedback/engine.ts`](lib/feedback/engine.ts)) is deterministic and only states facts derived from the data. Examples: a CLO is a strength only if the student scored ≥ 80 % on its questions; a common mistake is only mentioned for questions where the student lost marks; "you improved" only appears when the previous result really was lower.
- The **optional AI rewrite** ([`lib/feedback/ai.ts`](lib/feedback/ai.ts)) sends OpenAI the computed analysis **without names, emails or IDs**, with strict instructions not to add facts. Its output is schema-validated and **grounding-checked**: any sentence that cites a question number or CLO that doesn't exist in the assessment is dropped; if the output is unusable the rule-based draft is kept. AI drafts are labelled and always require instructor approval.

## End-to-end workflow

```
Instructor creates course + CLOs → adds/imports students → creates assessment
→ adds questions and maps them to CLOs → enters or imports grades
→ generates feedback (rules or AI) → reviews/edits → approves → publishes
→ student receives email (no grades) → signs in → reads feedback & recommendations
→ instructor sees "opened" status and analytics
```

## Architecture

| Layer | Implementation |
|---|---|
| UI | Next.js App Router server components, Tailwind CSS, small client components (nav, submit buttons). Charts are dependency-free SVG/CSS. |
| Mutations | Server Actions in [`app/instructor/actions.ts`](app/instructor/actions.ts) and [`app/auth/actions.ts`](app/auth/actions.ts). Every action re-checks the caller's role and validates input with **zod**. |
| Data access | `@supabase/ssr` client **acting as the signed-in user** so all reads/writes go through Postgres **Row Level Security**. The service-role key is used only to create accounts. |
| Route protection | [`middleware.ts`](middleware.ts) refreshes the session and blocks `/instructor/*` for students and `/student/*` for instructors; layouts re-verify the role from the database. |
| Database | [`supabase/migrations/0001_schema.sql`](supabase/migrations/0001_schema.sql) — tables, enums, triggers, RLS policies, audit log. |
| Email | Resend REST API ([`lib/email.ts`](lib/email.ts)). |
| AI | OpenAI Chat Completions with JSON-schema output ([`lib/feedback/ai.ts`](lib/feedback/ai.ts)). |

### Database tables

`profiles` (users) · `courses` · `course_students` · `clos` · `assessments` · `assessment_questions` · `question_clo_mapping` · `student_results` · `student_answers` · `feedback` · `feedback_recommendations` · `notifications` · `audit_logs`

## External services & credentials

| Service | Required? | Environment variables | What happens without it |
|---|---|---|---|
| **Supabase** (database + auth) | **Required** | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | App shows a configuration page. |
| **Resend** (email) | Required for email notifications | `RESEND_API_KEY`, `EMAIL_FROM` | Feedback still publishes; each notification is recorded as **skipped** with the reason, and can be resent once configured. |
| **OpenAI** | Optional | `OPENAI_API_KEY`, `OPENAI_MODEL` | AI option is disabled; rule-based feedback is used. |
| App | – | `NEXT_PUBLIC_SITE_URL`, `INSTRUCTOR_SIGNUP_CODE` | Email links fall back to the Vercel URL; instructor self-registration is disabled if no code is set. |

See [`.env.example`](.env.example). **Never commit real values** — `.env*` files are git-ignored.

## Local setup

Prerequisites: **Node.js ≥ 20.6**, a free [Supabase](https://supabase.com) project, and (for email) a [Resend](https://resend.com) account.

```bash
git clone <your-repo-url> && cd <repo>
npm install
cp .env.example .env.local        # then fill in the values
```

### 1. Configure Supabase
1. Create a project at supabase.com → **Project Settings → API**: copy the Project URL, `anon` key and `service_role` key into `.env.local`.
2. **SQL Editor** → paste and run [`supabase/migrations/0001_schema.sql`](supabase/migrations/0001_schema.sql), then [`supabase/migrations/0002_grants.sql`](supabase/migrations/0002_grants.sql) (table privileges — newer Supabase projects don't grant them automatically), then [`supabase/migrations/0003_sync_profile_role.sql`](supabase/migrations/0003_sync_profile_role.sql) (keeps each profile's role in step with the account)
   (or with the Supabase CLI: `supabase link` then `supabase db push`).
3. **Authentication → URL Configuration**
   - Site URL: `http://localhost:3000` (and later your Vercel URL)
   - Redirect URLs: `http://localhost:3000/auth/callback`, `https://<your-app>.vercel.app/auth/callback`, and `https://*-<your-team>.vercel.app/auth/callback` for preview deployments.
4. **Authentication → Providers → Email**: keep Email enabled. Public sign-ups can be **disabled** — instructors register through the app (with `INSTRUCTOR_SIGNUP_CODE`) and student accounts are created by instructors.
5. (Recommended) **Authentication → SMTP Settings**: use Resend SMTP so magic-link emails are not rate-limited by Supabase's default sender.

### 2. Configure Resend
Create an API key → `RESEND_API_KEY`. To send to real students, verify your university/department domain in Resend and set `EMAIL_FROM` to an address on it. (Without a verified domain, Resend only delivers `onboarding@resend.dev` mail to your own account address.)

### 3. Seed demo data (optional but recommended)
Set `SEED_DEMO_PASSWORD` in `.env.local`, then:
```bash
npm run seed
```
This creates `instructor@example.edu`, ten students `student01@example.edu … student10@example.edu` (all with `SEED_DEMO_PASSWORD`), the course **CS201 Data Structures and Algorithms** with 4 CLOs, and three graded assessments (Quiz 1, Midterm, Lab 2) with realistic per-question scores and marker notes. `example.edu` addresses can't receive mail — add yourself as a student to test real email delivery.

### 4. Run
```bash
npm run dev        # http://localhost:3000
```
On Windows, if PowerShell says *running scripts is disabled on this system*, use `npm.cmd run dev` (and `npm.cmd`/`npx.cmd` generally).

## Deploying to Vercel

1. Push this repository to GitHub.
2. In Vercel: **Add New → Project → Import** the GitHub repository (framework preset: Next.js, defaults are fine).
3. **Settings → Environment Variables**: add every variable from `.env.example` (except `SEED_DEMO_PASSWORD`) for **Production** and **Preview**. Set `NEXT_PUBLIC_SITE_URL` to the production URL (for Preview you may omit it — the app falls back to `VERCEL_URL`).
4. Deploy. Vercel then automatically:
   - deploys **production** from `main`;
   - creates **preview deployments** for every other branch and pull request.
5. Add the production and preview `/auth/callback` URLs to Supabase (step 3 above).
6. Run through the [acceptance test](#manual-acceptance-test) on the deployed URL.

A GitHub Actions workflow that type-checks, runs unit tests and builds every push and pull request is provided in [`docs/github-ci-workflow.yml`](docs/github-ci-workflow.yml). To enable it, create `.github/workflows/ci.yml` on GitHub (**Add file → Create new file**) and paste that file's contents. (Pushing workflow files from the command line requires a token with the `workflow` scope.)

## Testing

```bash
npm run typecheck   # TypeScript
npm test            # unit tests: feedback engine grounding rules, CSV/XLSX validation
npm run build       # production build
```

### Manual acceptance test
Using the seeded data (or your own):

1. Sign in as the **instructor**. Dashboard shows CS201, 10 students, 3 assessments.
2. **Courses → CS201 → Students**: add yourself as a student with a real email (or import `public/templates/students-template.csv` after editing it).
3. **Assessments → Midterm Exam**: check questions are mapped to CLOs; **Enter grades** — give yourself scores, add a marker note, save.
4. **Feedback**: click **Generate for all graded students**. Open a report, edit it, click **Save & approve**. Use **Approve all drafts**, then **Publish approved**.
5. Confirm the email arrives (no scores in it) and the notification shows **Sent**. Try **Resend email**.
6. Sign in as the **student** (password, or "Email me a sign-in link"). Open the feedback: all five sections, CLO bars and per-question table appear. Back as instructor, the report shows **Student opened**.
7. As the student, try opening `/instructor` (redirected) or another student's feedback URL (404).
8. **Analytics**: filter by assessment, student (trend line), and CLO.

## Security & privacy

- **Role-based access control**: role is stored in Supabase `app_metadata` (only settable with the service-role key) and mirrored to `profiles.role` by a trigger; users cannot change their own role (column-level grants).
- **Row Level Security on every table**: instructors only reach their own courses' data; students only their own rows, and results/answers only **after feedback is published**. Anonymous access is revoked.
- **Protected endpoints**: middleware + server-side role checks on every page and Server Action; all inputs validated with zod; open-redirect-safe `next` parameters.
- **Imports**: 2 MB / 2,000-row limits, extension and file-signature checks, per-row validation with line-numbered errors.
- **Email privacy**: notifications contain only the course code, assessment name and a sign-in link — never scores.
- **AI privacy**: no names, emails or IDs are sent to OpenAI.
- **Audit log**: logins, course/assessment/question changes, grade saves/imports, feedback generation/approval/publication/withdrawal, notifications and student views are written to `audit_logs` (append-only for clients).
- **Secrets**: only `.env.example` (names, no values) is committed; security headers (`X-Frame-Options`, `nosniff`, referrer and permissions policies) are set in `next.config.ts`.

## Data import formats

**Students** (`.csv` or `.xlsx`): `email, full_name, student_number` — [template](public/templates/students-template.csv).

**Grades** (`.csv` or `.xlsx`): one row per student, matched by `email` or `student_number`:

```csv
email,Q1,Q2,Q3,Q2_note
student01@example.edu,4,2.5,3,Forgot the empty-stack case
```
Optional `Qn_note` (marker note, used in feedback) and `Qn_response` columns. For assessments without questions, use a single `total` column. The grade page offers a pre-filled template for each assessment.

## Project structure

```
app/
  auth/            server actions (login, magic link, instructor registration) + callback route
  instructor/      dashboard, courses, students, assessments, grades, feedback, analytics, actions.ts
  student/         dashboard, feedback history, feedback report
  login/ signup/ account/ setup/
components/        UI kit, app shell, charts, feedback breakdowns
lib/
  feedback/        engine.ts (rules), ai.ts (OpenAI), service.ts (generate/publish/notify)
  supabase/        server & middleware clients
  analytics.ts data.ts importers.ts email.ts audit.ts auth.ts
supabase/migrations/0001_schema.sql
scripts/seed.mjs
tests/
```
