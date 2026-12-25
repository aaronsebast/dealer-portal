# Dealer Portal

A live performance portal for live casino game presenters. Every dealer signs in to their own dashboard. Team managers see their team and every dealer. Operations managers run everything. The numbers come straight from each dealer's Google Sheet, checked every minute.

This is an independent project. It ships with no company branding and a demo of made-up people only. The interface follows the Smart Up portal's design language: a deep purple sidebar with collapsible groups and a yellow active marker, search with Ctrl K, an updates bell, and purple (default) and light modes. Dealers can only view their numbers; nothing in a dealer's account can change a stat or an evaluation.

## What each person sees

The whole portal works in **English, Latvian and Russian**. Anyone can switch language at any time from the top bar or the sign-in page, and the choice is remembered on that device. Purple (default) and light modes.

**Dealers** (view only, last 3 months)
- **Home**: a studio clock to the millisecond, final score, rank and the time left in the month. Below it, a grid laid out like the Results tab of their Google Sheet, with the numbers in bold. POD and wheel cells turn green on target and red off target by themselves. On a phone the month shows as large boxes first.
- **A page for each stat** (final score, BJ POD, BA POD, wheel, mistakes): this month against the two before, the target line, and the top 10 average.
- **Lucky points** written out as a sum: points ÷ 24 = mistakes cleared, then mistakes − cleared = total mistakes. Example: 48 points and 5 mistakes leave 3.
- **My sheet**: their whole Google Sheet as a grid, every tab and column, except what is hidden in Google Sheets.
- **Evaluations**: the form as it stands in the sheet, with date, time, table, every criterion with its tick, note and remark (warnings in red), the team manager's comment, and any photos the team manager put in the evaluation tab (none, one or several), with a full-screen viewer.
- **Ranking** by final score only, with animated gold, silver and bronze medals. Tapping a top 10 name shows only their final score, BJ POD, BA POD, wheel accuracy, mistakes and total mistakes. No evaluations, hours or lucky points, and no side-by-side comparison.

**Team managers**: everything for every dealer, a team overview against the studio, and notices to their own team or chosen members of it.

**Operations managers (admin)**:

> **Read only for now.** Every number comes from the Google Sheets. Editing stats and evaluations, adding lucky points and sending notices are built in but switched off, on the server as well as on the screen. `PORTAL_EDITING=on` switches them on later.

- Edit any number for any dealer and month. The edit shows everywhere at once, including the ranking, and can be undone to go back to the sheet's number.
- Send notices to everyone, a team or selected people, as normal or urgent, and see who has read each one.
- Weekly and monthly reports for every dealer, by team, downloadable as CSV.
- **Control panel on every dealer's profile**: see their portal exactly as they see it, edit stats, edit the evaluation (score, ticks, comment, which photos show, or hide it), add lucky points, send them a notice, read their sheet now, and change their account.
- **What dealers can see**: switch the ranking, top 10 numbers, evaluations or lucky points off for everyone, or for one dealer. The server stops sending what is switched off.
- Add, edit, turn off or delete people; teams; lucky points; targets; the company logo; Google Sheets; agents; and an activity log.

The server builds each person's view and sends only that. A dealer's browser never receives another dealer's evaluations, comments, hours, lucky points, or who a notice was sent to.

## The agents

Each sync runs a set of automatic agents, one per duty: **BJ POD**, **Baccarat POD**, **Wheel accuracy**, **Lucky points and mistakes** (works out total mistakes), **Final score** (sets the ranking) and **Evaluation** (forms, photos, hours). Each one writes only its own numbers and holds back any value outside the normal range, keeping the last good one.

The **LSK supervisor** reads every month of every sheet a second, independent way and compares it with what the agents wrote, checks the newest evaluation against the form's template so a missing criterion or an unread cell is noticed, reports password guessing, checks lucky point entries, notices when the sync stops or a sheet has not been read, keeps the ranking up to date, and posts problems on the admin's **Agents** page. Fixed problems close by themselves. It also checks every minute on its own, and an admin can run it on demand.

The agents are rules written in code, not a chatbot, so the same sheet always gives the same numbers.

## Company logo

Set `BRAND_LOGO` to the logo file on the server, or upload it once under **Rules**. Either way it is final: nobody can replace or remove it from inside the portal. A dark background around the logo is taken away, so it sits straight on the portal's own colours. In the in-browser demo it is added on the sign-in page and kept in that browser. Until then every device shows the portal's own mark, a D with a card cut out of it, also as the icon when someone adds the portal to their phone's home screen (`public/`). The repository and the public demo ship without any company logo; add it only on the company's own approved deployment.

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

