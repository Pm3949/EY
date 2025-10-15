# backend/tools.py

import json
import re
import os
from datetime import datetime, date
from langchain.tools import BaseTool
from .config import LoanConfig

def _calc_age(dob: date) -> int:
    today = date.today()
    return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))

def _get_foir_from_salary(salary: float) -> float:
    for thresh, foir in LoanConfig.FOIR_THRESHOLDS:
        if salary <= thresh:
            return foir
    return 0.70

class ValidationTool(BaseTool):
    """Tool for validating user inputs"""
    name: str = "validation_tool"
    description: str = "Validates user inputs like mobile number, name, dob, employment_status, salary, existing EMIs, etc. Expects JSON with 'validation_type' and 'value'."
    
    def _run(self, tool_input: dict) -> str:
        try:
            validation_type = tool_input.get("validation_type")
            value = tool_input.get("value")

            if not validation_type or value is None:
                return json.dumps({"valid": False, "message": "Tool input requires 'validation_type' and 'value'."})

            if validation_type == "mobile":
                if re.match(r'^[6-9]\d{9}$', str(value)):
                    return json.dumps({"valid": True, "value": str(value), "message": "Valid mobile number"})
                return json.dumps({"valid": False, "message": "Invalid mobile number. Must be 10 digits starting with 6-9"})
            
            elif validation_type == "name":
                # Allow letters, spaces, hyphen and apostrophe
                if re.match(r"^[a-zA-Z][a-zA-Z\s'\-]+$", str(value).strip()):
                    return json.dumps({"valid": True, "value": str(value).strip(), "message": "Valid name"})
                return json.dumps({"valid": False, "message": "Name must contain only letters, spaces, hyphen or apostrophe"})
            
            elif validation_type == "dob":
                try:
                    dob = datetime.strptime(str(value), "%Y-%m-%d").date()
                    age = _calc_age(dob)
                    return json.dumps({"valid": True, "value": str(value), "age": age, "message": f"Valid DOB. Age: {age}"})
                except Exception:
                    return json.dumps({"valid": False, "message": "Invalid date format. Use YYYY-MM-DD"})

            elif validation_type == "employment_status":
                val = str(value).strip().lower()
                if val in ["salaried", "salary", "employee"]:
                    return json.dumps({"valid": True, "value": "Salaried", "message": "Salaried selected."})
                if val in ["self-employed", "self employed", "business", "owner", "entrepreneur"]:
                    return json.dumps({"valid": True, "value": "Self-Employed", "message": "Self-Employed selected."})
                return json.dumps({"valid": False, "message": "Please choose 'Salaried' or 'Self-Employed'."})

            elif validation_type == "existing_emis":
                cleaned_value = str(value).lower().strip()
                if cleaned_value in ["no", "none", "0", "zero", "nil"]:
                    return json.dumps({"valid": True, "value": 0.0, "message": "Valid EMI amount (zero)."})
                numbers = re.findall(r'\d+\.?\d*', cleaned_value.replace(',', ''))
                if numbers:
                    emi_value = float(numbers[0])
                    return json.dumps({"valid": True, "value": emi_value, "message": f"Valid EMI amount ({emi_value})."})
                return json.dumps({"valid": False, "message": "Provide a valid number for existing EMIs, or say 'no'."})

            elif validation_type in ["monthly_salary", "annual_turnover"]:
                cleaned = str(value).lower().replace(',', '').strip()
                multiplier = 1.0
                # Support k, lakh/l, cr/crore
                if 'cr' in cleaned or 'crore' in cleaned:
                    multiplier = 10000000.0
                elif 'lakh' in cleaned or re.search(r'(^|\d)l($|[^a-z])', cleaned):
                    multiplier = 100000.0
                elif 'k' in cleaned:
                    multiplier = 1000.0
                # Extract first number
                numbers = re.findall(r'\d+\.?\d*', cleaned)
                if numbers:
                    amount = float(numbers[0]) * multiplier
                    if amount >= 0:
                        return json.dumps({"valid": True, "value": amount, "message": "Valid amount."})
                return json.dumps({"valid": False, "message": "Please enter a valid positive number."})

            return json.dumps({"valid": False, "message": f"Unknown validation type: {validation_type}"})
        
        except Exception as e:
            return json.dumps({"valid": False, "message": f"Validation error: {str(e)}"})
    
    async def _arun(self, tool_input: dict) -> str:
        return self._run(tool_input)

