/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { Bot, User, Send, Compass, Sparkles } from 'lucide-react';

interface ChatMessage {
  role: 'user' | 'model';
  parts: { text: string }[];
}

export function TutorAssistant() {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'model',
      parts: [{ text: "Hello! I am your Google Reserve Solutions Consultant. As a full-stack transaction manager with Stripe manual elements, atomic lock handlers, and postgres schemas, I can explain standard workflows, teach concurrency locking, or help you understand payment rollbacks. Try checking out our presets below or type any question!" }],
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const presets = [
    "Explain standard Google Reserve double booking prevention",
    "How does manual capture payment orchestration protect database failures?",
    "Show standard ListAvailability webhook requirements",
  ];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendMessage = async (textToSend: string) => {
    if (!textToSend.trim() || loading) return;

    const userMsg: ChatMessage = { role: 'user', parts: [{ text: textToSend }] };
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const response = await fetch('/api/reserve/chat-gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: textToSend,
          history: messages,
        }),
      });

      const data = await response.json();
      const assistantMsg: ChatMessage = { role: 'model', parts: [{ text: data.reply }] };
      setMessages(prev => [...prev, assistantMsg]);
    } catch (err: any) {
      setMessages(prev => [...prev, {
        role: 'model',
        parts: [{ text: "Error connecting to AI. Please ensure process.env.GEMINI_API_KEY is configured." }],
      }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white rounded-lg border border-slate-200 flex flex-col h-[500px]">
      <div className="bg-slate-55 border-b border-slate-200 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center space-x-2.5">
          <Bot className="h-4 w-4 text-slate-700" />
          <h3 className="font-semibold text-slate-900 text-sm tracking-tight">Gemini Reserve Partner Assistant</h3>
        </div>
        <span className="flex items-center text-[10px] uppercase font-bold text-[#1e40af] bg-[#dbeafe] border border-[#bfdbfe] px-2 py-0.5 rounded tracking-wider">
          <Sparkles className="h-3 w-3 mr-1" /> gemini-3.5-flash
        </span>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.map((m, idx) => (
          <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`flex gap-3 max-w-[85%] ${m.role === 'user' ? 'flex-row-reverse' : ''}`}>
              <div className={`h-8 w-8 rounded-full border border-slate-200 flex items-center justify-center shrink-0 ${m.role === 'user' ? 'bg-[#1e293b] text-white' : 'bg-slate-50 text-slate-700'}`}>
                {m.role === 'user' ? <User className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
              </div>
              <div className={`p-3 rounded-lg text-xs leading-relaxed ${m.role === 'user' ? 'bg-[#1e293b] text-white rounded-tr-none' : 'bg-slate-50 border border-slate-200 text-slate-800 rounded-tl-none whitespace-pre-wrap'}`}>
                {m.parts[0].text}
              </div>
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="flex gap-2 bg-slate-50 border border-slate-200 p-3 rounded-lg items-center text-xs text-slate-500">
              <span className="h-1.5 w-1.5 rounded-full bg-slate-900 animate-bounce"></span>
              <span className="h-1.5 w-1.5 rounded-full bg-slate-900 animate-bounce [animation-delay:0.2s]"></span>
              <span className="h-1.5 w-1.5 rounded-full bg-slate-900 animate-bounce [animation-delay:0.4s]"></span>
              Evaluating transaction parameters...
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {messages.length === 1 && (
        <div className="p-3 bg-slate-50 border-t border-slate-200 flex flex-wrap gap-2">
          {presets.map((p, idx) => (
            <button
              key={idx}
              onClick={() => sendMessage(p)}
              className="text-[10px] bg-white hover:bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 text-slate-700 font-medium transition-colors flex items-center shadow-2xs"
            >
              <Compass className="h-3 w-3 mr-1 text-slate-500" />
              {p}
            </button>
          ))}
        </div>
      )}

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="p-3 border-t border-slate-200 flex gap-2"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask a technical questions about Reserve Webhooks or Stripe captures..."
          className="flex-1 bg-slate-50 px-3 py-2 border border-slate-200 rounded text-xs outline-none focus:border-slate-800 hover:border-slate-300 focus:bg-white transition-colors"
          disabled={loading}
        />
        <button
          type="submit"
          className="bg-[#1e293b] hover:bg-[#0f172a] text-white rounded p-2 transition-all disabled:opacity-50"
          disabled={loading}
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
