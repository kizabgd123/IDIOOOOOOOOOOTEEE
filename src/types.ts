/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface AvailabilitySlot {
  id: string;
  startTime: string; // ISO 8601 string
  endTime: string;   // ISO 8601 string
  capacity: number;
  bookedCount: number;
  priceMicroUnits: number; // 15_000_000 = $15.00
  currencyCode: string;    // "USD"
  isLocked: boolean;
  lockExpiresAt: number | null; // Ephemeral locking timestamp in ms
}

export type BookingStatus = 'PENDING_PAYMENT' | 'CONFIRMED' | 'FAILED' | 'CANCELLED';

export interface Booking {
  id: string;
  slotId: string;
  status: BookingStatus;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  paymentIntentId: string | null;
  paymentScaAuthenticated: boolean;
  paymentCaptured: boolean;
  createdAt: string;
  updatedAt: string;
  failureReason?: string;
}

export interface RedisRecord {
  key: string;
  value: string;
  type: 'LOCK' | 'CACHE';
  ttlMs: number | null;
  expiresAt: number | null;
}

export interface PostgresQueryLog {
  id: string;
  timestamp: string;
  query: string;
  params?: string;
  durationMs: number;
  affectedRows: number;
}

export interface QueueJob {
  id: string;
  name: string; // e.g. "capture-payment", "send-confirmation"
  status: 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  payload: any;
  error?: string;
  createdAt: string;
  processedAt?: string;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  service: 'GOOG_RESERVE_API' | 'BOOKING_SERVICE' | 'REDIS_LOCKER' | 'POSTGRES_DB' | 'STRIPE_PSP' | 'NOTIFICATION_SERVICE' | 'QUEUE_BULLMQ';
  level: 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR';
  message: string;
  details?: string;
}

export interface GoogleReserveCreateBookingRequest {
  slot_id: string;
  customer_name: string;
  customer_email: string;
  customer_phone?: string;
  payment_method_id?: string; // Stripe PaymentMethod ID simulated
  auth_required_3ds?: boolean; // Set to simulate SCA / 3DS challenge trigger
}

export interface CreateBookingResponse {
  success: boolean;
  booking?: Booking;
  requires_action?: boolean; // 3DS checkout URL / authentication trigger
  client_secret?: string;    // Stripe PaymentIntent client secret
  error?: string;
}
