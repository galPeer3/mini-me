import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { join } from 'node:path';
import { openDb } from './open.ts';

const [cmd, username] = process.argv.slice(2);
if (!username || !['add-user', 'log'].includes(cmd)) {
  console.error('Usage: npm run add-user <name>   |   npm run log <name>');
  process.exit(1);
}
const db = await openDb(process.env.DB ?? join(import.meta.dirname, '../data/db'));

if (cmd === 'add-user') {
  if (await db.userId(username) !== null) { console.error('That user already exists.'); process.exit(1); }
  process.stdout.write('Password (at least 12 characters, not shown): ');
  const silent = new Writable({ write: (_c, _e, done) => done() });
  const rl = createInterface({ input: process.stdin, output: silent, terminal: process.stdin.isTTY });
  const password = await rl.question('');
  rl.close();
  if (password.length < 12) { console.error('\nToo short.'); process.exit(1); }
  await db.addUser(username, password);
  console.log(`\nAdded ${username}.`);
} else {
  const id = await db.userId(username);
  if (id === null) { console.error('No such user.'); process.exit(1); }
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'medium' });
  console.log('time (Israel)          state           category');
  for (const u of await db.updates(id)) console.log(`${fmt.format(u.at).padEnd(22)} ${u.state.padEnd(15)} ${u.category}`);
}
process.exit(0);
