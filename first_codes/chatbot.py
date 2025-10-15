# backend/chatbot.py

import json
import re
# MODIFIED: Switched from OpenAI to Google's Gemini model
from langchain_google_genai import ChatGoogleGenerativeAI
from .models import CustomerProfile
from .tools import ValidationTool, EligibilityTool, PAACalculatorTool, NegotiationTool, EMICalculatorTool
from .agents import ConsentAgent, DataCollectionAgent, EligibilityAgent, NegotiationAgent

class TataCapitalLoanChatbot:
    """Main orchestrator for the loan chatbot"""
    
    def __init__(self, google_api_key: str):
        # MODIFIED: Initialized ChatGoogleGenerativeAI with a Gemini model
        self.llm = ChatGoogleGenerativeAI(
            temperature=0.7, 
            model="gemini-2.5-flash", 
            google_api_key=google_api_key
        )
        
        # Initialize tools & agents
        self.data_tools = [ValidationTool()]
        self.eligibility_tools = [EligibilityTool(), PAACalculatorTool()]
        self.negotiation_tools = [NegotiationTool(), EMICalculatorTool()]
        
        self.consent_agent = ConsentAgent(self.llm)
        self.data_agent = DataCollectionAgent(self.llm, self.data_tools)
        self.eligibility_agent = EligibilityAgent(self.llm, self.eligibility_tools)
        self.negotiation_agent = NegotiationAgent(self.llm, self.negotiation_tools)
        
        # State management
        self.customer_profile = CustomerProfile()
        self.current_stage = "language"
        self.chat_history = []
        
    def process_message(self, user_input: str) -> str:
        """Process user message and route to appropriate agent"""
        self.chat_history.append(f"Customer: {user_input}")
        
        try:
            handler = getattr(self, f"_handle_{self.current_stage}")
            response = handler(user_input)
        except Exception as e:
            response = f"I apologize for the technical difficulty: {str(e)}. Let's start over."
            self.current_stage = "language"
            
        self.chat_history.append(f"Agent: {response}")
        return response
    
    # ... rest of the chatbot.py file remains the same ...
    def _handle_language(self, user_input: str) -> str:
        user_input_lower = user_input.lower()
        if any(lang in user_input_lower for lang in ["english", "hindi", "gujarati"]):
            self.customer_profile.language = next(lang for lang in ["English", "Hindi", "Gujarati"] if lang.lower() in user_input_lower)
            self.current_stage = "consent"
            return f"Great! I'll communicate in {self.customer_profile.language}.\n\nWelcome to Tata Capital. To proceed, I need your consent to contact you, check your credit score, and process documents. Do you agree?"
        return "Which language do you want to communicate in? Options: English / Hindi / Gujarati"
    
    def _handle_consent(self, user_input: str) -> str:
        if any(word in user_input.lower() for word in ["yes", "agree", "ok", "sure", "consent"]):
            self.customer_profile.consent_given = True
            self.current_stage = "data_collection"
            return "Thank you for your consent! Please enter your 10-digit mobile number."
        elif any(word in user_input.lower() for word in ["no", "don't", "disagree"]):
            return "I understand. Thank you for your time. Have a great day!"
        return "Please reply with 'Yes' or 'No' to continue."

    def _update_profile_from_agent(self, agent_response_str: str):
        """Extracts JSON from agent response and updates the customer profile."""
        json_match = re.search(r'\{.*\}', agent_response_str, re.DOTALL)
        if not json_match:
            return

        try:
            data = json.loads(json_match.group())
            if data.get("status") == "field_collected":
                field_name = data.get("field")
                field_value = data.get("value")
                if hasattr(self.customer_profile, field_name):
                    setattr(self.customer_profile, field_name, field_value)
                    print(f"Updated profile: {field_name} = {field_value}") # Debug print
        except (json.JSONDecodeError, AttributeError) as e:
            print(f"Could not parse agent JSON or update profile: {e}")

    def _handle_data_collection(self, user_input: str) -> str:
        chat_history_str = "\n".join(self.chat_history[-10:])
        
        next_field = "mobile"
        if self.customer_profile.mobile: next_field = "full_name"
        if self.customer_profile.full_name: next_field = "dob"
        if self.customer_profile.dob: next_field = "employment_status"

        prompt_input = f"The user's input is '{user_input}'. The next piece of information to collect is '{next_field}'."
        
        response = self.data_agent.run(input=prompt_input, chat_history=chat_history_str, profile=self.customer_profile.model_dump_json())
        
        self._update_profile_from_agent(response)
        
        if self.customer_profile.employment_status:
            self.current_stage = "eligibility"
            return response + "\n\nThank you for providing all the details! Now checking your eligibility..."
        
        return response
    
    def _handle_eligibility(self, user_input: str) -> str:
        profile_dict = self.customer_profile.model_dump()
        response = self.eligibility_agent.run(user_input, profile_dict)
        if "congratulations" in response.lower():
            self.current_stage = "negotiation"
            return response + "\n\nWhat loan amount would you like to apply for?"
        return response
    
    def _handle_negotiation(self, user_input: str) -> str:
        profile_dict = self.customer_profile.model_dump()
        response = self.negotiation_agent.run(user_input, profile_dict)
        if any(word in user_input.lower() for word in ["confirm", "accept", "option"]):
            self.current_stage = "sanction"
            return response + "\n\n✅ Excellent! Preparing your sanction letter..."
        return response
        
    def _handle_sanction(self, user_input: str) -> str:
        return """🎉 LOAN APPROVED!
        Sanction Letter Summary:
        ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        Next Steps:
        1. Upload KYC documents (Aadhaar, PAN)
        2. Complete e-mandate setup
        3. Funds disbursed within 48 hours
        Thank you for choosing Tata Capital! 🙏"""