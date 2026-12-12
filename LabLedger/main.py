import os
import hmac
from io import BytesIO
from contextlib import asynccontextmanager
from datetime import timezone
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response, status
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from database import Base, SessionLocal, engine
from models import Asset, Finding, LabCompletion, LoginSession, User, utcnow
from schemas import AssetInput, Credentials, FindingInput, FlagSubmission, LoginCredentials
from security import digest_session_token, hash_password, new_session_token, session_expiry, verify_password


PROJECT_DIR = Path(__file__).resolve().parent
LAB_DIR = PROJECT_DIR / "labs" / "easy-red-team"
EASY_LAB_KEY = "easy-red-team-forgotten-backup-v1"
EASY_LAB_FLAG = "FLAG{backup_trail_found}"
COOKIE_NAME = "labledger_session"
SESSION_MAX_AGE = 14 * 24 * 60 * 60
COOKIE_SECURE = os.getenv("APP_ENV", "development").lower() == "production"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(title="LabLedger", version="1.0.0", docs_url=None, redoc_url=None, lifespan=lifespan)
app.mount("/static", StaticFiles(directory=PROJECT_DIR / "static"), name="static")


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def stamp(value):
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat().replace("+00:00", "Z")


def user_view(user: User):
    return {"id": user.id, "email": user.email, "created_at": stamp(user.created_at)}


def asset_view(asset: Asset):
    return {
        "id": asset.id,
        "name": asset.name,
        "asset_type": asset.asset_type,
        "environment": asset.environment,
        "notes": asset.notes,
        "finding_count": len(asset.findings),
        "created_at": stamp(asset.created_at),
        "updated_at": stamp(asset.updated_at),
    }


def finding_view(finding: Finding):
    return {
        "id": finding.id,
        "title": finding.title,
        "severity": finding.severity,
        "status": finding.status,
        "asset_id": finding.asset_id,
        "asset_name": finding.asset.name,
        "description": finding.description,
        "evidence_notes": finding.evidence_notes,
        "remediation_notes": finding.remediation_notes,
        "created_at": stamp(finding.created_at),
        "updated_at": stamp(finding.updated_at),
    }


def set_session_cookie(response: Response, token: str):
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        max_age=SESSION_MAX_AGE,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="strict",
        path="/",
    )


def issue_session(user: User, db: Session, response: Response):
    token = new_session_token()
    db.add(LoginSession(token_hash=digest_session_token(token), user_id=user.id, expires_at=session_expiry()))
    db.commit()
    set_session_cookie(response, token)


def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    token = request.cookies.get(COOKIE_NAME)
    if not token or len(token) > 256:
        raise HTTPException(status_code=401, detail="Please sign in to continue.")
    session = db.scalar(select(LoginSession).where(LoginSession.token_hash == digest_session_token(token)))
    if session is None:
        raise HTTPException(status_code=401, detail="Please sign in to continue.")
    if session.expires_at <= utcnow():
        db.delete(session)
        db.commit()
        raise HTTPException(status_code=401, detail="Your session expired. Please sign in again.")
    user = db.get(User, session.user_id)
    if user is None:
        db.delete(session)
        db.commit()
        raise HTTPException(status_code=401, detail="Please sign in to continue.")
    return user


def ensure_owned_asset(db: Session, user_id: int, asset_id: int) -> Asset:
    asset = db.scalar(select(Asset).where(Asset.id == asset_id, Asset.user_id == user_id))
    if asset is None:
        raise HTTPException(status_code=404, detail="Asset not found.")
    return asset


def ensure_owned_finding(db: Session, user_id: int, finding_id: int) -> Finding:
    finding = db.scalar(select(Finding).where(Finding.id == finding_id, Finding.user_id == user_id))
    if finding is None:
        raise HTTPException(status_code=404, detail="Finding not found.")
    return finding


@app.get("/")
def home():
    return FileResponse(PROJECT_DIR / "static" / "index.html")


@app.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
def register(data: Credentials, response: Response, db: Session = Depends(get_db)):
    user = User(email=str(data.email), password_hash=hash_password(data.password))
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="An account with that email already exists.")
    db.refresh(user)
    issue_session(user, db, response)
    return {"user": user_view(user)}


