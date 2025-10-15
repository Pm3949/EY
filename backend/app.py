# backend/app.py

import os
from flask import Flask, request, jsonify
from flask_cors import CORS
from dotenv import load_dotenv

# Support running as a module or as a script
try:
    from .chatbot import TataCapitalLoanChatbot  # type: ignore
except Exception:
    from chatbot import TataCapitalLoanChatbot  # fallback when run directly

load_dotenv()
app = Flask(__name__)
CORS(app)
chatbot_sessions = {}

@app.errorhandler(Exception)
def handle_exception(e):
    return jsonify({"error": "Internal server error", "message": str(e)}), 500

@app.route('/api/chat', methods=['POST'])
def chat():
    data = request.json or {}
    session_id = data.get('session_id', 'default')
    message = (data.get('message') or '').strip()
    
    if not message:
        return jsonify({"error": "Message cannot be empty"}), 400
    
    if session_id not in chatbot_sessions:
        api_key = os.getenv("GOOGLE_API_KEY")
        if not api_key:
            return jsonify({"error": "GOOGLE_API_KEY not configured in .env file"}), 500
        chatbot_sessions[session_id] = TataCapitalLoanChatbot(google_api_key=api_key, session_id=session_id)
    
    chatbot = chatbot_sessions[session_id]
    response = chatbot.process_message(message)
    
    try:
        profile_dump = chatbot.customer_profile.model_dump()
    except Exception:
        profile_dump = {}
    
    return jsonify({
        'response': response,
        'stage': chatbot.current_stage,
        'profile': profile_dump
    })

@app.route('/api/reset', methods=['POST'])
def reset():
    data = request.json or {}
    session_id = data.get('session_id', 'default')
    if session_id in chatbot_sessions:
        del chatbot_sessions[session_id]
    return jsonify({'message': 'Session reset successfully'})

if __name__ == '__main__':
    # Allow running via `python backend/app.py`
    app.run(debug=True, port=5000)
