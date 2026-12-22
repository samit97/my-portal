/**
 * Owner's emergency tools, run on the server:
 *   docker compose exec portal node src/cli.js reset-password     (asks for a new password)
 *   docker compose exec portal node src/cli.js disable-2fa        (if you lost your phone AND backup codes)
 *   docker compose exec portal node src/cli.js sign-out-all
 */
import readline from 'node:readline';
import { db, audit } from './db.js';
import { hashPassword, passwordProblem, account } from './auth.js';

const cmd = process.argv[2];
const ask = (q, hidden = false) => new Promise((resolve) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) rl._writeToOutput = (s) => { if (s.includes(q)) process.stdout.write(s); };
  rl.question(q, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(a); });
});

if (!account() && cmd !== 'help') { console.log('No account yet: open the site and use the set-up code from the log.'); process.exit(1); }
if (cmd === 'reset-password') {
  const a = await ask('New password: ', true);
  const p = passwordProblem(a);
  if (p) { console.log(p); process.exit(1); }
  const b = await ask('Same again: ', true);
  if (a !== b) { console.log('They do not match.'); process.exit(1); }
  db.prepare("UPDATE account SET pw_hash = ?, pw_changed_at = datetime('now') WHERE id = 1").run(hashPassword(a));
  db.prepare('DELETE FROM sessions').run();
  audit('password.reset_cli');
  console.log('Password changed. Every device has been signed out.');
} else if (cmd === 'disable-2fa') {
  db.prepare("UPDATE account SET totp_on = 0, totp_secret = NULL, backup_codes = '[]' WHERE id = 1").run();
  audit('2fa.disabled_cli');
  console.log('2-step sign-in is off. Sign in with your password, then turn it on again in Settings.');
} else if (cmd === 'sign-out-all') {
  db.prepare('DELETE FROM sessions').run();
  console.log('Every device has been signed out.');
} else {
  console.log('Commands: reset-password | disable-2fa | sign-out-all');
}
