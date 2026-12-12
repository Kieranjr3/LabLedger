# LabLedger

LabLedger is a small, private dashboard for recording findings from **your own authorized cybersecurity labs and CTFs**. It stores notes and inventory; it does not scan hosts, run exploits, accept uploads, or contact external reputation services.

For a beginner exercise, open the **Labs** tab in the web app or read [Easy Red Team Lab: The Forgotten Backup](labs/easy-red-team/README.md). It is an offline, fictional evidence review with no network targets. Open a challenge from the Labs catalog to see its lab page, where you can download the evidence and submit the flag. Start the walkthrough separately for step-by-step prompts and hints; you can leave and resume it in the same browser tab. Signed-in users can also create the suggested asset and draft finding in their account. Challenge completion is saved per account.

## Run locally

Use Python 3.10 or newer. From this directory, create and activate a virtual environment, then install the dependencies:

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
```

Start the app with the virtual environment's Python:

```sh
./.venv/bin/python -m uvicorn main:app --reload
```

If you activate the virtual environment first (`source .venv/bin/activate`), you can use `python -m uvicorn main:app --reload` instead. If startup reports `ModuleNotFoundError: No module named 'pwdlib'`, the command is using a Python environment that does not have the project dependencies. Run `python -m pip install -r requirements.txt` with the virtual environment activated, then start the app with that environment's Python. `pwdlib[argon2]` is already included in `requirements.txt`.

Open <http://127.0.0.1:8000>. The SQLite database is created automatically as `labledger.db` beside the source files on first start. The development server binds to localhost by default.

## Launch from GitHub

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/Kieranjr3/LabLedger?quickstart=1&devcontainer_path=LabLedger%2F.devcontainer%2Fdevcontainer.json)

Use the button to create or resume a Codespace. It installs the dependencies, starts the app, and opens port 8000. See [`launch.html`](launch.html) for the launch page. GitHub Pages can host static HTML, but the LabLedger dashboard itself needs its FastAPI server and database.

## Optional fictional demo data

For a quick local walkthrough, stop the server and run:

```sh
python seed_demo.py
```

The command creates fictional lab machines and findings for `demo@labledger.local`, then generates and prints a random 24-character password. Save it for the demo login; it is shown only at seed time. The command refuses to run when `APP_ENV=production` is set. Do not seed a production database.

## Database and configuration

- SQLite is the default and needs no separate database service. The app creates tables on startup.
- Set `DATABASE_URL` to use a different SQLAlchemy database URL. For SQLite, use an absolute URL such as `sqlite:////srv/labledger/labledger.db` and ensure the process can write to its directory.
- Set `APP_ENV=production` when serving behind HTTPS. This enables the cookie `Secure` flag. In development, it is off so localhost HTTP works.
- For production, terminate TLS at a trusted reverse proxy and keep the app/database private. Back up the SQLite file while the app is stopped, or use SQLite's online backup mechanism.
- There are no migrations yet. Back up the database before replacing the app with a future schema version.

## Architecture

FastAPI serves both the static interface in `static/` and JSON endpoints under `/api`. The frontend is plain HTML, CSS, and vanilla JavaScript with no build step or external service calls. SQLAlchemy models users, assets, findings, and opaque login sessions in SQLite. Session cookies contain random tokens; only SHA-256 digests are stored in the database. Passwords are hashed with Argon2 through `pwdlib`.

Every asset and finding query is scoped to the authenticated owner. A finding can only be linked to an asset owned by that same user. Inputs have server-side length and choice validation, and the interface inserts user-provided strings as text nodes. The findings page can export the current filtered results to CSV, with formula-like text escaped for spreadsheet safety. Assets with findings cannot be deleted until those findings are removed.

## Limitations

This is a single-process learning app. It does not include email verification, password recovery, multi-factor authentication, automated login throttling, database migrations, or multi-instance session coordination. Use a strong unique passphrase and keep the app on trusted infrastructure. The demo seed is for local use only.
