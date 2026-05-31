/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { PostgresDatabase, RedisLocker } from './db';
import { StripePSP } from './stripe_psp';
import { QueueService } from './queue';
import { Booking, BookingStatus, AvailabilitySlot, GoogleReserveCreateBookingRequest, CreateBookingResponse } from '../src/types';

export class GoogleReserveAdapter {
  private db: PostgresDatabase;
  private redis: RedisLocker;
  private stripe: StripePSP;
  private queue: QueueService;

  constructor(db: PostgresDatabase, redis: RedisLocker, stripe: StripePSP, queue: QueueService) {
    this.db = db;
    this.redis = redis;
    this.stripe = stripe;
    this.queue = queue;
  }

  /**
   * List Availability Endpoint
   * Google Reserve queries partner availability slots
   */
  public listAvailability(): AvailabilitySlot[] {
    this.db.appendExternalLog({
      service: 'GOOG_RESERVE_API',
      level: 'INFO',
      message: 'ListAvailability called by Google Reserve API crawler'
    });
    return this.db.getSlots();
  }

  /**
   * Google Checkout Flow
   * Steps: validate slot availability -> create pre-authorized payment intent -> return client credentials
   */
  public async googleCheckout(slotId: string, customerEmail: string): Promise<{
    success: boolean;
    clientSecret?: string;
    paymentIntentId?: string;
    slot?: AvailabilitySlot;
    error?: string;
  }> {
    this.db.appendExternalLog({
      service: 'GOOG_RESERVE_API',
      level: 'INFO',
      message: `GoogleCheckout called for slot "${slotId}"`,
      details: `Customer: ${customerEmail}`
    });

    // 1. Validate slot exists and has capacity
    const slot = this.db.getSlotById(slotId);
    if (!slot) {
      this.db.appendExternalLog({
        service: 'GOOG_RESERVE_API',
        level: 'ERROR',
        message: `Checkout failed: Slot "${slotId}" does not exist`
      });
      return { success: false, error: 'Slot not found' };
    }

    if (slot.capacity - slot.bookedCount <= 0) {
      this.db.appendExternalLog({
        service: 'GOOG_RESERVE_API',
        level: 'WARN',
        message: `Checkout declined: Slot "${slotId}" is fully booked`
      });
      return { success: false, error: 'Slot fully booked' };
    }

    try {
      // 2. Validate current locks in Redis
      const isLocked = this.redis.get(`lock:slot:${slotId}`);
      if (isLocked) {
        return { success: false, error: 'Slot is temporarily locked by another user session' };
      }

      // 3. Create Stripe PaymentIntent with Capture_Method = MANUAL (Hold auth funds)
      const forceSca = customerEmail.includes('3ds'); // trigger SCA for emails with "3ds" to show full interactive SCA sequence
      const paymentIntent = await this.stripe.createPaymentIntent(
        slot.priceMicroUnits,
        slot.currencyCode,
        customerEmail,
        forceSca
      );

      return {
        success: true,
        clientSecret: paymentIntent.clientSecret,
        paymentIntentId: paymentIntent.id,
        slot,
      };
    } catch (err: any) {
      this.db.appendExternalLog({
        service: 'GOOG_RESERVE_API',
        level: 'ERROR',
        message: `Checkout Flow Interrupted: ${err.message}`
      });
      return { success: false, error: err.message || 'Payment system error' };
    }
  }