Reading never stops. Every 5 seconds (`READ_EVERY`) one request asks Google which sheets changed, and those are read first. What is left of Google's allowance (60 reads a minute for one account; the reader keeps to 50) goes to reading all the other sheets again from top to bottom, oldest first, because a formula can change a number without Google marking the sheet as changed. With 36 dealers each sheet is read in full about once every 45 seconds, and a changed one within seconds. If Google cannot be reached, the last numbers stay and the admin is told.

Targets are read too, from the line above the columns of the Results tab.

Photos in evaluation tabs are read too, both in a cell and floating over the cells. They follow a little after the numbers.

<details>
<summary>Without a service account: the Apps Script way</summary>

If the company does not allow service accounts, a script in one central sheet can send the numbers every minute instead. Leave `GOOGLE_KEY` empty, set `SYNC_TOKEN`, paste [`google-sheet/Code.gs`](google-sheet/Code.gs) into **Extensions > Apps Script**, add `PORTAL_URL` and `SYNC_TOKEN` to its Script Properties, and run `setUp` once.

</details>

## Host it

GitHub Pages shows the demo only. It cannot read sheets or sign anyone in, because it has no server. The real portal needs a server that is always on.

To try the real portal on your own computer: `npm install`, `npm run build`, `npm run setup` (makes the settings and the first admin password), then `npm start`.

On a company server, `docker compose up -d --build` runs it day and night: it starts again by itself after a crash or a reboot. Any host that runs a Dockerfile works too. Run **one instance** and mount a volume at `/data`.

| Variable | Value |
| --- | --- |
| `SESSION_SECRET` | `openssl rand -hex 32` |
| `GOOGLE_KEY` | Path to the service account's JSON key, or the JSON itself (plain or base64) |
| `READ_EVERY` | Seconds between looks for changed sheets. 5 by default, 3 at the least. |
| `SYNC_TOKEN` | Only for the Apps Script way: `openssl rand -hex 32` |
| `ADMIN_ID`, `ADMIN_NAME`, `ADMIN_PASSWORD` | The first operations manager. Used only on the very first start. They must choose a new password when they sign in. |
| `TIME_ZONE` | `Europe/Riga` by default |
| `BRAND_NAME`, `BRAND_TAGLINE` | Optional. The name shown in the portal. |
| `BRAND_LOGO` | Optional. Path to the company's logo file (PNG or SVG). Final: it cannot be changed inside the portal. Use it only with the company's permission. |
| `PORTAL_EDITING` | Empty: read only. `on`: managers can edit and add. |
| `TRUST_PROXY` | How many proxies stand in front, `1` by default. Set `0` if there is none, or attackers can pretend to come from other addresses. |

## Security

**Signing in**
- Passwords are hashed with scrypt, a few at a time, so a flood of sign-ins cannot freeze the portal. Easy passwords, and ones built from the person's name or ID, are refused.
- New accounts and resets get a one-time temporary password, and nothing is shown until the person chooses their own.
- Five wrong passwords block that ID from that place for 15 minutes, with wider limits for guessing spread over many places or IDs. Admins get a message from LSK.
- Sessions last 12 hours, in `HttpOnly`, `Secure`, `SameSite=Strict` cookies. Signing out ends the session on the server, so a copied cookie is worth nothing. A password change, reset, role change or deactivation signs that person out everywhere at once.

**Requests**
- Role checks happen on the server for every request and every live update. While the portal is read only, the server itself refuses every edit.
- Requests from other websites, other content types and oversized requests are refused, and each address and person has a request limit.
- A strict Content Security Policy: no scripts, styles, frames or connections from anywhere else. No inline scripts.
- Photos and logos are checked by their content, not their name, and photos open only for their dealer and managers.

**Data**
- The Google account has read-only permission, so not even a break-in could change a sheet through the portal.
- Data, photos and the seven daily backups are readable only by the portal's own user. Keys, data and logos are kept out of Git.
- Every change is written to the activity log. CI checks dependencies for known holes, and build steps are pinned to exact versions.

No system is safe against every attack. Before real data goes in, have the company's IT look at the server, the HTTPS setup and who holds the keys.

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