class EligibilityTool(BaseTool):
    """Tool for checking loan eligibility"""
    name: str = "eligibility_tool"
    description: str = "Checks if customer is eligible for loan based on age, salary, credit score"
    def _run(self, profile_json: str) -> str:
        try:
            profile = json.loads(profile_json)
            reasons, eligible = [], True
            age = profile.get("age", 0) or 0
            employment = (profile.get("employment_status") or "").strip()

            if employment == "Salaried":
                if not (LoanConfig.MIN_AGE_SALARIED <= age <= LoanConfig.MAX_AGE_SALARIED):
                    reasons.append(f"Age must be between {LoanConfig.MIN_AGE_SALARIED} and {LoanConfig.MAX_AGE_SALARIED} for salaried")
                    eligible = False
            elif employment == "Self-Employed":
                if not (LoanConfig.MIN_AGE_SELF_EMPLOYED <= age <= LoanConfig.MAX_AGE):
                    reasons.append(f"Age must be between {LoanConfig.MIN_AGE_SELF_EMPLOYED} and {LoanConfig.MAX_AGE} for self-employed")
                    eligible = False
            else:
                reasons.append("Employment status must be Salaried or Self-Employed")
                eligible = False
            
            salary = float(profile.get("monthly_salary") or 0)
            if employment == "Salaried" and salary > 0 and salary < LoanConfig.MIN_SALARY_SUPER_CAT:
                reasons.append(f"Minimum salary requirement is ₹{LoanConfig.MIN_SALARY_SUPER_CAT}")
                eligible = False
            
            credit_score = int(profile.get("credit_score") or 0)
            if credit_score > 0 and credit_score < LoanConfig.MIN_CREDIT_SCORE:
                reasons.append(f"Credit score must be at least {LoanConfig.MIN_CREDIT_SCORE}")
                eligible = False
            
            return json.dumps({"eligible": eligible, "reasons": reasons, "message": "Eligible for loan" if eligible else "; ".join(reasons)})
        
        except Exception as e:
            return json.dumps({"eligible": False, "message": f"Error: {str(e)}"})

    async def _arun(self, profile_json: str) -> str: return self._run(profile_json)

class PAACalculatorTool(BaseTool):
    name: str = "paa_calculator"
    description: str = "Calculates Pre-Approved Amount based on salary, credit score, and FOIR"
    def _run(self, profile_json: str) -> str:
        try:
            profile = json.loads(profile_json)
            salary = float(profile.get("monthly_salary") or 0)
            credit_score = int(profile.get("credit_score") or 750)
            existing_emis = float(profile.get("existing_emis") or 0)
            employment = profile.get("employment_status") or ""

            foir = _get_foir_from_salary(salary)
            emi_capacity = (salary * foir) - existing_emis

            # Use a 60-month horizon for PAA (more realistic than 12)
            rate_monthly, tenure = 0.12 / 12, 12
            paa = emi_capacity * ((1 - (1 + rate_monthly) ** -tenure) / rate_monthly) if emi_capacity > 0 else 0.0
            
            # Credit-score multipliers
            if credit_score >= 780: paa *= 1.2
            elif credit_score >= 750: paa *= 1.1
            elif credit_score < 730: paa *= 0.9
            
            # Caps by employment and salary segment
            if employment == "Salaried":
                cap = LoanConfig.MAX_LOAN_SALARIED_SUPER_CAT_A if salary >= 50000 else LoanConfig.MAX_LOAN_CAT_A
            else:
                cap = LoanConfig.MAX_LOAN_LOW_INCOME
            paa = min(max(paa, 0.0), cap)

            return json.dumps({
                "paa": round(paa, 2),
                "emi_capacity": round(emi_capacity, 2),
                "foir": foir,
                "message": f"Pre-approved for up to ₹{round(paa, 0):,.0f}"
            })
        
        except Exception as e:
            return json.dumps({"paa": 0, "message": f"Error: {str(e)}"})

    async def _arun(self, profile_json: str) -> str: return self._run(profile_json)

