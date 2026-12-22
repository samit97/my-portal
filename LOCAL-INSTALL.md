# Run My Research Portal on your own computer

Good for trying it out or using it only on this PC. Nothing is reachable from the internet (it listens on 127.0.0.1 only).
Your phone cannot reach it this way; for that, use the Oracle guide later. Your data can be moved there with
**Settings › Download backup** → **Restore from file**.

## Ubuntu / Linux

1. Install Docker (once):
   ```bash
   sudo apt-get update && sudo apt-get install -y curl unzip
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER
   ```
   Log out and log in again (or restart), then check: `docker run --rm hello-world`
2. Unpack the zip (from your Downloads folder):
   ```bash
   cd ~ && unzip ~/Downloads/my-portal.zip -d my-portal && cd my-portal
   ```
3. Build and start (3–5 minutes the first time):
   ```bash
   docker compose -f docker-compose.local.yml up -d --build
   docker compose -f docker-compose.local.yml ps        # "healthy"
   ```
4. Get the one-time set-up code:
   ```bash
   docker compose -f docker-compose.local.yml logs portal | grep "SET-UP CODE"
   ```
5. Open **http://localhost:8080** → type the code, your name, e-mail and a password → **Create account**.

It starts again by itself after a restart of the computer (as long as Docker runs).

## Windows 10/11

1. Install **Docker Desktop** from https://www.docker.com/products/docker-desktop/ (accept the WSL 2 setup it offers), start it.
2. Right-click `my-portal.zip` → **Extract All** → e.g. `C:\Users\<you>\my-portal`.
3. In that folder: Shift + right-click → **Open in Terminal / PowerShell**, then run the commands of steps 3–5 above
   (they are the same; use `findstr "SET-UP"` instead of `grep "SET-UP CODE"`).

## Everyday commands (in the my-portal folder)

| What | Command |
|---|---|
| Stop | `docker compose -f docker-compose.local.yml down` (your data stays) |
| Start | `docker compose -f docker-compose.local.yml up -d` |
| New version (keeps your account and data) | `rm -rf /tmp/mpn && unzip -q ~/Downloads/my-portal.zip -d /tmp/mpn && cp -r "$(dirname "$(find /tmp/mpn -name Dockerfile | head -1)")"/. ~/my-portal/ && cd ~/my-portal && docker compose -f docker-compose.local.yml up -d --build` |
| Forgot password | `docker compose -f docker-compose.local.yml exec portal node src/cli.js reset-password` |
| Backup | Settings › **Download backup** in the portal (keep the file in OneDrive/Google Drive) |

⚠️ Never run `down -v` and never delete the `my-portal` folder's Docker volume: that is where your account and data live.
Keep the folder name `my-portal`, because Docker names the data volume after it (`my-portal_portal-data`).
