# Dealer Portal

A live performance portal for live casino game presenters. Every dealer signs in to their own dashboard. Team managers see their team and every dealer. Operations managers run everything. The numbers come straight from each dealer's Google Sheet, checked every minute.

This is an independent project. It uses no company branding and ships with a demo of made-up people only. The interface follows the Smart Up portal's design language: a deep purple sidebar with collapsible groups and a yellow active marker, search with Ctrl K, an updates bell, and purple (default) and light modes. Dealers can only view their numbers; nothing in a dealer's account can change a stat or an evaluation.

## What each person sees

**Dealers**
- Final score and rank for the month, with the change since last month
- Blackjack POD, baccarat POD and wheel accuracy against their targets, evaluation, table hours, mistakes
- Their monthly evaluations: every section, every item, remarks and the team manager's comment
- Lucky points: 24 clear one mistake (adjustable), with the full history
- Top 10 ranking. Tapping a name shows that dealer's stats next to theirs and what it takes to catch up
- Plain-language pointers on where their points are, notices, and live updates

**Team managers**: everything above for every dealer, plus a team overview against the studio, a sortable member table, a needs-attention list, and notices to their own team.

**Operations managers**: everything, plus people and teams (add, import a list, reset passwords, turn accounts off), lucky points, rules and targets, sheet sync health, and an activity log. Every change shows up for everyone at once.

Other dealers' evaluations, comments and lucky points never leave the server for a dealer's browser. The server builds each person's view and sends only that.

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
