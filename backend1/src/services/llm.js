// src/services/llm.js
import { GoogleGenerativeAI, HarmCategory, HarmBlockThreshold } from '@google/generative-ai';

const API_KEY = process.env.GOOGLE_API_KEY;
const MODEL_NAME = process.env.GEMINI_MODEL || 'gemini-2.0-flash'; // pro = better reasoning for negotiation

const genAI = API_KEY ? new GoogleGenerativeAI(API_KEY) : null;

const safetySettings = [
  { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,  threshold: HarmBlockThreshold.BLOCK_NONE },
  { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,        threshold: HarmBlockThreshold.BLOCK_NONE },
  { category: HarmCategory.HARM_CATEGORY_HARASSMENT,         threshold: HarmBlockThreshold.BLOCK_NONE },
  { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,  threshold: HarmBlockThreshold.BLOCK_NONE },
];


function getModel() {
  if (!genAI) return null;
  return genAI.getGenerativeModel({ model: MODEL_NAME, safetySettings });
}

/**
 * Policy-bound response generator.
 * - You provide "facts" (numbers from tools) and "policy" (hard constraints).
 * - Model must ONLY reference numbers inside facts.
 * - Never invent new offers/rates/amounts/fees beyond provided facts.
 * - Style/tone are customizable.
 */

export async function respondWithPolicy({
  role = 'Banking assistant',
  userText = '',
  history = [],
  facts = {},
  policy = {},
  tone = 'concise, friendly, helpful',
  fallbackText = 'Thanks. Please choose an option or provide more details.',
}) {
  try {
    const model = getModel();
    if (!model) return fallbackText;

    const formattedHistory = history.map(h => `${h.role === 'user' ? 'USER' : 'ASSISTANT'}: ${h.text}`).join('\n');

    const sys = [
      `You are a ${role}.`,
      `You MUST NOT invent numbers or facts.`,
      `You MUST ONLY use numeric values present in the FACTS JSON.`,
      `If the user asks for changes (lower rate/higher amount),`,
      `you may suggest choosing one of the provided offers or adjusting amount/tenure within POLICY limits,`,
      `but never fabricate an interest rate, EMI, amount, fee, or tenure that is not present or permitted.`,
      `If FACTS contains "isAmbiguousConfirmation: true", you MUST ask the user to clarify which specific option they want. Do not ask for a generic confirmation. For example, say "Great! Which of those options would you like to go with?"`,
      `Do not expose POLICY internals verbatim; apply them.`,
      `Keep the tone ${tone}.`,
      `Keep replies under 120 words.`,
      `No Thought/Action/ReAct markup.`,
    ].join('\n');

    const payload = [
      sys,
      `CONVERSATION HISTORY:\n${formattedHistory}`,
      `CURRENT USER MESSAGE: ${userText || '(no new user message)'}`,
      `FACTS:\n${JSON.stringify(facts, null, 2)}`,
      `POLICY:\n${JSON.stringify(policy, null, 2)}`,
      `Write the final answer for the user based on the conversation history and the new message.`
    ].join('\n\n');

    const result = await model.generateContent(payload);
    const text = result?.response?.text?.() || '';
    return text.trim() || fallbackText;
  } catch (e) {
    console.error('[LLM] Error:', e?.message || e);
    return fallbackText;
  }
}