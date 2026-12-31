// Opens a temporary public address with Cloudflare Quick Tunnels, then starts the server on it.
import { spawn } from 'node:child_process';

const port = process.env.PORT ?? '8787';
const cf = spawn('cloudflared', ['tunnel', '--url', `http://127.0.0.1:${port}`], { stdio: ['ignore', 'ignore', 'pipe'] });
cf.on('error', () => { console.error('cloudflared is not installed. See README, "Connect".'); process.exit(1); });
cf.on('exit', (code) => { console.error(`The tunnel closed (code ${code}).`); process.exit(1); });
process.on('SIGINT', () => { cf.kill(); process.exit(0); });
process.on('exit', () => cf.kill());

let log = '', started = false;
cf.stderr.on('data', (d) => {
  if (started) return;
  log += d;
  // Not api.trycloudflare.com: that one appears in error messages.
  const url = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/.exec(log)?.[0];
  if (/failed to request quick tunnel/i.test(log)) console.error(log);
  if (!url) return;
  started = true;
  process.env.PUBLIC_URL = url;
  void import('./main.ts');
});
