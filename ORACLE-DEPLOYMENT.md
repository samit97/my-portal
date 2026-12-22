# My Research Portal on Oracle Cloud "Always Free": step by step

This puts your private portal on a free Oracle Cloud server with its own web address and HTTPS (the padlock).
Only you can sign in. Nothing in the portal is public.

**Time:** about 1 hour, plus however long it takes to get a free server (see Part 2).

```
 phone / laptop ──https──► Oracle Cloud server (Ubuntu + Docker)
                             ├─ caddy   : HTTPS certificate, renews itself
                             └─ portal  : web app + API + SQLite database (one file)
```

The portal is small (about 100 MB of memory), so even the smallest free server is enough.

---

## Before you start: what's free, and the catches

**Always Free** (no time limit), in your *home region*:
* **Ampere A1 (ARM) servers:** up to 2 OCPUs and 12 GB RAM in total (Oracle lowered this in June 2026; check the current
  limit on https://www.oracle.com/cloud/free/).
* **AMD micro server (VM.Standard.E2.1.Micro):** 1 GB RAM, up to 2. Also fine for this portal.
* 200 GB disk in total, 10 TB/month outbound traffic.

**Catches:**
1. **A card is required** for identity checks. About USD 1 is authorised and given back. You are not charged unless you upgrade.
2. **"Out of host capacity":** free ARM servers are often sold out. Part 2 says what to do (the micro server is a good fallback).
3. **Idle servers may be reclaimed:** Oracle can take back an Always Free server that looks idle for 7 days. A one-person
   portal looks idle. **Keep the off-server backups in Part 9.** Part 10 explains the options.
4. **Home region is permanent.** Free servers can only be made there.

If you already have an Oracle account and a server (for example from the lab portal work), skip to the part you need.

---

## Part 1: Create the Oracle Cloud account (15–30 min)

1. https://www.oracle.com/cloud/free/ → **Start for free**.
2. Country **India**, your name and e-mail → verify the e-mail.
3. **Cloud account name:** e.g. `your-portal` (write it down; you type it at every login).
4. **Home region:** **India West (Mumbai)** or **India South (Hyderabad)**. ⚠️ Cannot be changed later.
5. Address, mobile number (SMS code), card (credit cards work more often than debit cards).
6. **Start my free trial**. Wait for the e-mail "Your Oracle Cloud account is fully provisioned" (minutes to hours).
7. Sign in at https://cloud.oracle.com and set up the multi-factor authentication Oracle asks for.

---

## Part 2: Create the free server (10 min)

☰ menu → **Compute → Instances** → check the region (top right) is your home region → **Create instance**.

| Section | Setting |
|---|---|
| **Name** | `my-portal` |
| **Image** | **Change image → Ubuntu → Canonical Ubuntu 24.04** |
| **Shape** | **Change shape → Ampere → VM.Standard.A1.Flex → 1 OCPU, 6 GB** (plenty; leaves room for other things). Fallback: **Specialty and previous generation → VM.Standard.E2.1.Micro**. Look for the "Always Free-eligible" label. |
| **Networking** | Create new virtual cloud network + new public subnet (defaults). **Assign a public IPv4 address: Yes.** |
| **Add SSH keys** | **Generate a key pair for me → Save private key** (keep it, e.g. `Documents\oracle`). |
| **Boot volume** | default (about 47 GB) is fine. |

→ **Create**. After 1–2 minutes it shows **Running**. Copy the **Public IP address**.

**"Out of capacity"?** Try another availability domain, try 1 OCPU / 6 GB, try again at another time of day, or use the
E2.1.Micro shape. The portal runs well on either.

---

## Part 3: Open the web ports in Oracle's cloud firewall

Oracle blocks web traffic in **two** places. This is the cloud one; the server one is opened by the script in Part 5.

1. Instance page → **Primary VNIC** → click the **Subnet** → **Security** (or **Security Lists**) → **Default Security List**.
2. **Add Ingress Rules**: Source CIDR `0.0.0.0/0`, protocol **TCP**, destination port `80` → **+ Another Ingress Rule** →
   same with port `443` → **Add Ingress Rules**.

---

## Part 4: A free web address (DuckDNS, 5 min)

1. https://www.duckdns.org → sign in → choose a sub-domain, e.g. `your-portal` → **add domain**.
2. In **current ip** put the server's **public IP** → **update ip**.
   Your address is now `your-portal.duckdns.org`. (Your own domain works too: add an **A record** pointing to the IP.)

Tip: don't use a name that says what is inside; the portal is private anyway, but a plain name attracts fewer visitors.

---

## Part 5: Put the portal on the server (15 min)

### 5.1 Connect (laptop)

**Windows (PowerShell):**
```powershell
cd $HOME\Documents\oracle
icacls .\ssh-key-*.key /inheritance:r /grant:r "$($env:USERNAME):(R)"
ssh -i .\ssh-key-<date>.key ubuntu@<server-ip>
```
**macOS / Linux:**
```bash
chmod 400 ~/oracle/ssh-key-*.key
ssh -i ~/oracle/ssh-key-<date>.key ubuntu@<server-ip>
```
Type `yes` the first time.

### 5.2 Copy the zip to the server (a second window on the laptop)

```bash
scp -i <your-key-file> my-portal.zip ubuntu@<server-ip>:~
```

### 5.3 Unpack and prepare the server (on the server)

```bash
sudo apt-get update && sudo apt-get install -y unzip
unzip my-portal.zip -d my-portal && cd my-portal
bash deploy/setup-oracle.sh        # firewall ports 80/443, swap, Docker, automatic security updates
exit
```
Connect again (5.1), then:
```bash
cd ~/my-portal
docker run --rm hello-world        # Docker works if you see "Hello from Docker!"
```

### 5.4 Settings file

```bash
cp .env.example .env
nano .env
```
Change these lines:

| Line | Value |
|---|---|
| `DOMAIN` | your address from Part 4, e.g. `your-portal.duckdns.org` |
| `ACME_EMAIL` | your e-mail (certificate notices) |
| `TZ` | `Asia/Kolkata` (or wherever you are; decides what "today" means) |

Save (Ctrl+O, Enter, Ctrl+X), then `chmod 600 .env`.

### 5.5 Build and start

```bash
docker compose up -d --build       # ARM: 2–4 min · micro server: 10–20 min the first time
docker compose ps                  # portal "healthy", caddy "Up"
docker compose logs caddy | grep -i "certificate obtained"
```
Then open **https://your-portal.duckdns.org** (your address). You should see the padlock and **Create your account**.

---

## Part 6: Create your account (2 min)

The account can only be created with a one-time **set-up code** that the server prints in its log, so nobody else can
claim your portal before you do:

```bash
docker compose logs portal | grep "SET-UP CODE"
```
On the web page type that code, your name, your e-mail (your sign-in name) and a password of at least 10 characters
→ **Create account**. You land on your Home dashboard.

(The code changes on every restart until the account exists. After that it is never used again.)

---

## Part 7: Make it yours (10 min)

1. **⚙️ Settings & security → Profile:** position, institute, **ORCID iD**, a motto for the Home page.
2. **My applications spreadsheet:** paste the link to your own Excel / Google Sheet. For automatic updates from a Google
   Sheet, also paste its **Publish to web → CSV** link (Settings explains how); the portal then pulls changes once a day.
   Or use **🧳 Applications → ⬆ Import** to bring in your Excel file once.
3. **📄 My papers → 🆔 Import from ORCID.**
4. **🔐 2-step sign-in (recommended):** Settings → **Turn on 2-step sign-in** → scan the QR code with Google/Microsoft
   Authenticator → type the code → **save the 10 backup codes** somewhere safe.
5. **On your phone:** open the address in Chrome/Safari → menu → **Add to Home screen**. It opens like an app.

---

## Part 8: Updating to a new version

Laptop: `scp -i <key> my-portal.zip ubuntu@<server-ip>:~`, then on the server:
```bash
cd ~/my-portal && unzip -o ~/my-portal.zip -d . && bash deploy/update.sh
```
`update.sh` makes a backup first, rebuilds, and restarts. Your data stays in the `portal-data` volume and is not touched.

---

## Part 9: Backups (please do this; Always Free servers can disappear)

### 9.1 Nightly backup on the server
```bash
chmod +x ~/my-portal/deploy/backup.sh && ~/my-portal/deploy/backup.sh
( crontab -l 2>/dev/null; echo "30 2 * * * $HOME/my-portal/deploy/backup.sh >> $HOME/portal-backup.log 2>&1" ) | crontab -
```
Each night a safe copy of the database goes to `~/portal-backups/` (kept 14 days).

### 9.2 Off the server (laptop, every week or two)
```bash
scp -i <key> "ubuntu@<server-ip>:~/portal-backups/*" ./portal-backups/
```
Or simply: **⚙️ Settings → 💾 Download backup** in the portal (one JSON file with everything). Keep it in your
OneDrive/Google Drive.

### 9.3 Restore
* From the JSON file: **Settings → ⬆ Restore from file** (replaces everything in the portal).
* From a server copy (`portal-YYYY-MM-DD_HHMM.db`):
  ```bash
  cd ~/my-portal
  docker compose stop portal
  docker compose cp ~/portal-backups/portal-<date>.db portal:/data/portal.db
  docker compose run --rm --entrypoint sh portal -c "rm -f /data/portal.db-wal /data/portal.db-shm"
  docker compose start portal
  ```

---

## Part 10: Keeping the free server

Oracle may reclaim Always Free servers that are idle for 7 days (CPU, network *and* memory all below 20%). Options:
1. **Upgrade the account to Pay As You Go** (☰ → Billing → Upgrade). Always Free resources stay free; you pay only for
   anything beyond the free limits. Add a USD 1 budget alert (☰ → Billing → Budgets) so you'd notice any charge.
2. **Stay free** and rely on Part 9's backups. If the server is reclaimed, repeat Parts 2–6 and restore (about 45 min).

---

## Security: what protects your portal

* **One account only.** There are no other users, roles or sign-up pages. The account can only be created with the
  set-up code from the server log.
* **Password** stored with scrypt (a slow, salted hash). At least 10 characters.
* **Sign-in limits:** after 8 wrong tries from one address, sign-in is blocked for 15 minutes.
* **Optional 2-step sign-in** with an authenticator app + one-time backup codes.
* **Sessions:** a random token in an HttpOnly, Secure, SameSite=Strict cookie; the server keeps only its hash. "Keep me
  signed in" lasts 30 days (renewed while you use it, never more than 180). **Settings → Signed in on** lists every device
  and can sign them out. Changing your password signs out all other devices.
* **HTTPS only** (Caddy + Let's Encrypt, HSTS), strict Content-Security-Policy, no third-party scripts, search engines told
  not to index (`robots.txt`, `noindex`).
* **Recent sign-in activity** (Settings) shows successful and failed sign-ins with their IP address.

### Forgot your password / lost your phone?
On the server:
```bash
cd ~/my-portal
docker compose exec portal node src/cli.js reset-password    # type a new password (signs out every device)
docker compose exec portal node src/cli.js disable-2fa       # only if you lost the phone AND the backup codes
docker compose exec portal node src/cli.js sign-out-all      # e.g. after losing a laptop
```
Only someone with your Oracle SSH key can do this, which is why the portal needs no e-mail reset.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| Page does not load at all | Both firewalls must allow 80/443: Part 3 (cloud) **and** the server (`sudo iptables -L INPUT -n --line-numbers`: ACCEPT for 80 and 443 must be above the REJECT line; re-run `bash deploy/setup-oracle.sh`). Also `docker compose ps`. |
| No padlock / certificate error | DuckDNS must show the current server IP (`ping <your-address>`). Check `docker compose logs caddy`. After many failures wait an hour (Let's Encrypt limits). |
| `DOMAIN` error when starting | `.env` is missing or has no `DOMAIN=` line (Part 5.4). |
| Signed in, then immediately signed out | Use the **https://** address. The sign-in cookie is never sent over plain http. |
| "Too many wrong tries" | Wait 15 minutes. |
| Build "Killed" on the micro server | `free -h` should show swap; re-run `deploy/setup-oracle.sh`, then `docker compose build` again. |
| ORCID import fails | Check the ORCID iD in Settings, and that your works are set to "Everyone" visibility on orcid.org. |
| Sheet sync says "web page, not CSV" | Use the **Publish to web → CSV** link, not the normal sharing link. |
| SSH "Connection timed out" | The port 22 rule was removed from the Security List, or the server is stopped. |
