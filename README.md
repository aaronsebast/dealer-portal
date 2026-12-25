# Dealer Portal

A live performance portal for live casino game presenters. Every dealer signs in to their own dashboard. Team managers see their team and every dealer. Operations managers run everything. The numbers come straight from each dealer's Google Sheet, checked every minute.

This is an independent project. It ships with no company branding and a demo of made-up people only. The interface follows the Smart Up portal's design language: a deep purple sidebar with collapsible groups and a yellow active marker, search with Ctrl K, an updates bell, and purple (default) and light modes. Dealers can only view their numbers; nothing in a dealer's account can change a stat or an evaluation.

## What each person sees

The whole portal works in **English, Latvian and Russian**. Anyone can switch language at any time from the top bar or the sign-in page, and the choice is remembered on that device. Purple (default) and light modes.

**Dealers** (view only, last 3 months)
- **Home**: an urgent notice bar in red until they mark it as read, final score and rank (with a medal for 1st to 3rd), and six tiles: Blackjack POD, Baccarat POD, wheel accuracy, mistakes, total mistakes and lucky points. POD and wheel tiles turn green inside their target and red outside it, on their own as the numbers change.
- **A page for each stat** (final score, BJ POD, BA POD, wheel, mistakes): this month against the two before, the target line, and the top 10 average.
- **Lucky points** written out as a sum: points ÷ 24 = mistakes cleared, then mistakes − cleared = total mistakes. Example: 48 points and 5 mistakes leave 3.
- **Evaluations**: every section and item, the team manager's comment, and any photos the team manager put in the evaluation tab (none, one or several), with a full-screen viewer.
- **Ranking** by final score only, with animated gold, silver and bronze medals. Tapping a top 10 name shows only their final score, BJ POD, BA POD, wheel accuracy, mistakes and total mistakes. No evaluations, hours or lucky points, and no side-by-side comparison.

**Team managers**: everything for every dealer, a team overview against the studio, and notices to their own team or chosen members of it.

**Operations managers (admin)**:
- Edit any number for any dealer and month. The edit shows everywhere at once, including the ranking, and can be undone to go back to the sheet's number.
- Send notices to everyone, a team or selected people, as normal or urgent, and see who has read each one.
- Weekly and monthly reports for every dealer, by team, downloadable as CSV.
- Add, edit, turn off or delete people; teams; lucky points; targets; the company logo; sheet sync health; agents; and an activity log.

The server builds each person's view and sends only that. A dealer's browser never receives another dealer's evaluations, comments, hours, lucky points, or who a notice was sent to.

## The agents

Each sync runs a set of automatic agents, one per duty: **BJ POD**, **Baccarat POD**, **Wheel accuracy**, **Lucky points and mistakes** (works out total mistakes), **Final score** (sets the ranking) and **Evaluation** (forms, photos, hours). Each one writes only its own numbers and holds back any value outside the normal range, keeping the last good one.

The **LSK supervisor** reads every sheet a second, independent way and compares it with what the agents wrote, checks lucky point entries, notices when the sync stops or a sheet has not been read, keeps the ranking up to date, and posts problems on the admin's **Agents** page. Fixed problems close by themselves. It also checks every minute on its own, and an admin can run it on demand.

The agents are rules written in code, not a chatbot, so the same sheet always gives the same numbers.

## Company logo

An operations manager uploads the logo under **Rules and logo**. It appears in the sidebar on a plate in the logo's own background colour, on the sign-in page, and on a black loading screen. In the in-browser demo the logo stays in that browser only. The repository and the public demo ship without any company logo; upload it only on the company's own approved deployment.

## Try the demo

Needs Node 22.18 or newer.

```sh
npm install
npm run build
DEMO=1 npm start          # http://localhost:3000
```

Demo sign-ins (password `demo1234`): dealer `GP-112`, team manager `TM-02`, operations manager `OM-01`. The demo changes every few seconds and resets every hour.

`npm run build:preview` makes one self-contained HTML file of the demo that runs with no server.

## How the data is read

Each dealer has their own Google Sheet, as today:

| Tab | What the portal reads |
| --- | --- |
| Results | Name and GP ID at the top, then one row per month under the `MONTH:` heading: Mistakes, Total Mistakes, Table hours, Evaluation, BJ POD, Wheel Acc%, BA POD, Final Score. Hidden columns are fine. |
| December 2026, November 2026, … | The evaluation form: sections with their percentage, items with a tick box and remarks, `EVALUATION PER SHIFT`, and the text under `Commentary from Team Manager`. |

- The **final score is taken from the sheet as it is**. The portal does not recalculate it.
- If a sheet's GP ID does not match the person it is linked to, nothing is imported and the sync page says why. This stops one dealer's numbers showing under another name.
- A cell that is not a number is skipped and listed on the sync page, so one typo never stops the rest.

**Lucky points** live in a `Lucky points` tab (Date, GP ID, Points, Reason, Added by) in one central sync sheet, where pit bosses and Scheduling add them. Operations managers can also add them in the portal. Points count in the month they are earned.

## Connect the sheets

1. Host the portal (below) and note its `https://` address.
2. Make one Google Sheet for the sync, owned by an account that can open every dealer's sheet.
3. In it, open **Extensions > Apps Script** and paste [`google-sheet/Code.gs`](google-sheet/Code.gs).
4. In **Project Settings > Script Properties** add `PORTAL_URL` and `SYNC_TOKEN`.
5. Run `setUp` once and allow access. It adds the Lucky points tab and a one-minute timer.
6. In the portal, add each dealer with their sheet link (one by one, or **Import list**).

Every minute the script asks the portal which sheets to read, opens only the ones that changed since last time, and sends them. Edits to the Lucky points tab are sent at once. A run stops after four minutes and the rest are picked up next minute, so large studios are fine.

## Host it

Any host that runs a Dockerfile works (Railway, Render, Fly.io, a company server). Run **one instance** and mount a volume at `/data`.

| Variable | Value |
| --- | --- |
| `SESSION_SECRET` | `openssl rand -hex 32` |
| `SYNC_TOKEN` | `openssl rand -hex 32`, the same value as in the sync sheet |
| `ADMIN_ID`, `ADMIN_NAME`, `ADMIN_PASSWORD` | The first operations manager. Used only on the very first start. They must choose a new password when they sign in. |
| `TIME_ZONE` | `Europe/Riga` by default |
| `BRAND_NAME`, `BRAND_TAGLINE` | Optional. The name shown in the portal. |
| `BRAND_LOGO` | Optional. Path to the company's logo file (PNG or SVG). It replaces the portal's own mark in the sidebar, sign-in and loading screens. Use it only with the company's permission. |

## Security

- Passwords are hashed with scrypt. New accounts and resets get a one-time temporary password, and nothing is shown until the person chooses their own.
- A password change, reset, role change or deactivation signs that person out on every device at once.
- Five wrong passwords lock that ID for 15 minutes.
- Sessions are `HttpOnly`, `SameSite=Strict` cookies. Requests from other websites are refused.
- Role checks happen on the server, for every request and every live update.
- Every change made in the portal is written to the activity log.

## Before using real data

Names, scores, evaluations and rankings are personal data about staff. Get written approval from the company, agree who sees what with whoever handles GDPR there, and confirm the scoring rules with management.

## Code

```
shared/        rules used by both server and browser: sheet reading, scores, lucky points, ranking, permissions, views
server/        sign-in, live updates, admin actions, sync endpoints
src/           the website (React)
google-sheet/  the Apps Script for the sync sheet
tests/         npm test
```