class NegotiationTool(BaseTool):
    name: str = "negotiation_tool"
    description: str = "Generates loan offer options based on PAA, requested amount, and credit score"

    def _calculate_emi(self, amount, rate, tenure=12):
        r = rate / 12 / 100
        return amount * r * (1 + r) ** tenure / ((1 + r) ** tenure - 1)

    def _run(self, negotiation_params: str) -> str:
        try:
            params = json.loads(negotiation_params)
            paa = float(params.get("paa") or 0)
            requested = float(params.get("requested_amount") or 0)
            credit_score = int(params.get("credit_score") or 750)
            emi_capacity = float(params.get("emi_capacity") or 0)
            
            # Rate floor from config
            rate_floor = 13.5
            for score, rate in sorted(LoanConfig.RATE_FLOORS.items(), reverse=True):
                if credit_score >= score:
                    rate_floor = rate
                    break
            
            offers = []
            if requested and requested <= paa:
                # Same-amount, different rates
                offers = [
                    {"option": "A", "amount": requested, "rate": rate_floor + 2.5, "description": "Standard offer - commit today for better rate"},
                    {"option": "B", "amount": requested, "rate": rate_floor + 1.0, "description": "Recommended - best rate with instant approval"},
                    {"option": "C", "amount": requested, "rate": rate_floor + 0.5, "description": "Best available rate with e-mandate"}
                ]
                case = "rate_only"
            else:
                # Cap request at 2× PAA
                max_possible = min(requested if requested else paa, paa * 2) if paa else (requested or 0)
                base_offers = [
                    {"option": "A", "amount": paa, "rate": rate_floor + 0.5, "description": "Lower amount at lowest rate"},
                    {"option": "B", "amount": (paa + max_possible) / 2 if max_possible else paa, "rate": rate_floor + 1.5, "description": "Recommended - balanced option"},
                    {"option": "C", "amount": max_possible, "rate": rate_floor + 3.0, "description": "Maximum amount possible"}
                ]
                # Filter by EMI capacity if provided
                offers = [o for o in base_offers if o["amount"] and (emi_capacity <= 0 or self._calculate_emi(o["amount"], o["rate"]) <= emi_capacity)]
                if not offers:
                    # Provide at least one feasible offer by fitting EMI capacity
                    rate = rate_floor + 2.0
                    r = rate / 12 / 100
                    tenure = 12
                    if emi_capacity > 0 and r > 0:
                        amount_cap = emi_capacity * ((1 + r) ** tenure - 1) / (r * (1 + r) ** tenure)
                        offers = [{
                            "option": "A",
                            "amount": max(LoanConfig.MIN_LOAN_AMOUNT, round(amount_cap, 2)),
                            "rate": rate,
                            "description": "Amount adjusted to fit your EMI capacity"
                        }]
                case = "amount_rate_combo"

            # Compute EMI & fees
            for offer in offers:
                offer["emi"] = round(self._calculate_emi(offer["amount"], offer["rate"]), 2)
                offer["processing_fee"] = round(offer["amount"] * 0.02, 2)

            note = None
            if requested and paa and requested > paa * 2:
                note = "Requested amount exceeds 2× PAA; showing best possible options up to that limit."

            return json.dumps({"offers": offers, "case": case, "note": note, "message": f"Generated {len(offers)} loan offers"})
        
        except Exception as e:
            return json.dumps({"offers": [], "message": f"Error: {str(e)}"})
            
    async def _arun(self, negotiation_params: str) -> str:
        return self._run(negotiation_params)

class EMICalculatorTool(BaseTool):
    name: str = "emi_calculator"
    description: str = "Calculates EMI for given loan amount, rate, and tenure"
    def _run(self, params: str) -> str:
        try:
            data = json.loads(params)
            amount = float(data.get("amount") or 0)
            rate = float(data.get("rate") or 12)
            tenure = int(data.get("tenure") or 12)
            rate_monthly = rate / 12 / 100
            if amount <= 0 or rate_monthly <= 0 or tenure <= 0:
                return json.dumps({"emi": 0, "message": "Invalid inputs"})
            emi = amount * rate_monthly * (1 + rate_monthly) ** tenure / ((1 + rate_monthly) ** tenure - 1)
            total_payment = emi * tenure
            return json.dumps({
                "emi": round(emi, 2),
                "total_payment": round(total_payment, 2),
                "total_interest": round(total_payment - amount, 2),
                "principal": amount,
                "rate": rate,
                "tenure": tenure
            })
        
        except Exception as e:
            return json.dumps({"emi": 0, "message": f"Error: {str(e)}"})
            
    async def _arun(self, params: str) -> str:
        return self._run(params)

class DatabaseVerificationTool(BaseTool):
    """Tool for verifying user data against a JSON database."""
    name: str = "database_verification_tool"
    description: str = "Checks if a user exists in the customer database based on their mobile number."

    def _run(self, mobile_number: str) -> str:
        """Looks up a user by mobile number in the database.json file."""
        try:
            base_dir = os.path.dirname(__file__)
            db_path = os.path.join(base_dir, "database.json")
            with open(db_path, 'r') as f:
                customers = json.load(f)
            
            for customer in customers:
                if str(customer.get("mobile")) == str(mobile_number):
                    return json.dumps({"status": "found", "data": customer})
            
            return json.dumps({"status": "not_found", "message": "This is a new customer."})

        except FileNotFoundError:
            return json.dumps({"status": "error", "message": "Database file not found."})
        except json.JSONDecodeError:
            return json.dumps({"status": "error", "message": "Error reading database file."})

    async def _arun(self, mobile_number: str) -> str:
        return self._run(mobile_number)