@app.post("/api/auth/login")
def login(data: LoginCredentials, response: Response, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == str(data.email)))
    if user is None or not verify_password(data.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Email or password is incorrect.")
    issue_session(user, db, response)
    return {"user": user_view(user)}


@app.post("/api/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    token = request.cookies.get(COOKIE_NAME)
    if token and len(token) <= 256:
        session = db.scalar(select(LoginSession).where(LoginSession.token_hash == digest_session_token(token)))
        if session is not None:
            db.delete(session)
            db.commit()
    response.delete_cookie(COOKIE_NAME, path="/", httponly=True, secure=COOKIE_SECURE, samesite="strict")
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@app.get("/api/auth/me")
def me(user: User = Depends(current_user)):
    return {"user": user_view(user)}


@app.get("/api/labs/easy-red-team/download")
def download_easy_lab(_user: User = Depends(current_user)):
    """Download the player brief and fictional evidence as a ZIP."""
    archive = BytesIO()
    evidence_dir = LAB_DIR / "evidence"
    files = [LAB_DIR / "PLAYER.md", *sorted(evidence_dir.rglob("*"))]
    with ZipFile(archive, "w", compression=ZIP_DEFLATED) as zipped:
        for path in files:
            if path.is_file():
                zipped.write(path, arcname=Path("forgotten-backup") / path.relative_to(LAB_DIR))
    return Response(
        content=archive.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="labledger-forgotten-backup.zip"'},
    )


@app.get("/api/labs/easy-red-team/status")
def easy_lab_status(user: User = Depends(current_user), db: Session = Depends(get_db)):
    completion = db.scalar(
        select(LabCompletion).where(
            LabCompletion.user_id == user.id,
            LabCompletion.lab_key == EASY_LAB_KEY,
        )
    )
    return {
        "completed": completion is not None,
        "completed_at": stamp(completion.completed_at) if completion else None,
    }


@app.post("/api/labs/easy-red-team/submit")
def submit_easy_lab_flag(data: FlagSubmission, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not hmac.compare_digest(data.flag.strip(), EASY_LAB_FLAG):
        return {"correct": False}
    completion = db.scalar(
        select(LabCompletion).where(
            LabCompletion.user_id == user.id,
            LabCompletion.lab_key == EASY_LAB_KEY,
        )
    )
    if completion is None:
        completion = LabCompletion(user_id=user.id, lab_key=EASY_LAB_KEY)
        db.add(completion)
        db.commit()
        db.refresh(completion)
    return {"correct": True, "completed_at": stamp(completion.completed_at)}


@app.get("/api/assets")
def list_assets(user: User = Depends(current_user), db: Session = Depends(get_db)):
    assets = db.scalars(select(Asset).where(Asset.user_id == user.id).order_by(Asset.name)).all()
    return [asset_view(asset) for asset in assets]


@app.post("/api/assets", status_code=status.HTTP_201_CREATED)
def create_asset(data: AssetInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    asset = Asset(user_id=user.id, **data.model_dump())
    db.add(asset)
    db.commit()
    db.refresh(asset)
    return asset_view(asset)


@app.get("/api/assets/{asset_id}")
def get_asset(asset_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return asset_view(ensure_owned_asset(db, user.id, asset_id))


@app.put("/api/assets/{asset_id}")
def update_asset(asset_id: int, data: AssetInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    asset = ensure_owned_asset(db, user.id, asset_id)
    for key, value in data.model_dump().items():
        setattr(asset, key, value)
    asset.updated_at = utcnow()
    db.commit()
    db.refresh(asset)
    return asset_view(asset)


@app.delete("/api/assets/{asset_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_asset(asset_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    asset = ensure_owned_asset(db, user.id, asset_id)
    if db.scalar(select(func.count(Finding.id)).where(Finding.asset_id == asset.id)):
        raise HTTPException(status_code=409, detail="Move or delete this asset’s findings before deleting the asset.")
    db.delete(asset)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/api/findings")
def list_findings(
    severity: str | None = Query(default=None, pattern="^(Critical|High|Medium|Low|Info)$"),
    finding_status: str | None = Query(default=None, alias="status", pattern="^(Open|In Progress|Resolved)$"),
    asset_id: int | None = Query(default=None, gt=0),
    q: str | None = Query(default=None, max_length=120),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    statement = select(Finding).join(Asset, Finding.asset_id == Asset.id).where(Finding.user_id == user.id)
    if severity:
        statement = statement.where(Finding.severity == severity)
    if finding_status:
        statement = statement.where(Finding.status == finding_status)
    if asset_id:
        statement = statement.where(Finding.asset_id == asset_id)
    if q and q.strip():
        escaped = q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        statement = statement.where(or_(Finding.title.ilike(pattern, escape="\\"), Finding.description.ilike(pattern, escape="\\"), Asset.name.ilike(pattern, escape="\\")))
    findings = db.scalars(statement.order_by(Finding.updated_at.desc(), Finding.id.desc())).all()
    return [finding_view(finding) for finding in findings]


@app.post("/api/findings", status_code=status.HTTP_201_CREATED)
def create_finding(data: FindingInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    ensure_owned_asset(db, user.id, data.asset_id)
    finding = Finding(user_id=user.id, **data.model_dump())
    db.add(finding)
    db.commit()
    db.refresh(finding)
    return finding_view(finding)


@app.get("/api/findings/{finding_id}")
def get_finding(finding_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return finding_view(ensure_owned_finding(db, user.id, finding_id))


@app.put("/api/findings/{finding_id}")
def update_finding(finding_id: int, data: FindingInput, user: User = Depends(current_user), db: Session = Depends(get_db)):
    finding = ensure_owned_finding(db, user.id, finding_id)
    ensure_owned_asset(db, user.id, data.asset_id)
    for key, value in data.model_dump().items():
        setattr(finding, key, value)
    finding.updated_at = utcnow()
    db.commit()
    db.refresh(finding)
    return finding_view(finding)


@app.delete("/api/findings/{finding_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_finding(finding_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    finding = ensure_owned_finding(db, user.id, finding_id)
    db.delete(finding)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/api/dashboard")
def dashboard(user: User = Depends(current_user), db: Session = Depends(get_db)):
    severities = ("Critical", "High", "Medium", "Low", "Info")
    statuses = ("Open", "In Progress", "Resolved")
    severity_counts = dict(db.execute(select(Finding.severity, func.count(Finding.id)).where(Finding.user_id == user.id).group_by(Finding.severity)).all())
    status_counts = dict(db.execute(select(Finding.status, func.count(Finding.id)).where(Finding.user_id == user.id).group_by(Finding.status)).all())
    total_findings = sum(severity_counts.values())
    total_assets = db.scalar(select(func.count(Asset.id)).where(Asset.user_id == user.id)) or 0
    recent = db.scalars(select(Finding).where(Finding.user_id == user.id).order_by(Finding.updated_at.desc(), Finding.id.desc()).limit(5)).all()
    return {
        "total_findings": total_findings,
        "total_assets": total_assets,
        "open_findings": status_counts.get("Open", 0) + status_counts.get("In Progress", 0),
        "severity_counts": {key: severity_counts.get(key, 0) for key in severities},
        "status_counts": {key: status_counts.get(key, 0) for key in statuses},
        "recent_findings": [finding_view(item) for item in recent],
    }
