import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Send, Phone, FileText, CheckCircle, AlertCircle, Loader, MessageSquare } from 'lucide-react';

// --- Constants and Configuration ---
const STAGES = {
  LANGUAGE: 'language',
  CONSENT: 'consent',
  DATA_COLLECTION: 'data_collection',
  ELIGIBILITY: 'eligibility',
  NEGOTIATION: 'negotiation',
  SANCTION: 'sanction',
  COMPLETE: 'complete'
};

const STAGE_INFO = {
  [STAGES.LANGUAGE]: { title: 'Language Selection', icon: MessageSquare, color: 'bg-blue-500' },
  [STAGES.CONSENT]: { title: 'Consent', icon: CheckCircle, color: 'bg-green-500' },
  [STAGES.DATA_COLLECTION]: { title: 'Information Collection', icon: FileText, color: 'bg-purple-500' },
  [STAGES.ELIGIBILITY]: { title: 'Eligibility Check', icon: AlertCircle, color: 'bg-yellow-500' },
  [STAGES.NEGOTIATION]: { title: 'Loan Negotiation', icon: Phone, color: 'bg-orange-500' },
  [STAGES.SANCTION]: { title: 'Sanction Letter', icon: CheckCircle, color: 'bg-green-600' },
  [STAGES.COMPLETE]: { title: 'Application Complete', icon: CheckCircle, color: 'bg-green-600' }
};

const INITIAL_MESSAGES = [
  {
    type: 'bot',
    text: 'Which language do you want to communicate in?\nOptions: English / Hindi / Gujarati',
    timestamp: new Date()
  }
];

// --- API Configuration ---
const API_URL = 'http://127.0.0.1:5000/api/chat';

