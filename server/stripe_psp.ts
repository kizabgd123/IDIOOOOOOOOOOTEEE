/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import Stripe from 'stripe';
import { PostgresDatabase } from './db';

export interface StripeLogEntry {
  id: string;
  timestamp: string;
  apiEndpoint: string;
  method: 'POST' | 'GET';
  requestBody: any;
  responseBody: any;
  status: 'SUCCESS' | 'REQUIRES_ACTION' | 'FAILED';
}

export class StripePSP {
  private dbRef: PostgresDatabase;
  private stripeClient: Stripe | null = null;
  private stripeLogs: StripeLogEntry[] = [];

  constructor(db: PostgresDatabase) {
    this.dbRef = db;
    this.initStripeLazy();
  }

  // Lazy Initialization of Stripe SDK
  private initStripeLazy(): boolean {
    const key = process.env.STRIPE_SECRET_KEY;
    if (key && key.trim() !== '' && key !== 'MY_STRIPE_SECRET_KEY') {
      try {
        this.stripeClient = new Stripe(key, {
          apiVersion: '2025-02-24' as any, // Recommended version compatibility
        });
        this.dbRef.appendExternalLog({
          service: 'STRIPE_PSP',
          level: 'SUCCESS',
          message: 'Stripe Live Client SDK lazily initialized with secret key'
        });
        return true;
      } catch (err: any) {
        this.dbRef.appendExternalLog({
          service: 'STRIPE_PSP',
          level: 'ERROR',
          message: `Stripe client failed to initialize: ${err.message}`
        });
      }
    }
    return false;
  }

  // Get Stripe Logs for UI dashboard visualization
  public getStripeLogs(): StripeLogEntry[] {
    return this.stripeLogs;
  }

  private addStripeLog(apiEndpoint: string, method: 'POST' | 'GET', req: any, resp: any, status: StripeLogEntry['status']) {
    const log: StripeLogEntry = {
      id: `stripe_req_${Math.random().toString(36).substring(2, 9)}`,
      timestamp: new Date().toISOString(),
      apiEndpoint,
      method,
      requestBody: req,
      responseBody: resp,
      status,
    };
    this.stripeLogs.unshift(log);
    if (this.stripeLogs.length > 100) this.stripeLogs.pop();
  }

  /**
   * Create a PaymentIntent
   * If simulated, it can trigger SCA (3DS) flow based on a simulated flag.
   */
  public async createPaymentIntent(amountMicros: number, currency: string, customerEmail: string, forceSca: boolean = false): Promise<{
    id: string;
    clientSecret: string;
    status: 'requires_payment_method' | 'requires_action' | 'requires_confirmation' | 'requires_capture' | 'succeeded';
    nextActionUrl?: string; // Redirect url for simulated 3DS SCA sequence
  }> {
    const amountFloat = Number((amountMicros / 1000000).toFixed(2));
    const amountCents = Math.round(amountFloat * 100);

    const useLive = this.initStripeLazy() && this.stripeClient;

    const requestPayload = {
      amount: amountCents,
      currency: currency.toLowerCase(),
      receipt_email: customerEmail,
      capture_method: 'manual', // Google Reserve demands pre-auth slot-lock then capture
      payment_method_types: ['card'],
      metadata: {
        integration: 'google_reserve_orchestration',
        amount_micros: amountMicros.toString()
      }
    };

    if (useLive && this.stripeClient) {
      try {
        const intent = await this.stripeClient.paymentIntents.create({
          amount: amountCents,
          currency: currency.toLowerCase(),
          receipt_email: customerEmail,
          capture_method: 'manual',
          payment_method_types: ['card'],
          metadata: {
            integration: 'google_reserve_orchestration'
          }
        });

        this.dbRef.appendExternalLog({
          service: 'STRIPE_PSP',
          level: 'SUCCESS',
          message: `Successfully created Stripe PaymentIntent (${intent.id}) via Live SDK`,
          details: `Amount: $${amountFloat} | Capture Mode: Manual`
        });

        this.addStripeLog('/v1/payment_intents', 'POST', requestPayload, intent, 'SUCCESS');

        return {
          id: intent.id,
          clientSecret: intent.client_secret || '',
          status: intent.status as any,
        };
      } catch (err: any) {
        this.dbRef.appendExternalLog({
          service: 'STRIPE_PSP',
          level: 'ERROR',
          message: `Live Stripe API error: ${err.message}`
        });
        throw err;
      }
    } else {
      // High-Fidelity Simulation Mode
      const intentId = `pi_mock_${Math.random().toString(36).substring(2, 10)}`;
      const clientSecret = `${intentId}_secret_${Math.random().toString(36).substring(2, 6)}`;

      // Simulate step-by-step
      const status = forceSca ? 'requires_action' : 'requires_capture';
      const nextActionUrl = forceSca ? `/api/stripe-sca-simulate/${intentId}` : undefined;

      const mockResponse = {
        id: intentId,
        object: 'payment_intent',
        amount: amountCents,
        capture_method: 'manual',
        status,
        client_secret: clientSecret,
        currency,
        charges: { data: [] },
        next_action: forceSca ? {
          type: 'use_stripe_sdk',
          use_stripe_sdk: {
            type: 'three_d_secure_redirect',
            stripe_js: `/api/stripe-sca-simulate/${intentId}`
          }
        } : null
      };

      this.dbRef.appendExternalLog({
        service: 'STRIPE_PSP',
        level: forceSca ? 'WARN' : 'SUCCESS',
        message: `Stripe Emulator: PaymentIntent [${intentId}] created`,
        details: `Amount: $${amountFloat} | SCA Triggered: ${forceSca} | Status: ${status}`
      });

      this.addStripeLog('/v1/payment_intents', 'POST', requestPayload, mockResponse, forceSca ? 'REQUIRES_ACTION' : 'SUCCESS');

      return {
        id: intentId,
        clientSecret,
        status,
        nextActionUrl,
      };
    }
  }

