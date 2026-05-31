/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { PostgresDatabase, RedisLocker } from './server/db';
import { StripePSP } from './server/stripe_psp';
import { QueueService } from './server/queue';
import { GoogleReserveAdapter } from './server/reserve_adapter';
import { ReserveAssistant } from './server/assistant';

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // Instantiate all back-end service layers
  let postgresDb = new PostgresDatabase();
  let redisLocker = new RedisLocker(postgresDb);
  let stripePsp = new StripePSP(postgresDb);
  let queueService = new QueueService(postgresDb);
  let reserveAdapter = new GoogleReserveAdapter(postgresDb, redisLocker, stripePsp, queueService);
  let assistant = new ReserveAssistant(postgresDb, redisLocker, stripePsp, queueService);

  // --- API ROUTE SYSTEM ---

  // Telemetry: Fetch allslots
  app.get('/api/reserve/slots', (req, res) => {
    res.json(postgresDb.getSlots());
  });

  // Telemetry: Fetch bookings
  app.get('/api/reserve/bookings', (req, res) => {
    res.json(postgresDb.getBookings());
  });

  // Telemetry: Fetch Redis in-memory cache
  app.get('/api/reserve/redis-locks', (req, res) => {
    res.json(redisLocker.getRedisCacheState());
  });

  // Telemetry: Fetch SQL query analyzer logs
  app.get('/api/reserve/sql-logs', (req, res) => {
    res.json(postgresDb.getQueryLogs());
  });

  // Telemetry: Fetch global system logging rails
  app.get('/api/reserve/system-logs', (req, res) => {
    res.json(postgresDb.getSystemLogs());
  });

  // Telemetry: Fetch Stripe API communication log
  app.get('/api/reserve/stripe-logs', (req, res) => {
    res.json(stripePsp.getStripeLogs());
  });

  // Telemetry: Fetch BullMQ worker logs
  app.get('/api/reserve/queue-jobs', (req, res) => {
    res.json(queueService.getJobs());
  });

  // Reset db state endpoint
  app.post('/api/reserve/reset', (req, res) => {
    postgresDb = new PostgresDatabase();
    redisLocker = new RedisLocker(postgresDb);
    stripePsp = new StripePSP(postgresDb);
    queueService = new QueueService(postgresDb);
    reserveAdapter = new GoogleReserveAdapter(postgresDb, redisLocker, stripePsp, queueService);
    assistant = new ReserveAssistant(postgresDb, redisLocker, stripePsp, queueService);

    postgresDb.appendExternalLog({
      service: 'BOOKING_SERVICE',
      level: 'WARN',
      message: 'System Reset Triggered by admin',
      details: 'Flushed PostgreSQL, evicted all Redis locks, reset Stripe cache logs, and cleared BullMQ.'
    });

    res.json({ success: true, message: 'All systems re-seeded and locks flushed successfully.' });
  });

  // Google Reserve Adapter Webhook Simulation: ListAvailability/ListServiceSlots
  app.get('/api/google-reserve/availability', (req, res) => {
    const slots = reserveAdapter.listAvailability();
    res.json({ slots });
  });

  // Google Reserve Adapter Webhook Simulation: CheckOut/Validate
  app.post('/api/google-reserve/checkout', async (req, res) => {
    const { slotId, customerEmail } = req.body;
    if (!slotId || !customerEmail) {
      return res.status(400).json({ error: 'Missing required parameters slotId and customerEmail' });
    }
    const result = await reserveAdapter.googleCheckout(slotId, customerEmail);
    res.json(result);
  });

  // Google Reserve Adapter Webhook Simulation: CreateBooking with SCA and lock support
  app.post('/api/google-reserve/booking', async (req, res) => {
    const { slotId, name, email, phone, isScaTesting } = req.body;
    if (!slotId || !name || !email) {
      return res.status(400).json({ error: 'Missing field slotId, name or email' });
    }
    const result = await reserveAdapter.createBooking({
      slot_id: slotId,
      customer_name: name,
      customer_email: email,
      customer_phone: phone,
      auth_required_3ds: isScaTesting === true,
    });
    res.json(result);
  });

  // Cancel Booking adapter endpoint
  app.post('/api/google-reserve/cancel', async (req, res) => {
    const { bookingId } = req.body;
    if (!bookingId) return res.status(400).json({ error: 'bookingId is required' });
    const result = await reserveAdapter.cancelBooking(bookingId);
    res.json(result);
  });

  // Gemini assistant conversational lines
  app.post('/api/reserve/chat-gemini', async (req, res) => {
    const { message, history } = req.body;
    if (!message) return res.status(400).json({ error: 'message parameter is required' });
    const reply = await assistant.handleChat(message, history || []);
    res.json({ reply });
  });

  // Strong Customer Authentication (SCA/3DS) Interactive Redirect Page simulation
  app.get('/api/stripe-sca-simulate/:intent_id', (req, res) => {
    const { intent_id } = req.params;
    const { bookingId } = req.query;

    res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Stripe 3D Secure SCA Simulation</title>
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
        <style>
          body {
            font-family: 'Inter', sans-serif;
            background-color: #f3f4f6;
            display: flex;
            align-items: center;
            justify-content: center;
            height: 100vh;
            margin: 0;
            color: #1f2937;
          }
          .card {
            background: white;
            padding: 2.5rem;
            border-radius: 12px;
            box-shadow: 0 4px 20px rgba(0,0,0,0.08);
            max-width: 480px;
            width: 100%;
            text-align: center;
          }
          .logo {
            font-size: 1.5rem;
            font-weight: 700;
            color: #635bff; /* Stripe Purple */
            margin-bottom: 1.5rem;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
          }
          .title {
            font-size: 1.25rem;
            font-weight: 600;
            margin-bottom: 0.5rem;
          }
          .desc {
            color: #6b7280;
            font-size: 0.9rem;
            margin-bottom: 2rem;
            line-height: 1.5;
          }
          .details {
            background-color: #f9fafb;
            border: 1px solid #e5e7eb;
            border-radius: 8px;
            padding: 1rem;
            margin-bottom: 2rem;
            text-align: left;
            font-size: 0.85rem;
          }
          .details div {
            margin-bottom: 0.5rem;
          }
          .details div:last-child {
            margin-bottom: 0;
          }
          .btn-group {
            display: flex;
            gap: 12px;
          }
          button {
            flex: 1;
            padding: 12px 24px;
            border-radius: 6px;
            font-weight: 500;
            font-size: 0.95rem;
            cursor: pointer;
            transition: all 0.2s;
            border: none;
          }
          .btn-primary {
            background-color: #635bff;
            color: white;
          }
          .btn-primary:hover {
            background-color: #534ecb;
          }
          .btn-secondary {
            background-color: #f3f4f6;
            color: #4b5563;
          }
          .btn-secondary:hover {
            background-color: #e5e7eb;
          }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="logo">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg> 
            Secure SCA Authenticator
          </div>
          <div class="title">Verify Personal Transaction</div>
          <div class="desc">Your bank requires Strong Customer Authentication to finalize this booking secure hold authorization under PSD2 rules.</div>
          
          <div class="details">
            <div><strong>Payment Intent:</strong> <code>${intent_id}</code></div>
            <div><strong>Booking Code:</strong> <code>${bookingId || 'bk_pending'}</code></div>
            <div><strong>Merchant:</strong> Google Reserve Integration Demo Inc.</div>
            <div><strong>Device IP:</strong> Simulated Sandbox Gateway</div>
          </div>

          <div class="btn-group">
            <button class="btn-secondary" onclick="abortAuth()">Cancel</button>
            <button class="btn-primary" onclick="completeAuth()">Authorize holds</button>
          </div>
        </div>

        <script>
          function completeAuth() {
            fetch('/api/google-reserve/complete-sca-external', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ bookingId: '${bookingId}' })
            })
            .then(res => res.json())
            .then(data => {
              if (data.success) {
                alert('3DS Validation Success. Returning back to booking dashboard.');
                window.location.href = '/?sca=success&bookingId=${bookingId}';
              } else {
                alert('Authentication failed: ' + data.error);
                window.location.href = '/?sca=fail&bookingId=${bookingId}';
              }
            })
            .catch(err => {
              alert('Connection lost during 3DS callback');
              window.location.href = '/?sca=fail&bookingId=${bookingId}';
            });
          }

          function abortAuth() {
            alert('Hold Authorization Aborted');
            window.location.href = '/?sca=cancelled&bookingId=${bookingId}';
          }
        </script>
      </body>
      </html>
    `);
  });

  // Extra helper to handle Stripe complete action from SCA web-view redirect safely
  app.post('/api/google-reserve/complete-sca-external', async (req, res) => {
    const { bookingId } = req.body;
    if (!bookingId) return res.status(400).json({ error: 'bookingId is required' });
    const result = await reserveAdapter.completeScaBooking(bookingId);
    res.json(result);
  });


  // --- VITE MIDDLEWARE SETUP ---

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Bind server
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer();
