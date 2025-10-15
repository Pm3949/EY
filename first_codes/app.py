# backend/app.py

import os
from flask import Flask, request, jsonify
from flask_cors import CORS
from dotenv import load_dotenv
from .chatbot import TataCapitalLoanChatbot

# Load environment variables from .env file
load_dotenv()

app = Flask(__name__)
CORS(app)

# Store chatbot instances per session
chatbot_sessions = {}

@app.route('/api/chat', methods=['POST'])
def chat():
    data = request.json
    session_id = data.get('session_id', 'default')
    message = data.get('message', '')
    
    if not message:
        return jsonify({"error": "Message cannot be empty"}), 400
    
    # Get or create chatbot for the session
    if session_id not in chatbot_sessions:
        # MODIFIED: Look for GOOGLE_API_KEY instead of OPENAI_API_KEY
        api_key = os.getenv("GOOGLE_API_KEY")
        if not api_key:
            return jsonify({"error": "GOOGLE_API_KEY not configured in .env file"}), 500
        chatbot_sessions[session_id] = TataCapitalLoanChatbot(google_api_key=api_key)
    
    chatbot = chatbot_sessions[session_id]
    response = chatbot.process_message(message)
    
    return jsonify({
        'response': response,
        'stage': chatbot.current_stage,
        'profile': chatbot.customer_profile.model_dump()
    })

@app.route('/api/reset', methods=['POST'])
def reset():
    data = request.json
    session_id = data.get('session_id', 'default')
    
    if session_id in chatbot_sessions:
        del chatbot_sessions[session_id]
        return jsonify({'message': 'Session reset successfully'})
    return jsonify({'message': 'No active session to reset'})

if __name__ == '__main__':
    app.run(debug=True, port=5000)