  /**
   * Capture a pre-authorized PaymentIntent
   */
  public async capturePaymentIntent(id: string): Promise<{ success: boolean; status: string; error?: string }> {
    const useLive = this.stripeClient !== null;

    this.dbRef.appendExternalLog({
      service: 'STRIPE_PSP',
      level: 'INFO',
      message: `Executing Stripe capture call for payment ID: ${id}`
    });

    if (useLive && this.stripeClient) {
      try {
        const intent = await this.stripeClient.paymentIntents.capture(id);
        this.dbRef.appendExternalLog({
          service: 'STRIPE_PSP',
          level: 'SUCCESS',
          message: `Stripe Live SDK Payment Captured: ${id}`,
          details: `Status is now ${intent.status}`
        });

        this.addStripeLog(`/v1/payment_intents/${id}/capture`, 'POST', {}, intent, 'SUCCESS');
        return { success: intent.status === 'succeeded', status: intent.status };
      } catch (err: any) {
        this.dbRef.appendExternalLog({
          service: 'STRIPE_PSP',
          level: 'ERROR',
          message: `Failed live Capture on ${id}: ${err.message}`
        });
        this.addStripeLog(`/v1/payment_intents/${id}/capture`, 'POST', {}, { error: err.message }, 'FAILED');
        return { success: false, status: 'failed', error: err.message };
      }
    } else {
      // Simulate Capture
      const mockResponse = {
        id,
        object: 'payment_intent',
        status: 'succeeded',
        captured: true,
      };

      this.dbRef.appendExternalLog({
        service: 'STRIPE_PSP',
        level: 'SUCCESS',
        message: `Stripe Emulator Capture: Succeeded for ID ${id}`,
        details: 'Funds locked & settled to partner balance'
      });

      this.addStripeLog(`/v1/payment_intents/${id}/capture`, 'POST', {}, mockResponse, 'SUCCESS');
      return { success: true, status: 'succeeded' };
    }
  }

  /**
   * Cancel/Refund/Rollback an authorized payment
   */
  public async cancelPaymentIntent(id: string): Promise<{ success: boolean; error?: string }> {
    const useLive = this.stripeClient !== null;

    this.dbRef.appendExternalLog({
      service: 'STRIPE_PSP',
      level: 'WARN',
      message: `Rollback/Refund triggered on Stripe Payment: ${id}`
    });

    if (useLive && this.stripeClient) {
      try {
        const intent = await this.stripeClient.paymentIntents.cancel(id);
        this.dbRef.appendExternalLog({
          service: 'STRIPE_PSP',
          level: 'SUCCESS',
          message: `Stripe Live SDK Payment Cancelled: ${id}`
        });
        this.addStripeLog(`/v1/payment_intents/${id}/cancel`, 'POST', {}, intent, 'SUCCESS');
        return { success: true };
      } catch (err: any) {
        this.dbRef.appendExternalLog({
          service: 'STRIPE_PSP',
          level: 'ERROR',
          message: `Failed live Cancel on ${id}: ${err.message}`
        });
        this.addStripeLog(`/v1/payment_intents/${id}/cancel`, 'POST', {}, { error: err.message }, 'FAILED');
        return { success: false, error: err.message };
      }
    } else {
      // Simulated cancellation
      const mockResponse = {
        id,
        object: 'payment_intent',
        status: 'canceled',
      };
      this.dbRef.appendExternalLog({
        service: 'STRIPE_PSP',
        level: 'SUCCESS',
        message: `Stripe Emulator Cancel: Released pre-auth on ID ${id}`
      });
      this.addStripeLog(`/v1/payment_intents/${id}/cancel`, 'POST', {}, mockResponse, 'SUCCESS');
      return { success: true };
    }
  }
}
