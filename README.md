# Dealer Portal

A live performance portal for live casino game presenters. Every dealer signs in to their own dashboard. Team managers see their team and every dealer. Operations managers run everything. The numbers come straight from each dealer's Google Sheet, checked every minute.

This is an independent project. It ships with no company branding and a demo of made-up people only. The interface follows the Smart Up portal's design language: a deep purple sidebar with collapsible groups and a yellow active marker, search with Ctrl K, an updates bell, and purple (default) and light modes. Dealers can only view their numbers; nothing in a dealer's account can change a stat or an evaluation.

## What each person sees

The whole portal works in **English, Latvian and Russian**. Anyone can switch language at any time from the top bar or the sign-in page, and the choice is remembered on that device. Purple (default) and light modes.

**Dealers** (view only, last 3 months)
- **Home**: an urgent notice bar in red until they mark it as read, a studio clock to the millisecond, final score, rank and the time left in the month. Below it, one table with every stat in its own column: now, on or off target, the target, the change, the last two months and the top 10 average. On phones and small tablets the same table turns on its side. POD and wheel figures turn green inside their target and red outside it, on their own as the numbers change.
- **A page for each stat** (final score, BJ POD, BA POD, wheel, mistakes): this month against the two before, the target line, and the top 10 average.
- **Lucky points** written out as a sum: points ÷ 24 = mistakes cleared, then mistakes − cleared = total mistakes. Example: 48 points and 5 mistakes leave 3.
- **Evaluations**: every section and item, the team manager's comment, and any photos the team manager put in the evaluation tab (none, one or several), with a full-screen viewer.
- **Ranking** by final score only, with animated gold, silver and bronze medals. Tapping a top 10 name shows only their final score, BJ POD, BA POD, wheel accuracy, mistakes and total mistakes. No evaluations, hours or lucky points, and no side-by-side comparison.

**Team managers**: everything for every dealer, a team overview against the studio, and notices to their own team or chosen members of it.

**Operations managers (admin)**:
- Edit any number for any dealer and month. The edit shows everywhere at once, including the ranking, and can be undone to go back to the sheet's number.
- Send notices to everyone, a team or selected people, as normal or urgent, and see who has read each one.
- Weekly and monthly reports for every dealer, by team, downloadable as CSV.
- **Control panel on every dealer's profile**: see their portal exactly as they see it, edit stats, edit the evaluation (score, ticks, comment, which photos show, or hide it), add lucky points, send them a notice, read their sheet now, and change their account.
- **What dealers can see**: switch the ranking, top 10 numbers, evaluations or lucky points off for everyone, or for one dealer. The server stops sending what is switched off.
- Add, edit, turn off or delete people; teams; lucky points; targets; the company logo; Google Sheets; agents; and an activity log.

The server builds each person's view and sends only that. A dealer's browser never receives another dealer's evaluations, comments, hours, lucky points, or who a notice was sent to.

## The agents

Each sync runs a set of automatic agents, one per duty: **BJ POD**, **Baccarat POD**, **Wheel accuracy**, **Lucky points and mistakes** (works out total mistakes), **Final score** (sets the ranking) and **Evaluation** (forms, photos, hours). Each one writes only its own numbers and holds back any value outside the normal range, keeping the last good one.

The **LSK supervisor** reads every sheet a second, independent way and compares it with what the agents wrote, checks lucky point entries, notices when the sync stops or a sheet has not been read, keeps the ranking up to date, and posts problems on the admin's **Agents** page. Fixed problems close by themselves. It also checks every minute on its own, and an admin can run it on demand.

The agents are rules written in code, not a chatbot, so the same sheet always gives the same numbers.

## Company logo

An operations manager uploads the logo under **Rules and logo**. Its empty margins are cut off, and the sidebar band, sign-in page and loading screen take the logo's own background colour, so no edge shows. In the in-browser demo it can also be added on the sign-in page, and stays in that browser only. The repository and the public demo ship without any company logo; upload it only on the company's own approved deployment.

## Try the demo

Needs Node 22.18 or newer.

```sh
npm install
npm run build
npm run demo              # http://localhost:3000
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
- If a sheet's GP ID does not match the person it is linked to, nothing is imported and the Google Sheets page says why. This stops one dealer's numbers showing under another name.
- A cell that is not a number is skipped and listed on the Google Sheets page, so one typo never stops the rest.

**Lucky points** live in a `Lucky points` tab (Date, GP ID, Points, Reason, Added by) in one sheet of its own, where pit bosses and Scheduling add them. Operations managers can also add them in the portal. Points count in the month they are earned.

## Connect the sheets

The server reads the sheets by itself, in the background. It asks Google for one permission only, `drive.readonly`, so it **cannot change a sheet**, even one shared with it as Editor. Edits made in the portal stay in the portal.

1. In [Google Cloud](https://console.cloud.google.com) make a project and switch on the **Google Drive API** and the **Google Sheets API**.
2. Make a **service account** (no roles needed), then add a **JSON key** to it and download the file.
3. Put the file on the server as `google-key.json` and set `GOOGLE_KEY=./google-key.json`. Keep it private; it is in `.gitignore`.
4. Share every dealer's sheet, or the Drive folder they are in, with the service account's address as **Viewer**. The address is shown in the portal under **Google Sheets**.
5. In the portal open **Google Sheets**. **Test a sheet** shows what would be read from a link without saving it. **Find sheets** finds everything shared with the reader and links each sheet to the dealer with the same GP ID, making accounts for new ones.
6. Lucky points: paste the link of the sheet with the `Lucky points` tab on the same page.

How it stays fast: every 10 seconds (`READ_EVERY`) one request asks Google which sheets changed, and only those are opened. Google allows one account 60 sheet reads a minute; the reader keeps to 50 and queues the rest, so if 100 sheets change at the same moment the last one arrives after about two minutes. Formulas can change a sheet without Google marking it as changed, so each sheet is also read again every 10 minutes. If Google cannot be reached, the last numbers stay and the admin is told.

Photos in evaluation tabs are read too, both in a cell and floating over the cells. They follow a little after the numbers.

<details>
<summary>Without a service account: the Apps Script way</summary>

If the company does not allow service accounts, a script in one central sheet can send the numbers every minute instead. Leave `GOOGLE_KEY` empty, set `SYNC_TOKEN`, paste [`google-sheet/Code.gs`](google-sheet/Code.gs) into **Extensions > Apps Script**, add `PORTAL_URL` and `SYNC_TOKEN` to its Script Properties, and run `setUp` once.

</details>

## Host it

GitHub Pages shows the demo only. It cannot read sheets or sign anyone in, because it has no server. The real portal needs a server that is always on.

To try the real portal on your own computer: `npm install`, `npm run build`, `npm run setup` (makes the settings and the first admin password), then `npm start`.

Any host that runs a Dockerfile works (Railway, Render, Fly.io, a company server). Run **one instance** and mount a volume at `/data`.

| Variable | Value |
| --- | --- |
| `SESSION_SECRET` | `openssl rand -hex 32` |
| `GOOGLE_KEY` | Path to the service account's JSON key, or the JSON itself (plain or base64) |
| `READ_EVERY` | Seconds between looks for changed sheets. 10 by default. |
| `SYNC_TOKEN` | Only for the Apps Script way: `openssl rand -hex 32` |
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
server/        sign-in, live updates, admin actions, the background Google Sheets reader
src/           the website (React)
google-sheet/  the Apps Script for the sync sheet
tests/         npm test
```
