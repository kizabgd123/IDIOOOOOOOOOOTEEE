/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { QueueJob, LogEntry } from '../src/types';
import { PostgresDatabase } from './db';

export class QueueService {
  private jobs: QueueJob[] = [];
  private dbRef: PostgresDatabase;
  private isProcessing = false;
  private workerInterval: NodeJS.Timeout | null = null;

  constructor(db: PostgresDatabase) {
    this.dbRef = db;
    this.startWorker();
  }

  // Get active queue state for UI dashboard
  public getJobs(): QueueJob[] {
    return this.jobs;
  }

  // Push new background job to simulated queue
  public addJob(name: string, payload: any): QueueJob {
    const job: QueueJob = {
      id: `job_${Math.random().toString(36).substring(2, 9)}`,
      name,
      status: 'QUEUED',
      payload,
      createdAt: new Date().toISOString(),
    };
    
    this.jobs.push(job);
    if (this.jobs.length > 100) this.jobs.shift(); // keep last 100

    this.dbRef.appendExternalLog({
      service: 'QUEUE_BULLMQ',
      level: 'INFO',
      message: `Enqueued job "${name}" [ID: ${job.id}]`,
      details: JSON.stringify(payload),
    });

    return job;
  }

  // Poll for queued entries and execute asynchronously
  private startWorker() {
    this.workerInterval = setInterval(() => {
      this.processNextJob();
    }, 2000); // Check every 2 seconds
  }

  public stopWorker() {
    if (this.workerInterval) {
      clearInterval(this.workerInterval);
    }
  }

  private async processNextJob() {
    if (this.isProcessing) return;

    const nextJob = this.jobs.find(j => j.status === 'QUEUED');
    if (!nextJob) return;

    this.isProcessing = true;
    nextJob.status = 'PROCESSING';
    
    this.dbRef.appendExternalLog({
      service: 'QUEUE_BULLMQ',
      level: 'INFO',
      message: `Worker picked up job "${nextJob.name}" [ID: ${nextJob.id}]`
    });

    // Simulate work duration
    setTimeout(async () => {
      try {
        await this.executeJobLogic(nextJob);
        nextJob.status = 'COMPLETED';
        nextJob.processedAt = new Date().toISOString();
        
        this.dbRef.appendExternalLog({
          service: 'QUEUE_BULLMQ',
          level: 'SUCCESS',
          message: `Job ${nextJob.id} completed successfully!`
        });
      } catch (err: any) {
        nextJob.status = 'FAILED';
        nextJob.error = err.message || 'Unknown processing failure';
        nextJob.processedAt = new Date().toISOString();
        
        this.dbRef.appendExternalLog({
          service: 'QUEUE_BULLMQ',
          level: 'ERROR',
          message: `Job ${nextJob.id} failed: ${nextJob.error}`
        });
      } finally {
        this.isProcessing = false;
      }
    }, 1500); // 1.5s visual processing delay
  }

  private async executeJobLogic(job: QueueJob): Promise<void> {
    switch (job.name) {
      case 'SEND_CONFIRMATION_EMAIL':
        return this.triggerNotificationService(job.payload);
      case 'CLEANUP_EXPIRED_LOCKS':
        return this.triggerCleanupService();
      default:
        throw new Error(`Unsupported queue task type: ${job.name}`);
    }
  }

  /**
   * Notification Service Implementation
   */
  private async triggerNotificationService(payload: {
    bookingId: string;
    email: string;
    customerName: string;
    slotTime: string;
    price: string;
  }): Promise<void> {
    this.dbRef.appendExternalLog({
      service: 'NOTIFICATION_SERVICE',
      level: 'INFO',
      message: `Preparing confirmation email template for ${payload.customerName}...`
    });

    // Simulate standard SMTP server dispatch delay
    await new Promise(resolve => setTimeout(resolve, 500));

    this.dbRef.appendExternalLog({
      service: 'NOTIFICATION_SERVICE',
      level: 'SUCCESS',
      message: `Email dispatched successfully to ${payload.email}!`,
      details: `Subject: "Confirmed: Google Reserve Booking #${payload.bookingId}" | Body includes slot details starting at ${payload.slotTime}. Price: ${payload.price}`
    });
  }

  private async triggerCleanupService(): Promise<void> {
    this.dbRef.appendExternalLog({
      service: 'REDIS_LOCKER',
      level: 'INFO',
      message: `Asynchronous sweep of expired Redis slots locks triggered...`
    });
  }
}
