/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AvailabilitySlot, Booking, PostgresQueryLog, RedisRecord, LogEntry } from '../src/types';

// In-Memory Database Storage representing PostgreSQL
export class PostgresDatabase {
  private slots: Map<string, AvailabilitySlot> = new Map();
  private bookings: Map<string, Booking> = new Map();
  private queryLogs: PostgresQueryLog[] = [];
  private logs: LogEntry[] = [];

  constructor() {
    this.seedSlots();
  }

  private addLog(service: LogEntry['service'], level: LogEntry['level'], message: string, details?: string) {
    const entry: LogEntry = {
      id: `mlog_${Math.random().toString(36).substring(2, 9)}`,
      timestamp: new Date().toISOString(),
      service,
      level,
      message,
      details,
    };
    this.logs.unshift(entry);
    if (this.logs.length > 300) this.logs.pop();
  }

  private logQuery(query: string, params?: string, affectedRows: number = 0) {
    const durationMs = parseFloat((Math.random() * 4 + 1).toFixed(2));
    const log: PostgresQueryLog = {
      id: `q_${Math.random().toString(36).substring(2, 9)}`,
      timestamp: new Date().toISOString(),
      query,
      params,
      durationMs,
      affectedRows,
    };
    this.queryLogs.unshift(log);
    if (this.queryLogs.length > 200) this.queryLogs.pop();
    this.addLog('POSTGRES_DB', 'INFO', `Executed SQL: ${query.substring(0, 70)}...`, `Duration: ${durationMs}ms | Rows: ${affectedRows}`);
  }

  private seedSlots() {
    const now = new Date();
    // Round to next hour
    now.setMinutes(0, 0, 0);
    
    const categories = [
      { name: 'Classic Barber Haircut', price: 35_000_000, durationHours: 1 },
      { name: 'Deep Tissue Massage Spa', price: 95_000_000, durationHours: 1 },
      { name: 'Swedish Massage Therapy', price: 85_000_000, durationHours: 1 },
      { name: 'Hot Stone Relaxation Spa', price: 110_000_000, durationHours: 1.5 },
      { name: 'Advanced Dental Cleaning', price: 120_000_000, durationHours: 1 },
      { name: 'Private Personal Fitness', price: 60_000_000, durationHours: 1 },
    ];

    let queryCount = 0;
    // Create slots for the next 3 days
    for (let day = 0; day < 3; day++) {
      const dayDate = new Date(now.getTime() + day * 24 * 60 * 60 * 1000);
      
      categories.forEach((cat, index) => {
        // Create 2 slots per category per day (9:00 AM and 2:00 PM)
        const times = [9, 14];
        times.forEach((hour) => {
          const slotStart = new Date(dayDate);
          slotStart.setHours(hour, 0, 0, 0);
          
          const slotEnd = new Date(slotStart.getTime() + cat.durationHours * 60 * 60 * 1000);
          const id = `slot_${day}_${index}_${hour}`;
          
          this.slots.set(id, {
            id,
            startTime: slotStart.toISOString(),
            endTime: slotEnd.toISOString(),
            capacity: 3, // Each slot has space for up to 3 customers
            bookedCount: 0,
            priceMicroUnits: cat.price,
            currencyCode: 'USD',
            isLocked: false,
            lockExpiresAt: null,
          });
          queryCount++;
        });
      });
    }

    this.logQuery(
      `INSERT INTO availability_slots (id, service_name, start_time, end_time, capacity, booked_count, price_micros, currency) VALUES (...)`,
      `Bulk insert: ${queryCount} slots`,
      queryCount
    );
  }

  // Retrieve active logs
  public getSystemLogs(): LogEntry[] {
    return this.logs;
  }

  // Retrieve query logs
  public getQueryLogs(): PostgresQueryLog[] {
    return this.queryLogs;
  }

  // Fetch slots list
  public getSlots(): AvailabilitySlot[] {
    this.logQuery('SELECT * FROM availability_slots ORDER BY start_time ASC', undefined, this.slots.size);
    return Array.from(this.slots.values());
  }

  // Fetch single slot
  public getSlotById(id: string): AvailabilitySlot | null {
    const slot = this.slots.get(id) || null;
    this.logQuery('SELECT * FROM availability_slots WHERE id = $1 LIMIT 1', `[${id}]`, slot ? 1 : 0);
    return slot;
  }

  // Atomic locked updates
  public updateSlot(slot: AvailabilitySlot) {
    this.slots.set(slot.id, { ...slot });
    this.logQuery(
      'UPDATE availability_slots SET capacity = $1, booked_count = $2, is_locked = $3, lock_expires_at = $4 WHERE id = $5',
      `[${slot.capacity}, ${slot.bookedCount}, ${slot.isLocked}, ${slot.lockExpiresAt}, "${slot.id}"]`,
      1
    );
  }

  // Fetch booking details
  public getBookingById(id: string): Booking | null {
    const booking = this.bookings.get(id) || null;
    this.logQuery('SELECT * FROM bookings WHERE id = $1 LIMIT 1', `[${id}]`, booking ? 1 : 0);
    return booking;
  }

  // Fetch all bookings
  public getBookings(): Booking[] {
    this.logQuery('SELECT * FROM bookings ORDER BY created_at DESC', undefined, this.bookings.size);
    return Array.from(this.bookings.values());
  }

