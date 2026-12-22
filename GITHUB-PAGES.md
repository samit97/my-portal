# My Research Portal on GitHub Pages

This is a second way to run the portal. It needs no server at all: GitHub publishes the web page for free and
**your data stays inside your own browser, encrypted with your passphrase**. You can optionally keep an encrypted
copy in a **private** GitHub repository, so your phone and your computer see the same data.

The Docker version (LOCAL-INSTALL.md / ORACLE-DEPLOYMENT.md) is unchanged and still works.

Example addresses below use the repository `samit97/my-portal`. Change the name if yours is different.

---

## How it works (read once)

| | |
|---|---|
| **The code repository** (`samit97/my-portal`) | Holds only the program. It must be **public**, because GitHub Pages on a free account only publishes public repositories. It contains no notes, no passwords, no tokens. |
| **The web page** (`https://samit97.github.io/my-portal/`) | Anyone can open the address, but they only see an empty “Set up your portal” screen: there is nothing on it to read. |
| **Your data** | Saved in your browser (IndexedDB), encrypted with AES-256 using a key made from your passphrase. Nothing is sent to the web page. |
| **Sync (optional)** | A second, **private** repository (e.g. `samit97/my-portal-data`) holds one file, `portal-data.enc.json`: the same encrypted data. GitHub only ever sees scrambled text. |

**There is no “forgot passphrase”.** Nobody, not even you, can open the data without it. Write it down somewhere safe.

### What is different from the Docker version

* Sign-in is a **passphrase lock** instead of e-mail + password. No 2-step codes and no “signed-in devices” list (there is no server to check them).
* The daily pull from your published Google Sheet happens **when you open the portal** (at most once a day), not at night on a server. The 🔄 Sync sheet button still works.
* **Import from ORCID** first asks ORCID; if the browser is not allowed to, it uses OpenAlex (same papers, found by your ORCID iD).
* If you clear your browser data and sync is off, the data is gone. Turn on sync, or download a backup now and then (Settings › Backup).

Everything else (all tabs, Home dashboard, auto-save pop-ups, Excel/CSV import and export, monthly report, goals) works the same.

---

## Step 1 · Put the new code in your repository

The zip now contains a folder `.github/workflows/` with the file `pages.yml`. That file tells GitHub how to publish the page.

On your Ubuntu PC, in a terminal:

```bash
cd ~
rm -rf my-portal-new && mkdir my-portal-new && cd my-portal-new
unzip ~/Downloads/my-portal.zip
git init -b main
git config user.name "Your Name"            # once, any name
git config user.email "you@example.com"    # the e-mail of your GitHub account
git add .
git commit -m "My Research Portal with GitHub Pages edition"
git remote add origin https://github.com/samit97/my-portal.git
git push -f origin main
```

`git push` asks for your GitHub user name and, as password, a **token** (GitHub › Settings › Developer settings ›
Personal access tokens › Tokens (classic) › Generate, tick `repo` and `workflow`). `-f` replaces what is in the repository now.

Check: on github.com/samit97/my-portal you should see the folders `server`, `web`, `.github` and this file.

## Step 2 · Make the code repository public

github.com/samit97/my-portal › **Settings** › General › scroll to **Danger Zone** › **Change visibility** › **Public**.

(It only holds the program. Your data never goes into this repository.)

## Step 3 · Turn on GitHub Pages

github.com/samit97/my-portal › **Settings** › **Pages** › *Build and deployment* › **Source: GitHub Actions**.

## Step 4 · Publish

github.com/samit97/my-portal › **Actions** › **Publish to GitHub Pages** › **Run workflow** › Run workflow.
Wait for the green tick (about 1 minute). From now on, every push to `main` publishes again by itself.

Open **https://samit97.github.io/my-portal/**

## Step 5 · Create your portal

Type your name and a passphrase of at least 10 characters (twice). Tick “Keep it open on this device” if this is your
own computer. Done: you are on the Home dashboard.

## Step 6 · Bring in what you wrote in the Docker version (optional)

1. In the Docker portal (http://localhost:8080): **Settings › Backup › ⬇ Download backup**.
2. In the GitHub Pages portal: **Settings › Backup › ⬆ Restore from file** and pick that file.

## Step 7 · Store your data on GitHub too (sync, recommended)

1. **New private repository:** github.com › **+** › New repository › name `my-portal-data` › **Private** › tick
   “Add a README file” › Create.
2. **Token for it only:** GitHub › Settings › Developer settings › Personal access tokens › **Fine-grained tokens** ›
   Generate new token:
   * Expiration: 1 year (you will need a new one then)
   * Repository access: **Only select repositories** › `samit97/my-portal-data`
   * Permissions › Repository permissions › **Contents: Read and write**
   * Generate, and copy the token (starts with `github_pat_`).
3. In the portal: **Settings › ☁ Sync between my devices** › repository `samit97/my-portal-data`, paste the token ›
   **Turn on sync**. “Last sync: just now” means it worked.

The portal refuses a public repository, so your encrypted file can't end up public by mistake. The token is kept only
inside your encrypted data on that device; it is never uploaded.

## Step 8 · Your phone or a second computer

Open **https://samit97.github.io/my-portal/** › **☁ Open my data from GitHub** › repository, the token, your passphrase.
After that, changes sync by themselves (about 20 seconds after you change something, when you come back to the tab,
and every 10 minutes). Settings › Sync now forces it.

---

## Everyday questions

* **Changed the passphrase?** Do it on one device with sync on. On the other devices: Lock › ☁ Open my data from GitHub with the new passphrase.
* **Token expired?** Settings › Sync › Turn off › Turn on sync with a new token.
* **Forgot the passphrase?** “Forgot passphrase?” on the lock screen deletes the copy in that browser so you can start again. Old data can only come back from a backup file.
* **Update the program later:** unzip the new version over the folder from Step 1, then `git add . && git commit -m update && git push`. Your data is not in the repository, so updates never touch it.
* **Is the code repository being public a risk?** It only shows the program. Anyone opening the page gets an empty set-up screen in their own browser. Your data is never on that page.
