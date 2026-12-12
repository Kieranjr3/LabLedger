from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


Severity = Literal["Critical", "High", "Medium", "Low", "Info"]
FindingStatus = Literal["Open", "In Progress", "Resolved"]
AssetType = Literal["Lab machine", "Web application", "CTF target", "Network service", "Other"]
Environment = Literal["Home lab", "Isolated VM", "Hosted CTF", "Local container", "Other"]


class InputModel(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


class Credentials(InputModel):
    model_config = ConfigDict(str_strip_whitespace=False, extra="forbid")
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return value.strip().lower()


class LoginCredentials(InputModel):
    model_config = ConfigDict(str_strip_whitespace=False, extra="forbid")
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return value.strip().lower()


class AssetInput(InputModel):
    name: str = Field(min_length=1, max_length=120)
    asset_type: AssetType
    environment: Environment
    notes: str = Field(default="", max_length=3000)


class FindingInput(InputModel):
    title: str = Field(min_length=1, max_length=160)
    severity: Severity
    status: FindingStatus
    asset_id: int = Field(gt=0)
    description: str = Field(min_length=1, max_length=10000)
    evidence_notes: str = Field(default="", max_length=10000)
    remediation_notes: str = Field(default="", max_length=10000)


class FlagSubmission(InputModel):
    flag: str = Field(min_length=1, max_length=128, pattern=r"^FLAG\{[A-Za-z0-9_-]{1,120}\}$")
