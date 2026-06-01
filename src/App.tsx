/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Building, 
  Calendar, 
  Check, 
  CheckCircle2, 
  AlertCircle, 
  Clock, 
  RefreshCw, 
  User, 
  Mail, 
  Phone, 
  Database, 
  Zap, 
  Send, 
  Lock, 
  HelpCircle,
  AlertTriangle,
  ExternalLink,
  ChevronRight,
  ShieldCheck,
  RotateCcw,
  Sparkles,
  Users
} from 'lucide-react';

import { AvailabilitySlot, Booking, PostgresQueryLog, RedisRecord, QueueJob, LogEntry } from './types';
import { LogsViewer } from './components/LogsViewer';
import { StripeDashboard } from './components/StripeDashboard';
import { TutorAssistant } from './components/TutorAssistant';
import { ContactsManager } from './components/ContactsManager';
import { CalendarSyncManager } from './components/CalendarSyncManager';

export default function App() {
  // Telemetry state
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [redisRecords, setRedisRecords] = useState<RedisRecord[]>([]);
  const [sqlLogs, setSqlLogs] = useState<PostgresQueryLog[]>([]);
  const [systemLogs, setSystemLogs] = useState<LogEntry[]>([]);
  const [stripeLogs, setStripeLogs] = useState<any[]>([]);
  const [queueJobs, setQueueJobs] = useState<QueueJob[]>([]);

  // Selected state
  const [selectedSlot, setSelectedSlot] = useState<AvailabilitySlot | null>(null);
  
  // Form input state
  const [customerName, setCustomerName] = useState('Alex Carter');
  const [customerEmail, setCustomerEmail] = useState('alex.carter@example.com');
  const [customerPhone, setCustomerPhone] = useState('+1 (555) 0192');
  const [simulateSca, setSimulateSca] = useState(false);

  // Flow State Tracking
  const [activeStep, setActiveStep] = useState<number | null>(null);
  const [stepStates, setStepStates] = useState<'idle' | 'running' | 'success' | 'failed'[]>(
    Array(6).fill('idle')
  );
  const [stepLogs, setStepLogs] = useState<string[]>(Array(6).fill(''));
  const [bookingInProgress, setBookingInProgress] = useState(false);
  const [latestBookingResult, setLatestBookingResult] = useState<{
    success: boolean;
    booking?: Booking;
    requires_action?: boolean;
    client_secret?: string;
    error?: string;
  } | null>(null);

  // Active control tab
  const [rightPanelTab, setRightPanelTab] = useState<'db' | 'redis' | 'stripe' | 'queue' | 'contacts' | 'calendar' | 'ai'>('db');

  // Interactive 3DS secure block
  const [scaPendingBooking, setScaPendingBooking] = useState<Booking | null>(null);
  const [scaRedirectUrl, setScaRedirectUrl] = useState<string | null>(null);

  // Notification Banner
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  // Fetch telemetry from server
  const fetchTelemetry = async () => {
    try {
      const [rSlots, rBookings, rRedis, rSql, rSystem, rStripe, rQueue] = await Promise.all([
        fetch('/api/reserve/slots').then(res => res.json()),
        fetch('/api/reserve/bookings').then(res => res.json()),
        fetch('/api/reserve/redis-locks').then(res => res.json()),
        fetch('/api/reserve/sql-logs').then(res => res.json()),
        fetch('/api/reserve/system-logs').then(res => res.json()),
        fetch('/api/reserve/stripe-logs').then(res => res.json()),
        fetch('/api/reserve/queue-jobs').then(res => res.json()),
      ]);

      setSlots(rSlots);
      setBookings(rBookings);
      setRedisRecords(rRedis);
      setSqlLogs(rSql);
      setSystemLogs(rSystem);
      setStripeLogs(rStripe);
      setQueueJobs(rQueue);

      // Keep slot synchronization if one is selected
      if (selectedSlot) {
        const fresh = rSlots.find((s: AvailabilitySlot) => s.id === selectedSlot.id);
        if (fresh) setSelectedSlot(fresh);
      }
    } catch (err) {
      console.error('Failed to get telemetry metrics:', err);
    }
  };

  useEffect(() => {
    fetchTelemetry();
    const interval = setInterval(fetchTelemetry, 3500); // Poll every 3.5s
    return () => clearInterval(interval);
  }, [selectedSlot]);

  // Handle SCA testing preset email change
  useEffect(() => {
    if (simulateSca) {
      setCustomerEmail('alex.carter.3ds@bank.com');
    } else if (customerEmail === 'alex.carter.3ds@bank.com') {
      setCustomerEmail('alex.carter@example.com');
    }
  }, [simulateSca]);

  // Handle reset system
  const resetSystem = async () => {
    if (!confirm('This will wipe out all booking history, flush redis atomic locks, and clear enqueued background actions. Proceed?')) return;
    try {
      const res = await fetch('/api/reserve/reset', { method: 'POST' });
      const data = await res.json();
      setLatestBookingResult(null);
      setSelectedSlot(null);
      setScaPendingBooking(null);
      setScaRedirectUrl(null);
      setActiveStep(null);
      setStepStates(Array(6).fill('idle'));
      setStepLogs(Array(6).fill(''));
      showBanner('success', data.message);
      fetchTelemetry();
    } catch {
      showBanner('error', 'Communication fault during system resetting');
    }
  };

  const showBanner = (type: 'success' | 'error', msg: string) => {
    setBanner({ type, msg });
    setTimeout(() => setBanner(null), 5000);
  };

  // Run Simulated multi-step commit
  const triggerGoogleReserveBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSlot) {
      showBanner('error', 'Select a service slot first before sending Reserve hooks');
      return;
    }

    setBookingInProgress(true);
    setLatestBookingResult(null);
    setScaPendingBooking(null);
    setScaRedirectUrl(null);

    // Initialise steps visualization state to running
    const nextStates = Array(6).fill('idle');
    const logs = Array(6).fill('');
    
    // Step 0: Google Checkout Authorization pre-check
    nextStates[0] = 'running';
    logs[0] = 'Pre-authorizing cardhold reservation on Stripe PSP...';
    setStepStates([...nextStates]);
    setStepLogs([...logs]);
    setActiveStep(0);
    await new Promise(r => setTimeout(r, 1200));

    try {
      // Execute the real API request
      const response = await fetch('/api/google-reserve/booking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slotId: selectedSlot.id,
          name: customerName,
          email: customerEmail,
          phone: customerPhone,
          isScaTesting: simulateSca,
        }),
      });

      const data = await response.json();
      setLatestBookingResult(data);

      if (data.requires_action) {
        // High fidelity simulated 3D Secure Authentication Flow required before final confirm
        nextStates[0] = 'success';
        logs[0] = `Stripe Pre-Auth Created: ${data.booking.paymentIntentId}. Client Secret resolved under 3DS context.`;
        
        nextStates[1] = 'failed';
        logs[1] = 'Action required: SCA challenge triggers redirection...';
        
        setStepStates([...nextStates]);
        setStepLogs([...logs]);
        setActiveStep(1);

        setScaPendingBooking(data.booking);
        setScaRedirectUrl(`/api/stripe-sca-simulate/${data.booking.paymentIntentId}?bookingId=${data.booking.id}`);
        setBookingInProgress(false);
        showBanner('error', '3D Secure Verification mandated. Use simulated banking panel.');
        fetchTelemetry();
        return;
      }

      if (!data.success) {
        // Rollback occurred or check failed
        nextStates[0] = 'failed';
        logs[0] = `Hold authorized fails: ${data.error || 'System constraint error'}`;
        setStepStates([...nextStates]);
        setStepLogs([...logs]);
        setBookingInProgress(false);
        showBanner('error', `Booking Declined: ${data.error}`);
        fetchTelemetry();
        return;
      }

      // Success Path visual steps processing representing actual completed adapter
      nextStates[0] = 'success';
      logs[0] = `Pre-auth captured $${(selectedSlot.priceMicroUnits / 1000000).toFixed(2)} on Stripe PSP ID: ${data.booking.paymentIntentId}`;
      setStepStates([...nextStates]);
      setStepLogs([...logs]);
      setActiveStep(1);

      // Step 2: Atomic lock locking in Redis
      nextStates[1] = 'running';
      logs[1] = `Acquiring atomic resource lock on slot namespace using REDIS (SETNX with expire)...`;
      setStepStates([...nextStates]);
      setStepLogs([...logs]);
      await new Promise(r => setTimeout(r, 1100));
      nextStates[1] = 'success';
      logs[1] = `Locked slot namespace "lock:slot:${selectedSlot.id}" in 0.94ms with 300s TTL.`;
      setStepStates([...nextStates]);
      setStepLogs([...logs]);
      setActiveStep(2);

      // Step 3: Insert PostgreSQL draft
      nextStates[2] = 'running';
      logs[2] = `Writing uncommitted Booking draft Row with 'PENDING_PAYMENT' status...`;
      setStepStates([...nextStates]);
      setStepLogs([...logs]);
      await new Promise(r => setTimeout(r, 1000));
      nextStates[2] = 'success';
      logs[2] = `PostgreSQL row inserted with Booking code ID: ${data.booking.id}`;
      setStepStates([...nextStates]);
      setStepLogs([...logs]);
      setActiveStep(3);

      // Step 4: Stripe PSP capture funds
      nextStates[3] = 'running';
      logs[3] = `Resolving authorized hold capture...`;
      setStepStates([...nextStates]);
      setStepLogs([...logs]);
      await new Promise(r => setTimeout(r, 1100));
      nextStates[3] = 'success';
      logs[3] = `PSP capture success. Settlement reconciled.`;
      setStepStates([...nextStates]);
      setStepLogs([...logs]);
      setActiveStep(4);

      // Step 5: postgres commit finalize
      nextStates[4] = 'running';
      logs[4] = `Updating slot capacity left, increments booked count, and triggers PostgreSQL transaction COMMIT...`;
      setStepStates([...nextStates]);
      setStepLogs([...logs]);
      await new Promise(r => setTimeout(r, 900));
      nextStates[4] = 'success';
      logs[4] = `SQL Commit finished. booking state is now 'CONFIRMED'. Released Redis slot lock.`;
      setStepStates([...nextStates]);
      setStepLogs([...logs]);
      setActiveStep(5);

      // Step 6: Queue asynchronous confirmations
      nextStates[5] = 'running';
      logs[5] = `Pushing notification delivery to BullMQ SQS queue job...`;
      setStepStates([...nextStates]);
      setStepLogs([...logs]);
      await new Promise(r => setTimeout(r, 1000));
      nextStates[5] = 'success';
      logs[5] = `Action queued. Notification service worker picked up delivery. Confirmation email successfully sent.`;
      setStepStates([...nextStates]);
      setStepLogs([...logs]);
      setActiveStep(null);

      showBanner('success', `Google Reserve created booking #${data.booking.id}!`);
      fetchTelemetry();
    } catch (err: any) {
      console.error(err);
      nextStates[activeStep || 0] = 'failed';
      logs[activeStep || 0] = `Critical Adapter Error: ${err.message || 'Server connection lost'}`;
      setStepStates([...nextStates]);
      setStepLogs([...logs]);
      setBookingInProgress(false);
      showBanner('error', 'Booking request aborted.');
    } finally {
      setBookingInProgress(false);
    }
  };

  // Action: Cancel Booking inside visual manager
  const triggerCancelBooking = async (bookingId: string) => {
    if (!confirm(`Are you sure you want to cancel booking ${bookingId}? This triggers Stripe payment voiding/refund.`)) return;
    try {
      const res = await fetch('/api/google-reserve/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId }),
      });
      const data = await res.json();
      if (data.success) {
        showBanner('success', `Cancelled booking ${bookingId}. Refund processed.`);
        fetchTelemetry();
      } else {
        showBanner('error', `Cancel fails: ${data.error}`);
      }
    } catch {
      showBanner('error', 'Cancel transaction request failed');
    }
  };

  // Quick helper to read clean hours from slot Iso
  const formatSlotTime = (isoString: string) => {
    const d = new Date(isoString);
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) + ' at ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  };

  const getStepStatusBadge = (state: 'idle' | 'running' | 'success' | 'failed') => {
    switch (state) {
      case 'idle':
        return <span className="text-[10px] bg-gray-100 text-gray-500 px-2 py-0.5 rounded font-bold">READY</span>;
      case 'running':
        return <span className="text-[10px] bg-blue-150 text-blue-800 px-2 py-0.5 rounded font-bold animate-pulse">PROCESSING</span>;
      case 'success':
        return <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded font-bold">COMMITTED</span>;
      case 'failed':
        return <span className="text-[10px] bg-red-150 text-red-800 px-2 py-0.5 rounded font-bold">ROLLBACKED</span>;
    }
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] text-[#0f172a] font-sans tracking-tight flex flex-col pb-12">
      {/* Dynamic Banner Notification */}
      <AnimatePresence>
        {banner && (
          <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 px-6 py-3 rounded-lg border flex items-center space-x-3 max-w-lg shadow-[0_4px_12px_rgba(0,0,0,0.05)] ${banner.type === 'success' ? 'bg-[#dcfce7] border-[#bbf7d0] text-[#166534]' : 'bg-[#fef3c7] border-[#fef08a] text-[#92400e]'}`}
          >
            {banner.type === 'success' ? <CheckCircle2 className="h-4.5 w-4.5 text-[#166534]" /> : <AlertTriangle className="h-4.5 w-4.5 text-[#92400e]" />}
            <span className="text-xs font-semibold">{banner.msg}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header Panel */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 h-16 flex items-center">
        <div className="max-w-7xl mx-auto px-4 md:px-8 flex flex-col md:flex-row md:items-center md:justify-between gap-4 w-full">
          <div className="flex items-center space-x-3">
            <div className="bg-[#1e293b] w-8 h-8 rounded flex items-center justify-center text-white font-bold text-sm shadow-xs shrink-0">
              R
            </div>
            <div>
              <div className="flex items-center space-x-3">
                <h1 className="font-bold text-slate-900 text-base tracking-tight">ReserveBridge</h1>
                <span className="text-slate-400 font-sans text-xs">v2.4.1</span>
                <span className="inline-flex items-center text-[11px] font-medium text-slate-500">
                  <span className="h-2 w-2 rounded-full bg-[#10b981] mr-1.5 animate-pulse"></span>
                  API Gateway: Operational
                </span>
              </div>
            </div>
          </div>
          <div className="flex items-center space-x-2 font-mono text-xs self-start md:self-auto">
            <button 
              onClick={resetSystem} 
              className="bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 px-3 py-1.5 rounded text-xs flex items-center space-x-1.5 font-medium transition-colors"
              title="Flush databases & release all locks"
            >
              <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
              <span>Reset System</span>
            </button>
            <button 
              onClick={fetchTelemetry}
              className="bg-slate-900 hover:bg-slate-800 text-white border border-transparent px-3 py-1.5 rounded text-xs flex items-center space-x-1.5 font-medium transition-colors"
            >
              <RefreshCw className="h-3.5 w-3.5 text-slate-300" />
              <span>Poll Status</span>
            </button>
          </div>
        </div>
      </header>

      {/* Dashboard Grid Container */}
      <main className="max-w-7xl mx-auto px-4 md:px-8 mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 flex-1 w-full">
        
        {/* Left Hand: Booking Simulator Module (Golds col-span 5) */}
        <section className="lg:col-span-5 flex flex-col space-y-6">
          
          {/* Section 1: Availability Slot Selector */}
          <div className="bg-white p-5 rounded-lg border border-slate-200 flex flex-col h-[340px]">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center space-x-2">
                <Calendar className="h-4 w-4 text-slate-700" />
                <h2 className="font-bold text-slate-900 text-sm tracking-tight">PostgreSQL Availability Slots</h2>
              </div>
              <span className="text-[10px] text-slate-400 font-mono tracking-wider uppercase">SELECT * FROM slots</span>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {slots.length === 0 ? (
                <div className="text-center text-slate-400 py-12 text-xs">No active availability records found. Seed above.</div>
              ) : (
                slots.map((slot) => {
                  const available = slot.capacity - slot.bookedCount;
                  const isSelected = selectedSlot?.id === slot.id;
                  const rate = (slot.priceMicroUnits / 1000000).toLocaleString('en-US', { style: 'currency', currency: slot.currencyCode });
                  const hasLockKey = redisRecords.some(r => r.key === `lock:slot:${slot.id}`);

                  return (
                    <div 
                      key={slot.id} 
                      onClick={() => setSelectedSlot(slot)}
                      className={`p-3 rounded border text-left cursor-pointer transition-all flex items-center justify-between ${isSelected ? 'border-slate-800 bg-slate-50/50' : 'border-slate-200 bg-white hover:border-slate-300'}`}
                    >
                      <div className="space-y-1">
                        <div className="text-xs font-bold text-slate-900 flex items-center">
                          {slot.id.includes('slot_0') ? 'Classic Haircut' : slot.id.includes('slot_1') ? 'Deep Tissue Massage' : slot.id.includes('slot_2') ? 'Swedish Massage' : 'Fitness Coaching'}
                          {hasLockKey && (
                            <span className="ml-2 bg-[#fef3c7] text-[#92400e] text-[9px] font-bold px-1.5 py-0.5 rounded border border-[#fef08a] flex items-center">
                              <Lock className="h-2.5 w-2.5 mr-0.5" /> lock
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center">
                          <Clock className="h-3.5 w-3.5 mr-1 text-slate-400" />
                          {formatSlotTime(slot.startTime)}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">Slot ID: {slot.id}</div>
                      </div>
                      
                      <div className="text-right space-y-1 shrink-0 ml-4 font-sans">
                        <div className="text-xs font-bold text-slate-900">{rate}</div>
                        <div className={`text-[10px] font-mono tracking-wider uppercase ${available > 0 ? 'text-emerald-700 font-bold' : 'text-slate-400'}`}>
                          {available > 0 ? `${available} left` : 'Sold out'}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Section 2: Reserve Booking Simulation Form */}
          <div className="bg-white p-5 rounded-lg border border-slate-200 flex flex-col">
            <h3 className="font-bold text-slate-900 text-sm mb-4 flex items-center space-x-2 tracking-tight">
              <Zap className="h-4 w-4 text-slate-700" />
              <span>Simulate Webhook Transaction</span>
            </h3>

            {selectedSlot ? (
              <form onSubmit={triggerGoogleReserveBooking} className="space-y-4">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded space-y-1">
                  <div className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Targets Session Selection</div>
                  <div className="text-xs font-bold text-slate-900">
                    {selectedSlot.id.slice(0, 11)} | ${(selectedSlot.priceMicroUnits / 1000000).toFixed(2)} {selectedSlot.currencyCode}
                  </div>
                  <div className="text-[11px] text-slate-500">Starts: {formatSlotTime(selectedSlot.startTime)}</div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1 flex items-center tracking-wider">
                      <User className="h-3 w-3 mr-1" /> Customer Full Name
                    </label>
                    <input 
                      value={customerName} 
                      onChange={e => setCustomerName(e.target.value)}
                      required
                      className="w-full bg-slate-50 border border-slate-200 rounded px-3 py-2 text-xs focus:bg-white focus:border-slate-800 outline-none transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1 flex items-center tracking-wider">
                      <Mail className="h-3 w-3 mr-1" /> Contact Email
                    </label>
                    <input 
                      type="email"
                      value={customerEmail} 
                      onChange={e => setCustomerEmail(e.target.value)}
                      required
                      className="w-full bg-slate-50 border border-slate-200 rounded px-3 py-2 text-xs focus:bg-white focus:border-slate-800 outline-none transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1 flex items-center tracking-wider">
                      <Phone className="h-3 w-3 mr-1" /> Telephone
                    </label>
                    <input 
                      value={customerPhone} 
                      onChange={e => setCustomerPhone(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded px-3 py-2 text-xs focus:bg-white focus:border-slate-800 outline-none transition-all"
                    />
                  </div>
                </div>

                <div className="flex items-center bg-[#fef3c7] border border-[#fef08a] p-3 rounded">
                  <input 
                    type="checkbox" 
                    id="sca-check"
                    checked={simulateSca}
                    onChange={e => setSimulateSca(e.target.checked)}
                    className="rounded border-slate-300 text-slate-800 focus:ring-slate-500"
                  />
                  <label htmlFor="sca-check" className="ml-2.5 text-[11px] text-[#92400e] font-medium select-none leading-tight cursor-pointer">
                    <span className="font-bold">Mandate 3DS / SCA Verification</span><br />
                    Simulates secure bank redirect checks on checkout holds
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={bookingInProgress || selectedSlot.capacity - selectedSlot.bookedCount <= 0}
                  className="w-full bg-[#1e293b] hover:bg-slate-800 text-white font-semibold rounded py-2.5 text-xs transition-all flex items-center justify-center space-x-2 shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Send className="h-4 w-4" />
                  <span>{bookingInProgress ? 'Orchestrating Booking adapter...' : 'Submit Google Reserve API Trigger'}</span>
                </button>
              </form>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center border border-dashed border-slate-200 rounded px-12 py-12 bg-slate-50/50">
                <HelpCircle className="h-6 w-6 text-slate-300 mb-2" />
                <p className="text-xs text-slate-500 font-medium">Pick an availability slot above to start booking.</p>
              </div>
            )}
          </div>

        </section>

        {/* Right Hand / Detail Dashboard & Sandbox Visualizer (Col span 7) */}
        <section className="lg:col-span-7 flex flex-col space-y-6">
          
          {/* Part A: 3DS/SCA Pending Prompt banner */}
          {scaPendingBooking && scaRedirectUrl && (
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="bg-[#fef3c7] border border-[#fef08a] rounded-lg p-5 space-y-3"
            >
              <div className="flex items-center space-x-2">
                <ShieldCheck className="h-5 w-5 text-[#b45309] animate-bounce" />
                <h3 className="font-bold text-[#92400e] text-sm tracking-tight">3D Secure Payment Authentication Pending</h3>
              </div>
              <p className="text-xs text-[#78350f] leading-relaxed">
                Stripe returned a <code>requires_action</code> status. The Google Reserve adapter created booking code <code className="bg-[#fef08a] px-1 py-0.5 rounded text-[#92400e] font-bold">{scaPendingBooking.id}</code> in status <strong>'PENDING_PAYMENT'</strong>. 
                SCA verification must resolve before Postgres transactions commit.
              </p>
              
              <div className="pt-1 flex items-center space-x-3">
                <a 
                  href={scaRedirectUrl} 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="bg-[#1e293b] hover:bg-slate-800 text-white text-xs font-semibold px-4 py-2 rounded transition-colors inline-flex items-center space-x-1.5"
                >
                  <span>Launch Bank Authentication</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <button 
                  onClick={() => {
                    setScaPendingBooking(null);
                    setScaRedirectUrl(null);
                    fetchTelemetry();
                  }}
                  className="bg-white hover:bg-slate-55 border border-slate-200 text-slate-700 text-xs px-3 py-2 rounded transition-colors font-medium"
                >
                  Cancel Challenge
                </button>
              </div>
            </motion.div>
          )}

          {/* Part B: Booking State Machine Visualizer */}
          <div className="bg-white p-5 rounded-lg border border-slate-200">
            <h2 className="font-bold text-slate-900 text-sm mb-4 flex items-center space-x-2 tracking-tight">
              <Zap className="h-4 w-4 text-slate-700" />
              <span>Orchestrator Transaction Steps</span>
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                { title: '1. Stripe Pre-Auth', desc: 'Secure card authorization with manual capture mode' },
                { title: '2. Redis Atomic Lock', desc: 'Acquire exclusive key cache (SETNX) blocking updates' },
                { title: '3. SQL Insert Draft', desc: 'Record row in bookings table as PENDING' },
                { title: '4. Stripe Capture', desc: 'Settle card authorization into settled merchant balance' },
                { title: '5. DB Transaction Commit', desc: 'Finalize PostgreSQL, capacity -1, confirm booking' },
                { title: '6. SQS Queue confirmation', desc: 'Add SEND_CONFIRMATION job to BullMQ background worker' }
              ].map((step, idx) => {
                const state = stepStates[idx];
                const log = stepLogs[idx];
                const isActive = activeStep === idx;

                return (
                  <div 
                    key={idx}
                    className={`p-3 rounded border text-left transition-all relative overflow-hidden flex flex-col justify-between h-[105px] ${isActive ? 'border-slate-800 bg-slate-50/50 ring-2 ring-slate-100' : state === 'success' ? 'border-[#bbf7d0] bg-[#f0fdf4]/50' : state === 'failed' ? 'border-[#fecaca] bg-[#fef2f2]/50' : 'border-slate-100 bg-slate-50/20'}`}
                  >
                    <div className="flex items-start justify-between">
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-slate-950 flex items-center">
                          {step.title}
                        </div>
                        <div className="text-[10px] text-slate-400 pr-4 leading-tight">{step.desc}</div>
                      </div>
                      <div className="shrink-0">{getStepStatusBadge(state)}</div>
                    </div>
                    
                    {/* Log details */}
                    <div className="text-[9px] font-mono leading-snug mt-2 pt-1.5 border-t border-slate-100/50 block text-slate-500 min-h-[30px] break-words">
                      {log ? log : 'Pending orchestrator pipeline...'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Part C: Tabbed Telemetry Panels */}
          <div className="flex flex-col space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="flex items-center space-x-1.5 overflow-x-auto">
                <button
                  onClick={() => setRightPanelTab('db')}
                  className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${rightPanelTab === 'db' ? 'bg-[#1e293b] text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                >
                  Postgres Tables
                </button>
                <button
                  onClick={() => setRightPanelTab('redis')}
                  className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${rightPanelTab === 'redis' ? 'bg-[#1e293b] text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                >
                  Redis Locks
                </button>
                <button
                  onClick={() => setRightPanelTab('stripe')}
                  className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${rightPanelTab === 'stripe' ? 'bg-[#1e293b] text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                >
                  Stripe Log JSON
                </button>
                <button
                  onClick={() => setRightPanelTab('queue')}
                  className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${rightPanelTab === 'queue' ? 'bg-[#1e293b] text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                >
                  BullMQ Queue
                </button>
                <button
                  onClick={() => setRightPanelTab('contacts')}
                  className={`px-3 py-1 text-xs font-semibold rounded transition-colors flex items-center ${rightPanelTab === 'contacts' ? 'bg-[#1e293b] text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                >
                  <Users className="h-3 w-3 mr-1 text-slate-500 animate-pulse" />
                  Google Contacts
                </button>
                <button
                  onClick={() => setRightPanelTab('calendar')}
                  className={`px-3 py-1 text-xs font-semibold rounded transition-colors flex items-center ${rightPanelTab === 'calendar' ? 'bg-[#1e293b] text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                >
                  <Calendar className="h-3 w-3 mr-1 text-slate-500" />
                  Google Calendar
                </button>
                <button
                  onClick={() => setRightPanelTab('ai')}
                  className={`px-3 py-1 text-xs font-semibold rounded transition-colors flex items-center ${rightPanelTab === 'ai' ? 'bg-[#1e293b] text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                >
                  <Sparkles className="h-3 w-3 mr-1 text-[#1d4ed8] animate-pulse" />
                  Gemini Tutor
                </button>
              </div>
            </div>

            {/* Tab content renders */}
            {rightPanelTab === 'db' && (
              <div className="space-y-6">
                {/* Bookings table */}
                <div className="bg-white p-5 rounded-lg border border-slate-200">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center space-x-2">
                      <Database className="h-4 w-4 text-slate-700" />
                      <h3 className="font-bold text-slate-900 text-sm tracking-tight">PostgreSQL: bookings Table</h3>
                    </div>
                    <span className="text-[10px] text-slate-400 font-mono tracking-wider uppercase">SELECT * FROM bookings</span>
                  </div>

                  <div className="overflow-x-auto text-[11px]">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-400 font-semibold bg-slate-50/50">
                          <th className="p-2.5 pl-3">Booking ID</th>
                          <th className="p-2.5">Slot ID</th>
                          <th className="p-2.5">Name</th>
                          <th className="p-2.5">Status</th>
                          <th className="p-2.5">Captured</th>
                          <th className="p-2.5 text-right pr-3">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bookings.length === 0 ? (
                           <tr>
                             <td colSpan={6} className="p-8 text-center text-slate-400">No rows found in the PostgreSQL database.</td>
                           </tr>
                        ) : (
                          bookings.map((booking) => (
                            <tr key={booking.id} className="border-b border-slate-100 hover:bg-slate-50/50 transition-colors">
                              <td className="p-2.5 pl-3 font-mono font-bold text-slate-900">{booking.id}</td>
                              <td className="p-2.5 font-mono text-slate-500">{booking.slotId}</td>
                              <td className="p-2.5 font-medium text-slate-800">{booking.customerName}</td>
                              <td className="p-2.5">
                                <span className={`px-2 py-0.5 rounded text-[10px] uppercase font-bold tracking-wider ${booking.status === 'CONFIRMED' ? 'bg-[#dcfce7] text-[#166534] border border-[#bbf7d0]' : booking.status === 'PENDING_PAYMENT' ? 'bg-[#fef3c7] text-[#92400e] border border-[#fef08a]' : 'bg-[#fee2e2] text-[#991b1b] border border-[#fecaca]'}`}>
                                  {booking.status}
                                </span>
                              </td>
                              <td className="p-2.5 font-mono text-[10px] text-slate-500">
                                {booking.paymentCaptured ? 'TRUE' : 'FALSE'}
                              </td>
                              <td className="p-2.5 text-right pr-3">
                                {booking.status !== 'CANCELLED' && booking.status !== 'FAILED' && (
                                  <button 
                                    onClick={() => triggerCancelBooking(booking.id)}
                                    className="text-red-650 hover:text-red-800 font-bold text-[10px] tracking-wider uppercase hover:underline"
                                  >
                                    Cancel & Refund
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <LogsViewer queryLogs={sqlLogs} systemLogs={systemLogs} onRefresh={fetchTelemetry} />
              </div>
            )}

            {rightPanelTab === 'redis' && (
              <div className="bg-white p-5 rounded-lg border border-slate-200">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center space-x-2">
                    <Lock className="h-4 w-4 text-slate-700" />
                    <h3 className="font-bold text-slate-900 text-sm tracking-tight">Redis Memory: Lock & Cache Keys</h3>
                  </div>
                  <span className="text-[10px] text-slate-400 font-mono tracking-wider">KEYS *</span>
                </div>

                <div className="space-y-2 text-xs">
                  {redisRecords.length === 0 ? (
                    <div className="text-center text-slate-400 py-12">
                      <Lock className="h-8 w-8 mx-auto text-slate-200 mb-2" />
                      <p className="font-medium">Redis key storage is clean. No active locks.</p>
                    </div>
                  ) : (
                    redisRecords.map((record) => {
                      const timeLeftMs = record.expiresAt ? record.expiresAt - Date.now() : 0;
                      const timeLeftSec = Math.max(0, Math.round(timeLeftMs / 1000));
                      
                      return (
                        <div key={record.key} className="p-3 border border-slate-100 bg-slate-50/50 rounded flex items-center justify-between hover:bg-slate-50 hover:border-slate-200 transition-all">
                          <div className="space-y-1">
                            <div className="font-mono text-xs font-bold text-slate-900 flex items-center">
                              <span className="h-2 w-2 rounded-full bg-red-500 mr-2"></span>
                              {record.key}
                            </div>
                            <div className="text-[10px] text-slate-500">Atomic Value: <code className="bg-white px-1 border border-slate-100 rounded">{record.value}</code></div>
                          </div>
                          <div className="text-right space-y-0.5 shrink-0 ml-4 font-mono">
                            <span className="bg-[#fef3c7] text-[#92400e] border border-[#fef08a] px-2 py-0.5 rounded text-[10px] font-bold">
                              TTL: {timeLeftSec}s
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {rightPanelTab === 'stripe' && (
              <StripeDashboard logs={stripeLogs} onRefresh={fetchTelemetry} />
            )}

            {rightPanelTab === 'queue' && (
              <div className="bg-white p-5 rounded-lg border border-slate-200 flex flex-col h-[500px]">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center space-x-2">
                    <Zap className="h-4 w-4 text-slate-700" />
                    <h3 className="font-bold text-slate-900 text-sm tracking-tight">Asynchronous BullMQ Queue Jobs</h3>
                  </div>
                  <span className="text-[10px] text-slate-400 font-mono tracking-wider uppercase">reservations_notifications</span>
                </div>

                <div className="flex-1 overflow-y-auto space-y-2 pr-1 font-mono text-[11px]">
                  {queueJobs.length === 0 ? (
                    <div className="text-center text-slate-400 py-16">
                      <Zap className="h-8 w-8 mx-auto text-slate-200 mb-2" />
                      <p className="text-xs font-medium">BullMQ queue list is empty. No jobs fired yet.</p>
                    </div>
                  ) : (
                    queueJobs.map((job) => (
                      <div key={job.id} className="p-3 bg-slate-50/50 border border-slate-150 rounded hover:border-slate-300 transition-colors">
                        <div className="flex items-center justify-between mb-2">
                          <div className="font-bold text-slate-900 flex items-center">
                            <ChevronRight className="h-3.5 w-3.5 mr-0.5 text-slate-700" />
                            {job.name}
                          </div>
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${job.status === 'COMPLETED' ? 'bg-[#dcfce7] text-[#166534] border border-[#bbf7d0]' : job.status === 'PROCESSING' ? 'bg-[#dbeafe] text-[#1e40af] border border-[#bfdbfe] animate-pulse' : 'bg-[#fef3c7] text-[#92400e] border border-[#fef08a]'}`}>
                            {job.status}
                          </span>
                        </div>
                        <div className="text-slate-550 text-[10px]">
                          <strong>Job ID:</strong> {job.id} | <strong>Payload Target:</strong> {job.payload.email}
                        </div>
                        <div className="mt-1.5 p-1.5 bg-white border border-slate-200 rounded text-[10px] text-slate-500 break-all max-h-20 overflow-y-auto">
                          {JSON.stringify(job.payload)}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {rightPanelTab === 'ai' && (
              <TutorAssistant />
            )}

            {rightPanelTab === 'contacts' && (
              <ContactsManager 
                onSelectContact={(contact) => {
                  setCustomerName(contact.name);
                  if (contact.email) {
                    setCustomerEmail(contact.email);
                    if (contact.email.includes('3ds')) {
                      setSimulateSca(true);
                    } else {
                      setSimulateSca(false);
                    }
                  }
                  if (contact.phone) {
                    setCustomerPhone(contact.phone);
                  }
                  showBanner('success', `Autofilled booking form with ${contact.name}!`);
                }}
                currentBookingDetails={{
                  name: customerName,
                  email: customerEmail,
                  phone: customerPhone
                }}
              />
            )}

            {rightPanelTab === 'calendar' && (
              <CalendarSyncManager 
                bookings={bookings}
                onSyncComplete={() => fetchTelemetry()}
              />
            )}

          </div>

        </section>

      </main>
    </div>
  );
}