  // Create booking
  public createBooking(booking: Booking) {
    this.bookings.set(booking.id, { ...booking });
    this.logQuery(
      'INSERT INTO bookings (id, slot_id, status, customer_name, customer_email, payment_intent_id, payment_sca_authenticated, payment_captured, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)',
      `["${booking.id}", "${booking.slotId}", "${booking.status}", "${booking.customerName}", "${booking.customerEmail}", "${booking.paymentIntentId}", ${booking.paymentScaAuthenticated}, ${booking.paymentCaptured}, "${booking.createdAt}", "${booking.updatedAt}"]`,
      1
    );
    this.addLog('BOOKING_SERVICE', 'INFO', `Created postgres record for booking ${booking.id}`, `Status: ${booking.status}`);
  }

  // Update booking
  public updateBooking(booking: Booking) {
    this.bookings.set(booking.id, { ...booking, updatedAt: new Date().toISOString() });
    this.logQuery(
      'UPDATE bookings SET status = $1, payment_intent_id = $2, payment_sca_authenticated = $3, payment_captured = $4, updated_at = $5 WHERE id = $6',
      `["${booking.status}", "${booking.paymentIntentId}", ${booking.paymentScaAuthenticated}, ${booking.paymentCaptured}, "${booking.updatedAt}", "${booking.id}"]`,
      1
    );
    this.addLog('BOOKING_SERVICE', 'SUCCESS', `Updated postgres booking ${booking.id}`, `New Status: ${booking.status}`);
  }

  // Trigger manual log appending from other simulated services
  public appendExternalLog(entry: Omit<LogEntry, 'id' | 'timestamp'>) {
    this.addLog(entry.service, entry.level, entry.message, entry.details);
  }
}

// In-Memory Key-Value store representing Redis
export class RedisLocker {
  private redisStore: Map<string, RedisRecord> = new Map();
  private dbRef: PostgresDatabase;

  constructor(db: PostgresDatabase) {
    this.dbRef = db;
  }

  public getRedisCacheState(): RedisRecord[] {
    return Array.from(this.redisStore.values());
  }

  // Atomic Set/GET simulating Redis locking commands
  public get(key: string): string | null {
    const record = this.redisStore.get(key);
    if (!record) {
      this.dbRef.appendExternalLog({ service: 'REDIS_LOCKER', level: 'INFO', message: `REDIS GET: cache miss for key "${key}"` });
      return null;
    }

    if (record.expiresAt && record.expiresAt < Date.now()) {
      // Key expired, delete atomically
      this.redisStore.delete(key);
      this.dbRef.appendExternalLog({ service: 'REDIS_LOCKER', level: 'WARN', message: `REDIS GET: key "${key}" expired, evicting` });
      return null;
    }

    this.dbRef.appendExternalLog({ service: 'REDIS_LOCKER', level: 'INFO', message: `REDIS GET: cache hit for key "${key}"`, details: `Value: ${record.value}` });
    return record.value;
  }

  /**
   * Acquire atomic lock on slot for transaction duration
   */
  public acquireLock(slotId: string, ttlMs: number = 300000): boolean {
    const lockKey = `lock:slot:${slotId}`;
    const value = 'LOCKED';
    const existing = this.get(lockKey);

    if (existing) {
      this.dbRef.appendExternalLog({
        service: 'REDIS_LOCKER',
        level: 'WARN',
        message: `Atomic Lock Request Denied: Lock already held on slot "${slotId}"`, 
        details: `Key: ${lockKey}`
      });
      return false;
    }

    const expiresAt = Date.now() + ttlMs;
    this.redisStore.set(lockKey, {
      key: lockKey,
      value,
      type: 'LOCK',
      ttlMs,
      expiresAt,
    });

    this.dbRef.appendExternalLog({
      service: 'REDIS_LOCKER',
      level: 'SUCCESS',
      message: `REDIS SETNX SUCCESS: Acquired exclusive lock for slot "${slotId}"`,
      details: `Key: ${lockKey} | TTL: ${ttlMs / 1000}s px`
    });

    return true;
  }

  /**
   * Release Redis atomic lock
   */
  public releaseLock(slotId: string): void {
    const lockKey = `lock:slot:${slotId}`;
    if (this.redisStore.has(lockKey)) {
      this.redisStore.delete(lockKey);
      this.dbRef.appendExternalLog({
        service: 'REDIS_LOCKER',
        level: 'SUCCESS',
        message: `REDIS DEL SUCCESS: Released lock on slot "${slotId}"`,
        details: `Deleted Key: ${lockKey}`
      });
    }
  }

  // Background GC for expired Redis locks
  public cleanupLocks(): number {
    const now = Date.now();
    let evicted = 0;
    for (const [key, record] of this.redisStore.entries()) {
      if (record.expiresAt && record.expiresAt < now) {
        this.redisStore.delete(key);
        evicted++;
      }
    }
    if (evicted > 0) {
      this.dbRef.appendExternalLog({
        service: 'REDIS_LOCKER',
        level: 'INFO',
        message: `Redis Lock Sweeper: evicted ${evicted} expired keys`
      });
    }
    return evicted;
  }
}
