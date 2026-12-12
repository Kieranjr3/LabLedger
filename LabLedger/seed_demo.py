"""Create a fictional, local-only demo account with a freshly generated password."""

import secrets
import string
import os

from database import Base, SessionLocal, engine
from models import Asset, Finding, User, utcnow
from security import hash_password


def main():
    if os.getenv("APP_ENV", "development").lower() == "production":
        raise SystemExit("Refusing to seed demo data when APP_ENV=production.")
    if engine.dialect.name != "sqlite":
        raise SystemExit("The demo seed only runs against SQLite. Point DATABASE_URL at a local SQLite file.")
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    email = "demo@labledger.local"
    if db.query(User).filter_by(email=email).first():
        db.close()
        print(f"The local demo account {email} already exists. Run with a fresh database to generate another demo account.")
        return

    alphabet = string.ascii_letters + string.digits + "!@#$%"
    password = "".join(secrets.choice(alphabet) for _ in range(24))
    user = User(email=email, password_hash=hash_password(password))
    db.add(user)
    db.flush()

    atlas = Asset(user_id=user.id, name="Atlas · Ubuntu 22.04", asset_type="Lab machine", environment="Isolated VM", notes="Fictional local VM in the home lab. Snapshot: clean-start.")
    papertrail = Asset(user_id=user.id, name="Papertrail Portal", asset_type="Web application", environment="Hosted CTF", notes="Fictional training application. Scope is limited to the CTF instance.")
    db.add_all([atlas, papertrail])
    db.flush()
    db.add_all([
        Finding(user_id=user.id, asset_id=atlas.id, title="SSH allows password authentication", severity="Medium", status="In Progress", description="The training VM accepts password-based SSH logins. This expands the credential attack surface in the isolated exercise.", evidence_notes="Observed in the lab configuration review on 2026-12-08. No credentials or secrets recorded.", remediation_notes="For this exercise, prefer key-based authentication and disable password login after confirming recovery access.", created_at=utcnow(), updated_at=utcnow()),
        Finding(user_id=user.id, asset_id=papertrail.id, title="Session cookie missing SameSite attribute", severity="Low", status="Open", description="A fictional CTF portal response sets a session cookie without a SameSite policy.", evidence_notes="Recorded from a manual review of the provided training response.", remediation_notes="Set SameSite=Lax or Strict based on the application flow, alongside Secure and HttpOnly.", created_at=utcnow(), updated_at=utcnow()),
        Finding(user_id=user.id, asset_id=papertrail.id, title="Verbose error reveals framework version", severity="Info", status="Resolved", description="An intentional training error page displayed a framework version string.", evidence_notes="The detail appeared only on a deliberately invalid request in the CTF instance.", remediation_notes="The exercise now returns a generic error page. Keep detailed traces in server-side logs.", created_at=utcnow(), updated_at=utcnow()),
    ])
    db.commit()
    db.close()
    print("Local demo data created.")
    print(f"Email: {email}")
    print(f"Generated password (shown once): {password}")
    print("This fictional account is intended for a local demo. Do not deploy seeded data to production.")


if __name__ == "__main__":
    main()
