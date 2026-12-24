# Dealer portal

A live stats website for live casino dealers. Pit bosses keep using their Google Sheet. Each edit shows up on the website within a few seconds.

**Dealers** see their final score, rank, level, bonus, table hours, blackjack and baccarat POD, roulette wheel accuracy, evaluation, and their own mistakes.
**Pit bosses** see every dealer in one table, plus a list of cells in the sheet that need fixing.
**Everyone** sees the ranking: name, level, score and place. Nobody sees another dealer's mistakes or stats except pit bosses.

This is an independent project with sample data. It is not an official product of any casino or studio.

## Try it

Needs Node 22.18 or newer.

```sh
npm install
npm run build
DEMO=1 npm start      # http://localhost:3000, with made-up dealers
```

`npm run dev` runs the same demo with live reload on http://localhost:5173.

## How the final score works

Each stat earns points between a start value and a target, and the points add up to 100. The Scoring tab in the sheet controls all of it, so no code changes are needed.

| Metric | Weight | 0 points at | Full points at |
| --- | --- | --- | --- |
| Table hours | 20 | 0 | 160 |
| Blackjack POD | 10 | 40 | 60 |
| Baccarat POD | 10 | 50 | 75 |
| Wheel accuracy | 20 | 80 | 100 |
| Evaluation | 20 | 50 | 100 |
| Mistakes | 20 | 10 | 0 |

**These numbers are placeholders.** Agree the real ones with management before anyone's rank or bonus depends on them.

- For mistakes the target is lower than the start, so fewer is better. Any metric can be turned round the same way.
- If a dealer has no value for a stat, its points are shared across their other stats.
- Equal scores share a rank.
- The level comes from the sheet. The portal shows who has reached the score for the next one, but never changes a level itself.

## Connect the Google Sheet

1. Host the app (below) and note its `https://` address.
2. In the sheet, open **Extensions > Apps Script** and paste in [`google-sheet/Code.gs`](google-sheet/Code.gs).
3. In **Project Settings > Script Properties**, add `PORTAL_URL` and `INGEST_TOKEN`.
4. Run `setUp` once and allow access. It adds any missing tab, sends the first copy, and turns on live sync.

| Tab | Columns |
| --- | --- |
| Dealers | Dealer ID, Name, Role, Access code, Level, Table hours, Blackjack POD, Baccarat POD, Wheel accuracy, Evaluation |
| Mistakes | Date, Dealer ID, Game, Mistake, Comment |
| Scoring | Metric, Weight, 0 points at, Full points at |
| Levels | Level, Bonus, Score needed |

- Put `Pit boss` in Role for pit bosses. Leave it empty for dealers.
- Mistakes are counted from the Mistakes tab. To type the count yourself, add a `Mistakes` column to Dealers.
- The portal shows whatever period the sheet holds. Clear the numbers at the start of a new month.
- Anyone who can open the sheet can read the access codes, so share it with pit bosses only.

## Host it

Any host that runs a Dockerfile works. Run one instance, because the live copy is held in memory. Set these variables:

| Name | Value |
| --- | --- |
| `SESSION_SECRET` | `openssl rand -hex 32` |
| `INGEST_TOKEN` | `openssl rand -hex 32`, the same value as in the sheet |
| `TIME_ZONE` | `Europe/Riga` by default |

Mount a volume at `/data` to keep the last copy across restarts. Without one, the sheet refills the portal within five minutes.

## Before using real data

Performance figures, names and rankings are personal data about staff. Get written approval from the company, and have whoever handles GDPR there check who can see what.

## Security

- Access codes are hashed on arrival. They are never stored or sent to a browser.
- Changing a code, or deleting a dealer's row, signs that person out at once.
- Five wrong codes lock that ID for 15 minutes.
- Each browser receives only what its user may see, and the filtering happens on the server.

## Code

```
shared/        scoring, ranking, sheet reading and sample data, used by server and browser
server/        sign-in, live updates, sheet sync
src/           the website (React)
google-sheet/  the script that goes in the Google Sheet
tests/         npm test
```
