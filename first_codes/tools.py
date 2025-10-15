# backend/tools.py

import json
import re
from datetime import datetime
from langchain.tools import BaseTool
from .config import LoanConfig

class ValidationTool(BaseTool):
    """Tool for validating user inputs"""
    name: str = "validation_tool"
    description: str = "Validates user inputs like mobile number, age, salary, etc."
    
    def _run(self, validation_type: str, value: str) -> str:
        """Run validation"""
        try:
            if validation_type == "mobile":
                if re.match(r'^[6-9]\d{9}$', value):
                    return json.dumps({"valid": True, "message": "Valid mobile number"})
                return json.dumps({"valid": False, "message": "Invalid mobile number. Must be 10 digits starting with 6-9"})
            
            elif validation_type == "name":
                if re.match(r'^[a-zA-Z\s]+$', value):
                    return json.dumps({"valid": True, "message": "Valid name"})
                return json.dumps({"valid": False, "message": "Name must contain only letters"})
            
            elif validation_type == "dob":
                try:
                    dob = datetime.strptime(value, "%Y-%m-%d")
                    age = (datetime.now() - dob).days // 365
                    return json.dumps({"valid": True, "age": age, "message": f"Valid DOB. Age: {age}"})
                except:
                    return json.dumps({"valid": False, "message": "Invalid date format. Use YYYY-MM-DD"})
            
            elif validation_type == "age":
                age = int(value)
                if LoanConfig.MIN_AGE <= age <= LoanConfig.MAX_AGE:
                    return json.dumps({"valid": True, "message": "Valid age"})
                return json.dumps({"valid": False, "message": f"Age must be between {LoanConfig.MIN_AGE} and {LoanConfig.MAX_AGE}"})
            
            return json.dumps({"valid": False, "message": "Unknown validation type"})
        
        except Exception as e:
            return json.dumps({"valid": False, "message": f"Validation error: {str(e)}"})
    
    async def _arun(self, validation_type: str, value: str) -> str:
        """Async run"""
        return self._run(validation_type, value)


class EligibilityTool(BaseTool):
    """Tool for checking loan eligibility"""
    name: str = "eligibility_tool"
    description: str = "Checks if customer is eligible for loan based on age, salary, credit score"
    
    def _run(self, profile_json: str) -> str:
        """Check eligibility"""
        try:
            profile = json.loads(profile_json)
            reasons, eligible = [], True
            age = profile.get("age", 0)
            employment = profile.get("employment_status", "")
            
            if employment == "Salaried":
                if not (LoanConfig.MIN_AGE_SALARIED <= age <= LoanConfig.MAX_AGE_SALARIED):
                    reasons.append(f"Age must be between {LoanConfig.MIN_AGE_SALARIED} and {LoanConfig.MAX_AGE_SALARIED} for salaried")
                    eligible = False
            elif employment == "Self-Employed":
                if not (LoanConfig.MIN_AGE_SELF_EMPLOYED <= age <= LoanConfig.MAX_AGE):
                    reasons.append(f"Age must be between {LoanConfig.MIN_AGE_SELF_EMPLOYED} and {LoanConfig.MAX_AGE} for self-employed")
                    eligible = False
            
            salary = profile.get("monthly_salary", 0)
            if employment == "Salaried" and salary > 0 and salary < LoanConfig.MIN_SALARY_SUPER_CAT:
                reasons.append(f"Minimum salary requirement is ₹{LoanConfig.MIN_SALARY_SUPER_CAT}")
                eligible = False
            
            credit_score = profile.get("credit_score", 0)
            if credit_score > 0 and credit_score < LoanConfig.MIN_CREDIT_SCORE:
                reasons.append(f"Credit score must be at least {LoanConfig.MIN_CREDIT_SCORE}")
                eligible = False
            
            return json.dumps({"eligible": eligible, "reasons": reasons, "message": "Eligible for loan" if eligible else "; ".join(reasons)})
        
        except Exception as e:
            return json.dumps({"eligible": False, "message": f"Error: {str(e)}"})

    async def _arun(self, profile_json: str) -> str: return self._run(profile_json)


