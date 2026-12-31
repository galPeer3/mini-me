# Mini-Me

A character that shows what my AI agent is doing right now. The one question it tests: does the agent report its status reliably?

## Run it on your computer

Needs Node 22.13 or later.

```
npm install
npm run add-user gal     # asks for a password, at least 12 characters
npm start                # page at http://localhost:8787
```

For live images, set the key first, in the same terminal, and do not save it in a file here:

```
read -s OPENROUTER_API_KEY && export OPENROUTER_API_KEY
```

## Connect it to Claude

Claude reaches connectors from the internet, so the server needs a public HTTPS address. For a test, a Cloudflare Quick Tunnel gives a temporary one, free and without an account.

1. Install `cloudflared`: https://developers.cloudflare.com/tunnel/downloads/
2. Run `npm run tunnel` (instead of `npm start`). It prints the page address and the **Connector URL**, which ends in `/mcp`.
3. In Claude, open **Customize > Connectors**, click **Add custom connector**, name it `Mini-Me` and paste the Connector URL. If it asks: **Sign in now**, then **Register automatically**. Leave the client ID and secret empty.
4. Sign in with the user you made with `add-user`.
5. In the connector's settings set `update_status` to **Always allow**. Otherwise Claude stops to ask you before every status update.
6. Open the page address on your phone and sign in there too.

Keep the computer awake and the command running. The address changes on every start: then remove the connector and add it again with the new URL. The users and the log stay.

To close everything, press Ctrl+C.

## Host it on Vercel

`npm run build:vercel` makes `vercel/`, which is what gets deployed. It needs `DATABASE_URL` (any Postgres), `SETUP_CODE` (16 characters or more, for creating the first user at `/setup`, which closes once a user exists) and, for live images, `OPENROUTER_API_KEY`. Without `DATABASE_URL` the server keeps its data in a folder on this computer.

## Read the log

`npm run log gal` prints every accepted update with its time. Rejected calls are not logged.

## Live images

With `OPENROUTER_API_KEY` set in the shell that starts the server, the agent can send a third field with `working`: `activity`, up to 80 characters, such as "comparing flights". The fixed pose shows at once, and a picture made for that activity replaces it when ready (one test took 11 seconds and cost $0.05). Without the key, only the fixed poses show.

- The agent is told to leave names, addresses and other personal details out. Text with an email, a link or a long number is not sent. This filter is basic: it does not recognise names.
- The description goes to OpenRouter and the image provider. It is not saved here, only a hash, so the same activity is not paid for twice.
- At most 20 new images in 24 hours. Change it with `MAX_IMAGES_PER_DAY`.
- A failed image never costs a status update.

## Swap the character

The art is in `character/`, one 4:5 file per pose: `idle`, `working`, `needs_approval`, `sulking`, `happy`, `sleeping`. A `.png` wins over `.webp`, then `.jpg`, then the `.svg` drawing. No restart needed. `pilot_hat` and `mail_bag` need a transparent background, and `character/layout.json` sets where they sit: centre x and y, width and rotation, in percent and degrees.

**`happy.webp` is a temporary copy of `idle.webp`**, because the OpenRouter credit ran out. To make it: `npm run images -- /path/to/photo.jpg happy`.

The prompts are in `PROMPTS.md`. The image model left the earring on the wrong side in `idle`, so that file was mirrored by hand.

## Rules on the page

All in `src/pose.ts`.

- `needs_approval` for more than 10 minutes: sulking, counted from the first request.
- `done`: happy for 1 minute, then idle.
- Idle between 23:00 and 07:00 in Israel: sleeping.
- 2 finished travel tasks: pilot hat. 2 email tasks: mail bag. Counted over the whole log. A second `done` in a row for the same category counts as a repeat.
- `working` has no time limit. If the agent forgets to report the end, the character keeps working; the last update time gives it away.

## Checks

`npm test`, `npm run typecheck`, `npm run screenshots` (needs Chrome; set `CHROME` to its path).
