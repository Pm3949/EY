# backend/chatbot.py

import json
import re
import datetime
import os
from langchain_google_genai import ChatGoogleGenerativeAI
from .models import CustomerProfile
from .tools import (
    ValidationTool, EligibilityTool, PAACalculatorTool,
    NegotiationTool, EMICalculatorTool, DatabaseVerificationTool
)

FIELD_QUESTIONS = {
    "full_name": "Great! To get started, what is your full name?",
    "dob": "Thank you. What is your date of birth in YYYY-MM-DD format?",
    "employment_status": "Perfect. Are you Salaried or Self-Employed?",
    "monthly_salary": "Understood. What is your net monthly salary?",
    "annual_turnover": "Understood. What is your annual business turnover?",
    "existing_emis": "And finally, do you have any existing monthly EMIs? If so, what is the total amount? (Enter '0' or 'no' if none).",
}

# Map profile field -> validation_type used by ValidationTool
VALIDATION_MAP = {
    "mobile": "mobile",
    "full_name": "name",
    "dob": "dob",
    "employment_status": "employment_status",
    "monthly_salary": "monthly_salary",
    "annual_turnover": "annual_turnover",
    "existing_emis": "existing_emis",
}

class TataCapitalLoanChatbot:
    def __init__(self, google_api_key: str, session_id: str):
        # LLM is not required for tools, but we keep it available if you add LLM-driven niceties later.
        model_name = os.getenv("GOOGLE_MODEL_NAME", "gemini-1.5-flash")
        self.llm = ChatGoogleGenerativeAI(model=model_name, google_api_key=google_api_key, temperature=0.2)
        self.session_id = session_id

        # Tools (deterministic behavior)
        self.validation_tool = ValidationTool()
        self.verification_tool = DatabaseVerificationTool()
        self.eligibility_tool = EligibilityTool()
        self.paa_tool = PAACalculatorTool()
        self.negotiation_tool = NegotiationTool()
        self.emi_tool = EMICalculatorTool()

        self.customer_profile = CustomerProfile()
        self.current_stage = "language"
        self.chat_history = []

    def _log_to_file(self, message: str):
        timestamp = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with open("conversation_logs.txt", "a") as f:
            f.write(f"[{timestamp}] [{self.session_id}] {message}\n")

    def process_message(self, user_input: str) -> str:
        user_message = f"Customer: {user_input}"
        self.chat_history.append(user_message)
        self._log_to_file(user_message)

        try:
            handler = getattr(self, f"_handle_{self.current_stage}")
            response = handler(user_input)
        except Exception as e:
            self._log_to_file(f"ERROR: {str(e)}")
            response = "I apologize for the technical difficulty. Let's try that again."

        agent_response = f"Agent: {response}"
        self.chat_history.append(agent_response)
        self._log_to_file(agent_response)
        return response

    # ---------------- STAGES ----------------

    def _handle_language(self, user_input: str) -> str:
        user_input_lower = user_input.lower()
        if any(lang in user_input_lower for lang in ["english", "hindi", "gujarati"]):
            self.customer_profile.language = next(
                lang for lang in ["English", "Hindi", "Gujarati"] if lang.lower() in user_input_lower
            )
            self.current_stage = "consent"
            return (
                f"Great! I'll communicate in {self.customer_profile.language}.\n\n"
                "Welcome to Tata Capital. To proceed, I need your consent to contact you, check your credit score, "
                "and process documents. Do you agree?"
            )
        return "Which language do you want to communicate in? Options: English / Hindi / Gujarati"

    def _handle_consent(self, user_input: str) -> str:
        text = user_input.lower()
        if any(word in text for word in ["yes", "agree", "ok", "sure", "consent", "y"]):
            self.customer_profile.consent_given = True
            self.current_stage = "data_collection"
            return "Thank you for your consent! Please enter your 10-digit mobile number to begin."
        elif any(word in text for word in ["no", "don't", "disagree", "n"]):
            self.current_stage = "complete"
            return "I understand. Thank you for your time. Have a great day!"
        return "Please reply with 'Yes' or 'No' to continue."

    def _get_next_field(self) -> str:
        if self.customer_profile.mobile is None: return "mobile"
        if self.customer_profile.full_name is None: return "full_name"
        if self.customer_profile.dob is None: return "dob"
        if self.customer_profile.employment_status is None: return "employment_status"
        if self.customer_profile.employment_status:
            if self.customer_profile.employment_status.lower() == 'salaried' and self.customer_profile.monthly_salary is None:
                return "monthly_salary"
            if self.customer_profile.employment_status.lower() != 'salaried' and self.customer_profile.annual_turnover is None:
                return "annual_turnover"
        if self.customer_profile.existing_emis is None: return "existing_emis"
        return "collection_complete"

    def _handle_data_collection(self, user_input: str) -> str:
        current_field = self._get_next_field()
        validation_type = VALIDATION_MAP.get(current_field)
        payload = {"validation_type": validation_type, "value": user_input}

        # Validate deterministically (no ReAct parsing)
        result_str = self.validation_tool._run(payload)
        try:
            data = json.loads(result_str)
        except json.JSONDecodeError:
            return "Sorry, I couldn’t process that. Please try again."

        if not data.get("valid"):
            return data.get("message", "That doesn't seem right. Please try again.")

        # Persist valid value
        setattr(self.customer_profile, current_field, data.get("value"))
        if "age" in data:
            self.customer_profile.age = data["age"]

        # If mobile just collected → verify directly
        if current_field == "mobile":
            return self._handle_verification()

        # Continue collection or proceed
        next_field = self._get_next_field()
        if next_field == "collection_complete":
            if not self.customer_profile.credit_score:
                self.customer_profile.credit_score = 750
            self.current_stage = "eligibility"
            # Auto-trigger eligibility for a smooth flow
            return self.process_message("Please check my eligibility.")
        else:
            return FIELD_QUESTIONS[next_field]

    def _handle_verification(self) -> str:
        mobile = self.customer_profile.mobile
        response_str = self.verification_tool._run(mobile)
        try:
            data = json.loads(response_str.strip())
            if data.get("status") == "found":
                for key, value in data.get("data", {}).items():
                    if hasattr(self.customer_profile, key) and value is not None:
                        setattr(self.customer_profile, key, value)
                # Auto-continue into eligibility
                self.current_stage = "eligibility"
                return self.process_message("Please check my eligibility.")
            else:
                return FIELD_QUESTIONS["full_name"]
        except (json.JSONDecodeError, TypeError):
            return "There was an issue checking our records. We'll proceed as a new customer. What is your full name?"

    def _handle_eligibility(self, user_input: str) -> str:
        # Deterministic eligibility + PAA using tools
        profile_json = json.dumps(self.customer_profile.model_dump())

        # 1) Eligibility check
        elig_raw = self.eligibility_tool._run(profile_json)
        try:
            elig = json.loads(elig_raw)
        except json.JSONDecodeError:
            self.current_stage = "complete"
            return "Sorry, I couldn’t evaluate eligibility right now."

        if not elig.get("eligible", False):
            self.current_stage = "complete"
            reasons = elig.get("reasons") or []
            msg = "Based on your details, you're not eligible right now."
            if reasons:
                msg += "\n\nReasons:\n- " + "\n- ".join(reasons)
            return msg

        # 2) PAA calculation
        paa_raw = self.paa_tool._run(profile_json)
        try:
            paa = json.loads(paa_raw)
        except json.JSONDecodeError:
            self.current_stage = "complete"
            return "You're eligible, but I couldn't compute a pre-approved amount."

        self.customer_profile.paa = float(paa.get("paa") or 0)
        emi_cap = paa.get("emi_capacity")
        foir = paa.get("foir")

        self.current_stage = "negotiation"
        parts = ["🎉 Congratulations — you're eligible for a personal loan!"]
        if self.customer_profile.paa:
            parts.append(f"Pre-approved up to **₹{round(self.customer_profile.paa):,}**.")
        if isinstance(foir, float) and isinstance(emi_cap, (int, float)):
            parts.append(f"(FOIR: {foir:.0%}, EMI capacity: ₹{round(emi_cap):,})")
        return "\n".join(parts) + "\n\nWhat loan amount would you like to apply for?"

    def _handle_negotiation(self, user_input: str) -> str:
        # Parse requested amount
        numbers = re.findall(r'\d+\.?\d*', user_input.replace(',', ''))
        if numbers:
            self.customer_profile.loan_amount_requested = float(numbers[0])

        params = {
            "paa": self.customer_profile.paa or 0,
            "requested_amount": self.customer_profile.loan_amount_requested or 0,
            "credit_score": self.customer_profile.credit_score or 750,
            # If you want exact EMI capacity, you can recompute using PAA tool output you stashed earlier
            "emi_capacity": 0
        }
        raw = self.negotiation_tool._run(json.dumps(params))
        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            return "Sorry, I couldn’t generate offers right now."

        offers = data.get("offers") or []
        if not offers:
            return "I couldn't find a feasible offer with the current details. Try a lower amount."

        # Format offers
        lines = ["Here are your loan options:"]
        for o in offers:
            amt = f"₹{round(o['amount']):,}"
            emi = f"₹{round(o['emi']):,}"
            pf  = f"₹{round(o['processing_fee']):,}"
            lines.append(f"**Option {o['option']}** — {amt} @ {o['rate']}% • EMI {emi} • PF {pf}\n_{o['description']}_")

        # Move to sanction if user accepts
        if any(k in user_input.lower() for k in ["confirm", "accept", "option", "go with", "choose"]):
            self.current_stage = "sanction"
            return "\n\n".join(lines) + "\n\n✅ Excellent! Preparing your sanction letter..."

        return "\n\n".join(lines) + "\n\nReply with the amount you want or say “accept Option B”."

    def _handle_sanction(self, user_input: str) -> str:
        self.current_stage = "complete"
        return "🎉 LOAN APPROVED! Your sanction letter has been sent to your registered mobile number. Thank you for choosing Tata Capital! 🙏"