// --- Main Chatbot Component ---
const TataCapitalChatbot = () => {
  const [messages, setMessages] = useState(INITIAL_MESSAGES);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [stage, setStage] = useState(STAGES.LANGUAGE);
  const [profile, setProfile] = useState({});
  
  // A unique ID for the conversation session, created once per component load.
  const [sessionId] = useState(() => `session_${Date.now()}_${Math.random()}`);
  
  const messagesEndRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const addBotMessage = useCallback((text) => {
    setMessages(prev => [...prev, { type: 'bot', text, timestamp: new Date() }]);
  }, []);

  /**
   * This function now calls your Python backend.
   */
  const callChatAPI = async (message) => {
    try {
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          session_id: sessionId,
          message: message,
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      return await response.json();
    } catch (error) {
      console.error("Error calling backend API:", error);
      // Return a user-friendly error message if the backend is unreachable
      return {
        response: "I'm sorry, I'm having trouble connecting to the server. Please ensure the backend is running and try again.",
        stage: stage, // Keep current stage on error
        profile: profile,
      };
    }
  };

  /**
   * handleSend now calls the backend API and updates state based on the response.
   */
  const handleSend = async () => {
    if (!input.trim()) return;

    const userMessageText = input;
    const userMessage = { type: 'user', text: userMessageText, timestamp: new Date() };
    
    setMessages(prev => [...prev, userMessage]);
    setInput('');
    setIsTyping(true);

    // Call the backend and wait for the response
    const backendResponse = await callChatAPI(userMessageText);
    
    setIsTyping(false);

    // Update frontend state based on what the backend decided
    if (backendResponse) {
      addBotMessage(backendResponse.response);
      setStage(backendResponse.stage);
      setProfile(backendResponse.profile);
    }
  };
  
  const handleKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const currentStageInfo = STAGE_INFO[stage] || STAGE_INFO[STAGES.LANGUAGE];
  const StageIcon = currentStageInfo.icon;

  return (
    <div className="flex h-screen bg-gradient-to-br from-blue-50 to-purple-50 font-sans">
      {/* Sidebar */}
      <div className="w-80 bg-white shadow-xl border-r border-gray-200 flex flex-col hidden md:flex">
        <div className="p-6 bg-gradient-to-r from-purple-600 to-blue-600 text-white">
          <h1 className="text-2xl font-bold mb-2">Tata Capital</h1>
          <p className="text-sm opacity-90">Personal Loan Assistant</p>
        </div>

        {/* Progress Tracker */}
        <div className="p-6 flex-1 overflow-y-auto">
          <h2 className="text-sm font-semibold text-gray-500 uppercase mb-4 tracking-wider">Application Progress</h2>
          <div className="relative">
            <div className="absolute left-4 top-4 h-full border-l-2 border-dashed border-gray-300"></div>
            {Object.entries(STAGE_INFO).map(([key, info]) => {
              const stageIndex = Object.keys(STAGE_INFO).indexOf(key);
              const currentStageIndex = Object.keys(STAGE_INFO).indexOf(stage);
              const isActive = stage === key;
              const isPast = currentStageIndex > stageIndex;
              return (
                <div key={key} className="flex items-start mb-5 relative">
                  <div className={`z-10 flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${
                    isActive ? info.color : isPast ? 'bg-green-500' : 'bg-gray-300'
                  } text-white shadow-md`}>
                    {isPast ? <CheckCircle size={16} /> : <info.icon size={16} />}
                  </div>
                  <div className="ml-4">
                    <p className={`text-sm font-medium ${isActive ? 'text-gray-900' : 'text-gray-500'}`}>
                      {info.title}
                    </p>
                    {isActive && <p className="text-xs text-purple-600 font-semibold mt-1">Current Step</p>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Profile Info */}
        {Object.keys(profile).length > 0 && (
          <div className="p-6 bg-gray-50 border-t border-gray-200">
            <h3 className="text-sm font-semibold text-gray-700 mb-3">Your Information</h3>
            <div className="space-y-2 text-xs">
              {Object.entries(profile).map(([key, value]) => value && (
                <div key={key} className="flex justify-between">
                  <span className="text-gray-500 capitalize">{key.replace(/_/g, ' ')}:</span>
                  <span className="font-medium text-right">
                    {key === 'monthly_salary' ? `₹${parseInt(value).toLocaleString('en-IN')}` : value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Chat Area */}
      <div className="flex-1 flex flex-col bg-gray-100">
        {/* Header */}
        <div className="bg-white shadow-sm border-b border-gray-200 p-4 flex items-center justify-between">
          <div className="flex items-center">
            <div className={`w-10 h-10 rounded-full ${currentStageInfo.color} flex items-center justify-center text-white mr-3`}>
              <StageIcon size={20} />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-gray-800">{currentStageInfo.title}</h2>
              <p className="text-xs text-gray-500">AI-Powered Loan Assistant</p>
            </div>
          </div>
          <div className="text-xs text-gray-400 hidden sm:block">Powered by Gemini + LangChain</div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {messages.map((msg, idx) => (
            <div key={idx} className={`flex items-end ${msg.type === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-xl rounded-2xl px-4 py-3 shadow-sm ${
                msg.type === 'user'
                  ? 'bg-gradient-to-r from-purple-600 to-blue-600 text-white rounded-br-none'
                  : 'bg-white text-gray-800 border border-gray-100 rounded-bl-none'
              }`}>
                <p className="text-sm whitespace-pre-line leading-relaxed">{msg.text}</p>
                <p className={`text-xs mt-2 text-right ${msg.type === 'user' ? 'text-purple-200' : 'text-gray-400'}`}>
                  {msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
            </div>
          ))}
          
          {isTyping && (
            <div className="flex items-end justify-start">
              <div className="bg-white shadow-md rounded-2xl rounded-bl-none px-4 py-3 border border-gray-100">
                <div className="flex space-x-1.5">
                  <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"></div>
                  <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></div>
                  <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.4s' }}></div>
                </div>
              </div>
            </div>
          )}
          
          <div ref={messagesEndRef} />
        </div>

        {/* Input Area */}
        <div className="bg-white border-t border-gray-200 p-4">
          <div className="flex items-center space-x-3">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyPress={handleKeyPress}
              placeholder="Type your message..."
              className="flex-1 border border-gray-300 rounded-full px-6 py-3 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent transition-shadow"
              disabled={isTyping || stage === STAGES.COMPLETE}
            />
            <button
              onClick={handleSend}
              disabled={!input.trim() || isTyping || stage === STAGES.COMPLETE}
              className="bg-gradient-to-r from-purple-600 to-blue-600 text-white rounded-full p-3.5 hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-purple-500 transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none"
            >
              {isTyping ? <Loader size={20} className="animate-spin" /> : <Send size={20} />}
            </button>
          </div>
          <p className="text-xs text-gray-400 mt-2 text-center">Your data is encrypted and secure</p>
        </div>
      </div>
    </div>
  );
};

export default TataCapitalChatbot;