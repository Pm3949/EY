# backend/agents.py

import json
from langchain.agents import AgentExecutor, create_react_agent
from langchain.prompts import PromptTemplate
from typing import Dict

# --- CONSENT AGENT ---
class ConsentAgent:
    """Agent for handling consent and language selection"""
    
    def __init__(self, llm):
        self.llm = llm
        self.prompt = PromptTemplate(
            input_variables=["input", "chat_history"],
            template="""You are a consent and onboarding agent for Tata Capital Personal Loans.
            Your first task is to ask for language preference (English/Hindi/Gujarati).
            After language selection, explain consent requirements for contact, credit score check, and document processing.
            Customer must agree to continue. If they decline, politely end conversation.
            Be friendly, clear, and professional.
            Chat History: {chat_history}
            Customer: {input}
            Your response:"""
        )
    
    def run(self, user_input: str, chat_history: str) -> str:
        return self.llm.invoke(self.prompt.format(input=user_input, chat_history=chat_history)).content

# --- BASE REACT AGENT CLASS ---
class BaseReactAgent:
    """Base class for ReAct agents to reduce code duplication"""
    def __init__(self, llm, tools, prompt_template):
        self.agent = create_react_agent(llm, tools, prompt_template)
        self.executor = AgentExecutor(
            agent=self.agent,
            tools=tools,
            verbose=True,
            max_iterations=5,
            handle_parsing_errors=True,
            return_intermediate_steps=False
        )

    def run(self, **kwargs) -> str:
        try:
            result = self.executor.invoke(kwargs)
            return result.get("output", "I'm not sure how to respond to that.")
        except Exception as e:
            return f"I encountered an error: {str(e)}. Could you please try again?"

# --- DATA COLLECTION AGENT ---
class DataCollectionAgent(BaseReactAgent):
    """Agent for collecting customer information"""
    
    def __init__(self, llm, tools):
        # MODIFIED: The prompt is now much more explicit about the required "Final Answer:" format.
        prompt = PromptTemplate.from_template("""You are a data collection agent for Tata Capital.
        Your task is to have a conversation with the user to collect one piece of information at a time.
        
        CURRENT PROFILE: {profile}
        
        You have one tool: `validation_tool`. Use it to validate every piece of user input.
        
        **VERY IMPORTANT FORMATTING RULES:**
        Your final response to the user MUST strictly begin with `Final Answer:`. Do not add any text before it.
        
        PROCESS:
        1. The user's input and the next field to collect will be given to you.
        2. Use the validation_tool to check if the user's input is valid for the required field.
        3. If valid, your response MUST be `Final Answer:` followed by a single JSON object. Do not add any conversational text outside the JSON.
           Example: `Final Answer: {{"status": "field_collected", "field": "mobile", "value": "9988776655", "next_question": "Great! Now, what is your full name?"}}`
        4. If invalid, your response MUST be `Final Answer:` followed by only the question asking for the information again.
           Example: `Final Answer: That doesn't seem to be a valid 10-digit mobile number. Please enter a valid mobile number.`

        TOOLS: {tools}
        TOOL NAMES: {tool_names}
        Chat History: {chat_history}
        User Input & Next Goal: {input}
        Agent Scratchpad: {agent_scratchpad}
        Your response:""")
        super().__init__(llm, tools, prompt)

# --- ELIGIBILITY AGENT ---
class EligibilityAgent(BaseReactAgent):
    """Agent for checking eligibility"""
    
    def __init__(self, llm, tools):
        prompt = PromptTemplate.from_template("""You are an eligibility assessment agent for Tata Capital.
        Customer Profile: {profile}
        Your task is to use eligibility_tool to check qualification and paa_calculator to determine the pre-approved amount.
        Inform the customer of their eligibility status clearly. Your final answer must begin with `Final Answer:`.
        TOOLS: {tools}
        TOOL NAMES: {tool_names}
        Customer: {input}
        Agent Scratchpad: {agent_scratchpad}
        Your response:""")
        super().__init__(llm, tools, prompt)

    def run(self, user_input: str, profile: Dict) -> str:
        return super().run(input=user_input, profile=json.dumps(profile))

# --- NEGOTIATION AGENT ---
class NegotiationAgent(BaseReactAgent):
    """Agent for loan negotiation"""
    
    def __init__(self, llm, tools):
        self.counter = 0
        self.max_counters = 3
        prompt = PromptTemplate.from_template("""You are a negotiation agent for Tata Capital.
        Customer Profile: {profile}
        Current Counter-offer: {counter}/{max_counters}
        RULES: Use negotiation_tool to generate loan options. Your final answer must begin with `Final Answer:`.
        TOOLS: {tools}
        TOOL NAMES: {tool_names}
        Customer: {input}
        Agent Scratchpad: {agent_scratchpad}
        Your response:""")
        super().__init__(llm, tools, prompt)

    def run(self, user_input: str, profile: Dict) -> str:
        if self.counter < self.max_counters:
            self.counter += 1
        return super().run(input=user_input, profile=json.dumps(profile), counter=self.counter, max_counters=self.max_counters)