  /**
   * CreateBooking Flow with Transaction Orchestration
   * Multi-Phase Commit Chain:
   * 1. Check authorization on Stripe PaymentIntent
   * 2. Lock slot atomically using Redis Lock Manager
   * 3. Insert PostgreSQL Booking record (as PENDING_PAYMENT / SECURED_LOCK)
   * 4. Capture authorization on Stripe PSP
   * 5. Commit state (decrement capacity, mark booked, status = CONFIRMED)
   * 6. Trigger rollback if any phase breaks!
   * 7. Queue notification dispatch (Send Confirmation Job)
   */
  public async createBooking(request: GoogleReserveCreateBookingRequest): Promise<CreateBookingResponse> {
    const { slot_id, customer_name, customer_email, customer_phone, payment_method_id, auth_required_3ds } = request;
    const bookingId = `bk_${Math.random().toString(36).substring(2, 9)}`;

    this.db.appendExternalLog({
      service: 'GOOG_RESERVE_API',
      level: 'INFO',
      message: `CreateBooking webhook received from Google Reserve server`,
      details: `Params: customer: ${customer_name} | slot: ${slot_id}`
    });

    const slot = this.db.getSlotById(slot_id);
    if (!slot) {
      return { success: false, error: 'Slot does not exist' };
    }

    if (slot.capacity - slot.bookedCount <= 0) {
      return { success: false, error: 'Slot is fully booked' };
    }

    // Phase 1: Set up payment authorization before slot locking (Stripe Pre-Auth)
    let paymentIntentId = '';
    let isScaRequired = auth_required_3ds || customer_email.includes('3ds');

    this.db.appendExternalLog({
      service: 'BOOKING_SERVICE',
      level: 'INFO',
      message: `[Phase 1] Pre-Auth stripe step initiated for ${customer_email}`,
      details: `Price: $${(slot.priceMicroUnits / 1000000).toFixed(2)}`
    });

    try {
      const intentInfo = await this.stripe.createPaymentIntent(
        slot.priceMicroUnits,
        slot.currencyCode,
        customer_email,
        isScaRequired
      );
      paymentIntentId = intentInfo.id;

      if (isScaRequired && intentInfo.status === 'requires_action') {
        this.db.appendExternalLog({
          service: 'BOOKING_SERVICE',
          level: 'WARN',
          message: `[Phase 1 SCA] Strong Customer Authentication required for booking #${bookingId}`,
          details: `Redirect URL generated for 3DS challenges: ${intentInfo.nextActionUrl}`
        });
        
        // Setup initial pending booking in DB for user completion
        const pendingBooking: Booking = {
          id: bookingId,
          slotId: slot_id,
          status: 'PENDING_PAYMENT',
          customerName: customer_name,
          customerEmail: customer_email,
          customerPhone: customer_phone,
          paymentIntentId: paymentIntentId,
          paymentScaAuthenticated: false,
          paymentCaptured: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        this.db.createBooking(pendingBooking);

        return {
          success: false,
          requires_action: true,
          client_secret: intentInfo.clientSecret,
          booking: pendingBooking,
        };
      }
    } catch (paymentErr: any) {
      this.db.appendExternalLog({
        service: 'BOOKING_SERVICE',
        level: 'ERROR',
        message: `[Phase 1 FAIL] Payment Pre-Auth failed: ${paymentErr.message}`
      });
      return { success: false, error: `Pre-authorization failed: ${paymentErr.message}` };
    }

    // Phase 2: Acquire exclusive lock in Redis (Atomic slot locking)
    this.db.appendExternalLog({
      service: 'BOOKING_SERVICE',
      level: 'INFO',
      message: `[Phase 2] Requesting atomic Redis lock for slot ID "${slot_id}"`
    });

    const lockAcquired = this.redis.acquireLock(slot_id, 300000); // 5 min lock
    if (!lockAcquired) {
      // ROLLBACK PHASE 1: Since lock was rejected, release pre-authorized cash hold immediately!
      this.db.appendExternalLog({
        service: 'BOOKING_SERVICE',
        level: 'WARN',
        message: `[Phase 2 ROLLBACK] Failed to lock slot. Rolling back Stripe Pre-Auth [${paymentIntentId}]`
      });
      await this.stripe.cancelPaymentIntent(paymentIntentId);
      return { success: false, error: 'Database resource lock congestion. Please retry your slot selection.' };
    }

    // Phase 3: Create Booking record in PostgreSQL as PENDING_PAYMENT
    const newBooking: Booking = {
      id: bookingId,
      slotId: slot_id,
      status: 'PENDING_PAYMENT',
      customerName: customer_name,
      customerEmail: customer_email,
      customerPhone: customer_phone,
      paymentIntentId: paymentIntentId,
      paymentScaAuthenticated: !isScaRequired,
      paymentCaptured: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    try {
      this.db.createBooking(newBooking);
    } catch (dbErr: any) {
      // ROLLBACK PHASES 1 & 2
      this.db.appendExternalLog({
        service: 'BOOKING_SERVICE',
        level: 'ERROR',
        message: `[Phase 3 ROLLBACK] Booking SQL write failed. Voids lock and releases Stripe authorized hold.`
      });
      this.redis.releaseLock(slot_id);
      await this.stripe.cancelPaymentIntent(paymentIntentId);
      return { success: false, error: `Postgres transaction failed: ${dbErr.message}` };
    }

    // Phase 4: Capture payment from Stripe (Execute authorized funds settlement)
    this.db.appendExternalLog({
      service: 'BOOKING_SERVICE',
      level: 'INFO',
      message: `[Phase 4] Booking recorded. Dispatching payment capture capture call to Stripe PSP.`
    });

    const captureResult = await this.stripe.capturePaymentIntent(paymentIntentId);
    if (!captureResult.success) {
      // ROLLBACK PHASES 1, 2, 3
      this.db.appendExternalLog({
        service: 'BOOKING_SERVICE',
        level: 'ERROR',
        message: `[Phase 4 ROLLBACK] Stripe settlement declined: ${captureResult.error}. Starting rollback procedures.`
      });
      
      // Update booking status in DB
      newBooking.status = 'FAILED';
      newBooking.failureReason = 'Payment capture declined';
      this.db.updateBooking(newBooking);

      // Release Redis Lock
      this.redis.releaseLock(slot_id);
      
      return { success: false, error: `PSP Capture decline details: ${captureResult.error || 'rejected'}` };
    }

    // Phase 5: DB commit (Deduct capacity, confirm booking)
    try {
      this.db.appendExternalLog({
        service: 'BOOKING_SERVICE',
        level: 'INFO',
        message: `[Phase 5] Stripe processing resolved perfectly. Updating slot capacities and committing booking status.`
      });

      // Update Slot booked numbers
      slot.bookedCount += 1;
      this.db.updateSlot(slot);

      // Finalize PostgreSQL booking
      newBooking.status = 'CONFIRMED';
      newBooking.paymentCaptured = true;
      this.db.updateBooking(newBooking);

      // Always release transactional lock in Redis when complete
      this.redis.releaseLock(slot_id);

    } catch (commitErr: any) {
      // HEAVY ROLLBACK: Capture was successful, but DB update failed! In real-world, we must refund!
      this.db.appendExternalLog({
        service: 'BOOKING_SERVICE',
        level: 'ERROR',
        message: `[Phase 5 COMMIT FAIL] Database crash during state write. Executing automatic REFUND on stripe payment...`
      });

      await this.stripe.cancelPaymentIntent(paymentIntentId);
      this.redis.releaseLock(slot_id);

      newBooking.status = 'FAILED';
      newBooking.failureReason = 'Database commit write failed';
      this.db.updateBooking(newBooking);

      return { success: false, error: 'Database internal server write fault.' };
    }

    // Phase 6: Delegate background asynchronous email receipt transmission to BullMQ Queue
    const formatPrice = `$${(slot.priceMicroUnits / 1000000).toFixed(2)}`;
    this.queue.addJob('SEND_CONFIRMATION_EMAIL', {
      bookingId: newBooking.id,
      email: newBooking.customerEmail,
      customerName: newBooking.customerName,
      slotTime: slot.startTime,
      price: formatPrice,
    });

    return {
      success: true,
      booking: newBooking,
    };
  }

  /**
   * Finalize authorized 3DS/SCA booking after user completes authentication view
   */
  public async completeScaBooking(bookingId: string): Promise<CreateBookingResponse> {
    this.db.appendExternalLog({
      service: 'GOOG_RESERVE_API',
      level: 'INFO',
      message: `CompleteScaBooking request triggered for pending transaction #${bookingId}`
    });

    const booking = this.db.getBookingById(bookingId);
    if (!booking) {
      return { success: false, error: 'Booking context lost' };
    }

    if (booking.status !== 'PENDING_PAYMENT') {
      return { success: false, error: `Invalid booking state: ${booking.status}` };
    }

    const slot = this.db.getSlotById(booking.slotId);
    if (!slot) {
      return { success: false, error: 'Associated availability slot was deleted' };
    }

    // Update SCA Authentication Status
    booking.paymentScaAuthenticated = true;
    this.db.updateBooking(booking);

    // Proceed to locks, writes & capture exactly like normal booking workflow from Phase 2 onwards:
    this.db.appendExternalLog({
      service: 'BOOKING_SERVICE',
      level: 'INFO',
      message: `[SCA Resumed] SCA confirmed. Resuming atomic slot locking phase for booking #${bookingId}...`
    });

    const lockAcquired = this.redis.acquireLock(booking.slotId, 300000);
    if (!lockAcquired) {
      this.db.appendExternalLog({
        service: 'BOOKING_SERVICE',
        level: 'WARN',
        message: `[SCA Resume ROLLBACK] Resource congestion. Refunding active payment auth [${booking.paymentIntentId}]`
      });
      await this.stripe.cancelPaymentIntent(booking.paymentIntentId!);
      booking.status = 'FAILED';
      booking.failureReason = 'SCA resume failed: Redis lock congestion';
      this.db.updateBooking(booking);
      return { success: false, error: 'Slot booking congestion after SCA complete. Funds refunded.' };
    }

    // Capture Payment Intent
    const captureResult = await this.stripe.capturePaymentIntent(booking.paymentIntentId!);
    if (!captureResult.success) {
      booking.status = 'FAILED';
      booking.failureReason = `SCA Resume capture failed: ${captureResult.error}`;
      this.db.updateBooking(booking);
      this.redis.releaseLock(booking.slotId);
      return { success: false, error: `Capture charge rejected: ${captureResult.error}` };
    }

    // Finalize DB
    slot.bookedCount += 1;
    this.db.updateSlot(slot);

    booking.status = 'CONFIRMED';
    booking.paymentCaptured = true;
    this.db.updateBooking(booking);
    this.redis.releaseLock(booking.slotId);

    // Add notification
    const formatPrice = `$${(slot.priceMicroUnits / 1000000).toFixed(2)}`;
    this.queue.addJob('SEND_CONFIRMATION_EMAIL', {
      bookingId: booking.id,
      email: booking.customerEmail,
      customerName: booking.customerName,
      slotTime: slot.startTime,
      price: formatPrice,
    });

    return {
      success: true,
      booking,
    };
  }

  /**
   * Cancel booking
   */
  public async cancelBooking(bookingId: string): Promise<{ success: boolean; error?: string }> {
    this.db.appendExternalLog({
      service: 'BOOKING_SERVICE',
      level: 'WARN',
      message: `CancelBooking requested for ID: ${bookingId}`
    });

    const booking = this.db.getBookingById(bookingId);
    if (!booking) return { success: false, error: 'Booking not found' };

    if (booking.status === 'CANCELLED') return { success: true };

    const slot = this.db.getSlotById(booking.slotId);
    if (slot && booking.status === 'CONFIRMED') {
      slot.bookedCount = Math.max(0, slot.bookedCount - 1);
      this.db.updateSlot(slot);
    }

    // Trigger Refund if captured
    if (booking.paymentIntentId) {
      await this.stripe.cancelPaymentIntent(booking.paymentIntentId);
    }

    booking.status = 'CANCELLED';
    this.db.updateBooking(booking);

    return { success: true };
  }
}
