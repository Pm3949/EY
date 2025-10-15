# backend/models.py

from pydantic import BaseModel
from typing import Optional

class CustomerProfile(BaseModel):
    """Customer profile data model"""
    mobile: Optional[str] = None
    full_name: Optional[str] = None
    dob: Optional[str] = None
    age: Optional[int] = None
    employment_status: Optional[str] = None
    employer_name: Optional[str] = None
    monthly_salary: Optional[float] = None
    annual_turnover: Optional[float] = None
    credit_score: Optional[int] = None
    loan_amount_requested: Optional[float] = None
    existing_emis: Optional[float] = 0.0
    paa: Optional[float] = None  # Pre-Approved Amount
    consent_given: bool = False
    language: str = "English"
    kyc_uploaded: bool = False
    documents_uploaded: bool = False

class LoanOffer(BaseModel):
    """Loan offer structure"""
    amount: float
    rate: float
    tenure: int = 60  # months
    emi: float
    processing_fee: float
    description: str
