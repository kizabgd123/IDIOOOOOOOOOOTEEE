/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GoogleGenAI } from '@google/genai';
import { PostgresDatabase } from './db';
import { RedisLocker } from './db';
import { StripePSP } from './stripe_psp';
import { QueueService } from './queue';

export class ReserveAssistant {
  private ai: GoogleGenAI | null = null;
  private db: PostgresDatabase;
  private redis: RedisLocker;
  private stripe: StripePSP;
  private queue: QueueService;

  constructor(db: PostgresDatabase, redis: RedisLocker, stripe: StripePSP, queue: QueueService) {
    this.db = db;
    this.redis = redis;
    this.stripe = stripe;
    this.queue = queue;

    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey && apiKey.trim() !== '' && apiKey !== 'MY_GEMINI_API_KEY') {
      try {
        this.ai = new GoogleGenAI({
          apiKey: apiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });
      } catch (err) {
        console.error('Failed to pre-initialize Gemini Client:', err);
      }
    }
  }

  public async handleChat(message: string, history: { role: 'user' | 'model'; parts: { text: string }[] }[]): Promise<string> {
    // Collect active state context to ground the assistant's feedback
    const activeSlots = this.db.getSlots();
    const activeBookings = this.db.getBookings();
    const redisLocks = this.redis.getRedisCacheState();
    const stripeLogs = this.stripe.getStripeLogs();
    const queueJobs = this.queue.getJobs();
    
    const telemetryContext = `
SYSTEM TELEMETRY CONTEXT:
- Slots Count: ${activeSlots.length}
- Total bookings tracked in DB: ${activeBookings.length}
- Booked distribution: ${JSON.stringify(activeBookings.map(b => ({ id: b.id, status: b.status })))}
- Redis active keys/locks: ${JSON.stringify(redisLocks)}
- Stripe interaction logs: ${stripeLogs.length} events logged.
- BullMQ in-flight queue jobs: ${queueJobs.length} enqueued.
`;

    const systemInstruction = `You are an expert Google Reserve API Solutions Engineer and payment integration specialist.
Your mission is to help developers and business owners understand and debug their Google Reserve systems.

You have access to the real-time telemetry from the simulator:
${telemetryContext}

Guidelines:
1. Explain how Google Reserve works (ListAvailability, Checkout, CreateBooking).
2. Answer questions about atomic slot-locking via Redis to avoid double bookings.
3. Discuss Stripe pre-authorization and capture models, explaining why "manual capture" is critical.
4. Explain how SCA (Strong Customer Authentication) 3DS redirection coordinates with Google Checkout.
5. Reference the active telemetry logs if relevant to make your explanation concrete and authoritative.
6. Speak in a helpful, knowledgeable, clear technical tone. Avoid flowery self-praise or sales-pitch wording. Keep answers structured in clear Markdown.`;

    // Lazy initialization if needed
    if (!this.ai) {
      const apiKey = process.env.GEMINI_API_KEY;
      if (apiKey && apiKey.trim() !== '' && apiKey !== 'MY_GEMINI_API_KEY') {
        try {
          this.ai = new GoogleGenAI({
            apiKey: apiKey,
            httpOptions: {
              headers: {
                'User-Agent': 'aistudio-build',
              },
            },
          });
        } catch (err) {
          return "Gemini API key is configured, but initialization failed. Let me assist you programmatically: Google Reserve requires a dual-phase transaction: first hold funds via manual capture, lock the seat in Redis, insert booking into the database, and then settle/capture the payment intent. If database replication or slot capacity checks fail, trigger automatic Stripe refund/cancel to prevent customer charge errors.";
        }
      } else {
        return "I am currently running in Offline Assistant Mode because no Gemini API Key is configured in settings. Google Reserve integration works via standard webhook endpoints. The CreateBooking webhook initiates a Stripe manual-capture charge, acquires an atomic slot lock in Redis, writes a 'PENDING' state to PostgreSQL, and executes capture. If locking or database insert fails, an immediate cancellation of the Stripe hold occurs as a rollback state.";
      }
    }

    try {
      // Map history to standard chat structure compatible with chats.create API
      const formattedHistory = history.map(item => ({
        role: item.role,
        parts: item.parts.map(p => ({ text: p.text })),
      }));

      const chat = this.ai.chats.create({
        model: 'gemini-3.5-flash',
        config: {
          systemInstruction,
        },
        history: formattedHistory,
      });

      const result = await chat.sendMessage({
        message,
      });

      return result.text || 'No response text generated';
    } catch (err: any) {
      console.error('Gemini error:', err);
      return `Offline Assistant Backup: I encountered an API communication issue: ${err.message}. To configure real conversations, verify GEMINI_API_KEY is active. 

Core Google Reserve integration mechanics:
- **ListAvailability**: Returns slots.
- **Checkout**: Locks slot in memory/Redis and gets Stripe client token.
- **CreateBooking**: Captures pre-authorized payment atomically after successful DB writes.
- **Rollback**: Triggered if slot contention or DB locks prevent finalization.`;
    }
  }
}
