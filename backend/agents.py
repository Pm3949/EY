# backend/agents.py

import json
from langchain.agents import AgentExecutor, create_react_agent
from langchain.prompts import PromptTemplate
from typing import Dict, Any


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


class BaseReactAgent:
    """
    Base class for ReAct agents to reduce code duplication.
    Supports returning either the model's final text output OR the latest tool output,
    which avoids brittle JSON parsing from LLM text.
    """
    def __init__(self, llm, tools, prompt_template):
        self.agent = create_react_agent(llm, tools, prompt_template)
        # Capture intermediate tool steps so we can reliably extract tool JSON
        self.executor = AgentExecutor(
            agent=self.agent,
            tools=tools,
            verbose=False,
            max_iterations=6,
            handle_parsing_errors=True,
            return_intermediate_steps=True,
        )

    def run(self, return_tool_output: bool = False, **kwargs) -> str:
        try:
            result: Dict[str, Any] = self.executor.invoke(kwargs)
            if return_tool_output:
                steps = result.get("intermediate_steps", [])
                # Each step is a tuple: (AgentAction, tool_output_str)
                if steps:
                    # Return the LAST tool output which should be the one we need
                    return steps[-1][1]
            # Fallback to the agent's final output
            out = result.get("output", "")
            # Clean common wrappers
            out = out.replace("Final Answer:", "").strip()
            # Remove code fences if any
            if out.startswith("```"):
                out = out.strip("`")
                # remove an optional json language tag
                out = re.sub(r'^json\n', '', out)
            return out or "I'm not sure how to respond to that."
        except Exception as e:
            return f'{{"error": "Agent error", "message": "{str(e)}"}}'


class VerificationAgent(BaseReactAgent):
    """Agent for verifying a user against the database. Returns raw tool JSON."""
    def __init__(self, llm, tools):
        prompt = PromptTemplate.from_template("""You are a customer verification agent.
        Your only job is to take a mobile number and use the `database_verification_tool`.
        Return ONLY the raw JSON from the tool without any extra words.
        
        TOOLS: {tools}
        TOOL NAMES: {tool_names}
        Mobile Number to verify: {input}
        Agent Scratchpad: {agent_scratchpad}
        """)
        super().__init__(llm, tools, prompt)

    def run(self, **kwargs) -> str:
        # Always return the tool output JSON, not the LLM text
        return super().run(return_tool_output=True, **kwargs)


class DataCollectionAgent(BaseReactAgent):
    """Agent that validates a single field by calling validation_tool. Returns raw tool JSON."""
    def __init__(self, llm, tools):
        prompt = PromptTemplate.from_template("""You are a strict validation robot.
        Use ONLY the `validation_tool` exactly once with the field and value provided in the input.
        Return ONLY the raw JSON from the tool. Do not add any commentary.
        
        Input: {input}
        TOOLS: {tools}
        TOOL NAMES: {tool_names}
        Agent Scratchpad: {agent_scratchpad}
        """)
        super().__init__(llm, tools, prompt)

    def run(self, **kwargs) -> str:
        return super().run(return_tool_output=True, **kwargs)


class EligibilityAgent(BaseReactAgent):
    """Agent for checking eligibility and then calculating PAA. Returns friendly text."""
    def __init__(self, llm, tools):
        prompt = PromptTemplate.from_template("""You are an automated eligibility assessment robot. You MUST follow these steps:
        1) You are given a complete customer profile as a JSON string in {profile}.
        2) First, use the `eligibility_tool` with the provided profile to check if the customer is eligible.
        3) If eligible, then use the `paa_calculator` with the same profile to determine their pre-approved loan amount.
        4) Based on the tool outputs, write a short, friendly final answer for the user with:
           - Eligibility status
           - Key reason(s) if not eligible
           - If eligible, the approximate pre-approved amount in ₹ with commas.
        
        Customer Profile: {profile}
        TOOLS: {tools}
        TOOL NAMES: {tool_names}
        User's request to proceed: {input}
        Agent Scratchpad: {agent_scratchpad}
        """)
        super().__init__(llm, tools, prompt)

    def run(self, user_input: str, profile: Dict) -> str:
        return super().run(input=user_input, profile=json.dumps(profile))


class NegotiationAgent(BaseReactAgent):
    """Agent for loan negotiation"""
    def __init__(self, llm, tools):
        self.counter = 0
        self.max_counters = 3
        prompt = PromptTemplate.from_template("""You are a negotiation agent for Tata Capital.
        Goal: present clear loan options to the user.
        Steps:
        1) You will receive the customer's profile and their requested loan amount.
        2) Use the `negotiation_tool` to generate loan offers.
        3) Optionally use `emi_calculator` if the user asks for any custom EMI.
        4) Present the offers clearly with Option letter, Amount (₹ with commas), Rate (%), EMI (₹ with commas), and Processing fee.
        5) If the user accepts an offer, reply with a clear confirmation line.
        
        Customer Profile: {profile}
        Current Counter-offer: {counter}/{max_counters}
        TOOLS: {tools}
        TOOL NAMES: {tool_names}
        Customer's Request: {input}
        Agent Scratchpad: {agent_scratchpad}
        """)
        super().__init__(llm, tools, prompt)

    def run(self, user_input: str, profile: Dict) -> str:
        if self.counter < self.max_counters:
            self.counter += 1
        return super().run(input=user_input, profile=json.dumps(profile), counter=self.counter, max_counters=self.max_counters)