class PAACalculatorTool(BaseTool):
    """Tool for calculating Pre-Approved Amount"""
    name: str = "paa_calculator"
    description: str = "Calculates Pre-Approved Amount based on salary, credit score, and FOIR"
    
    def _run(self, profile_json: str) -> str:
        try:
            profile = json.loads(profile_json)
            salary = profile.get("monthly_salary", 0)
            credit_score = profile.get("credit_score", 750)
            existing_emis = profile.get("existing_emis", 0)
            
            if salary <= 25000: foir = 0.50
            elif salary <= 50000: foir = 0.60
            elif salary <= 75000: foir = 0.65
            else: foir = 0.70
            
            emi_capacity = (salary * foir) - existing_emis
            rate_monthly, tenure = 0.12 / 12, 60
            paa = emi_capacity * ((1 - (1 + rate_monthly) ** -tenure) / rate_monthly) if emi_capacity > 0 else 0
            
            if credit_score >= 780: paa *= 1.2
            elif credit_score >= 750: paa *= 1.1
            elif credit_score < 730: paa *= 0.9
            
            employment = profile.get("employment_status", "")
            if employment == "Salaried":
                paa = min(paa, LoanConfig.MAX_LOAN_SALARIED_SUPER_CAT_A if salary >= 50000 else LoanConfig.MAX_LOAN_CAT_A)
            else:
                paa = min(paa, LoanConfig.MAX_LOAN_LOW_INCOME)
            
            return json.dumps({"paa": round(paa, 2), "emi_capacity": round(emi_capacity, 2), "foir": foir, "message": f"Pre-approved for up to ₹{round(paa, 2):,.0f}"})
        
        except Exception as e:
            return json.dumps({"paa": 0, "message": f"Error: {str(e)}"})

    async def _arun(self, profile_json: str) -> str: return self._run(profile_json)


class NegotiationTool(BaseTool):
    """Tool for negotiating loan offers"""
    name: str = "negotiation_tool"
    description: str = "Generates loan offer options based on PAA, requested amount, and credit score"

    def _calculate_emi(self, amount, rate, tenure=60):
        r = rate / 12 / 100
        return amount * r * (1 + r) ** tenure / ((1 + r) ** tenure - 1)
    
    def _run(self, negotiation_params: str) -> str:
        try:
            params = json.loads(negotiation_params)
            paa, requested, credit_score, emi_capacity = params.get("paa", 0), params.get("requested_amount", 0), params.get("credit_score", 750), params.get("emi_capacity", 0)
            
            rate_floor = next((rate for score, rate in sorted(LoanConfig.RATE_FLOORS.items(), reverse=True) if credit_score >= score), 13.5)
            
            if requested <= paa:
                offers = [
                    {"option": "A", "amount": requested, "rate": rate_floor + 2.5, "description": "Standard offer - commit today for better rate"},
                    {"option": "B", "amount": requested, "rate": rate_floor + 1.0, "description": "Recommended - best rate with instant approval"},
                    {"option": "C", "amount": requested, "rate": rate_floor + 0.5, "description": "Best available rate with e-mandate"}
                ]
                case = "rate_only"
            else:
                max_possible = min(requested, paa * 2)
                base_offers = [
                    {"option": "A", "amount": paa, "rate": rate_floor + 0.5, "description": "Lower amount at lowest rate"},
                    {"option": "B", "amount": (paa + max_possible) / 2, "rate": rate_floor + 1.5, "description": "Recommended - balanced option"},
                    {"option": "C", "amount": max_possible, "rate": rate_floor + 3.0, "description": "Maximum amount possible"}
                ]
                offers = [offer for offer in base_offers if self._calculate_emi(offer["amount"], offer["rate"]) <= emi_capacity]
                offers = offers if offers else base_offers[:1]
                case = "amount_rate_combo"

            for offer in offers:
                offer["emi"] = round(self._calculate_emi(offer["amount"], offer["rate"]), 2)
                offer["processing_fee"] = round(offer["amount"] * 0.02, 2)

            return json.dumps({"offers": offers, "case": case, "message": f"Generated {len(offers)} loan offers"})
        
        except Exception as e:
            return json.dumps({"offers": [], "message": f"Error: {str(e)}"})

    async def _arun(self, negotiation_params: str) -> str: return self._run(negotiation_params)


class EMICalculatorTool(BaseTool):
    """Tool for calculating EMI"""
    name: str = "emi_calculator"
    description: str = "Calculates EMI for given loan amount, rate, and tenure"
    
    def _run(self, params: str) -> str:
        try:
            data = json.loads(params)
            amount, rate, tenure = data.get("amount", 0), data.get("rate", 12), data.get("tenure", 60)
            rate_monthly = rate / 12 / 100
            emi = amount * rate_monthly * (1 + rate_monthly) ** tenure / ((1 + rate_monthly) ** tenure - 1)
            total_payment = emi * tenure
            return json.dumps({"emi": round(emi, 2), "total_payment": round(total_payment, 2), "total_interest": round(total_payment - amount, 2), "principal": amount, "rate": rate, "tenure": tenure})
        
        except Exception as e:
            return json.dumps({"emi": 0, "message": f"Error: {str(e)}"})

    async def _arun(self, params: str) -> str: return self._run(params)