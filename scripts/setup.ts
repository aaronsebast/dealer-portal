/** Makes a .env file for a real portal: random secrets and a first admin password. */
import { randomBytes } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { tempPassword } from '../server/auth.ts'

if (existsSync('.env')) {
  console.log('There is already a .env file here, so nothing was changed.')
  process.exit(0)
}
const password = tempPassword()
writeFileSync(
  '.env',
  `SESSION_SECRET=${randomBytes(32).toString('hex')}
GOOGLE_KEY=./google-key.json
READ_EVERY=10
ADMIN_ID=OM-01
ADMIN_NAME=Operations manager
ADMIN_PASSWORD=${password}
PORT=3000
TIME_ZONE=Europe/Riga
DATA_FILE=./portal-data.json
`,
  { mode: 0o600 },
)
console.log(`Settings saved in .env

Next:
  1. Put the Google key file here and name it google-key.json (README, "Connect the sheets").
  2. npm run build
  3. npm start, then open http://localhost:3000

First sign-in:  OM-01  ${password}
You choose your own password straight after.`)
