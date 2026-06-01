/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { 
  Calendar as CalendarIcon, 
  Clock, 
  Plus, 
  Trash2, 
  RefreshCw, 
  AlertCircle, 
  CheckCircle2, 
  ExternalLink,
  CalendarCheck,
  CalendarPlus,
  ArrowRight,
  LogOut,
  Sparkles
} from 'lucide-react';
import { 
  googleSignIn, 
  logout, 
  initAuth 
} from '../lib/firebase';
import { User } from 'firebase/auth';

interface Booking {
  id: string;
  slotId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  status: 'CONFIRMED' | 'PENDING_PAYMENT' | 'FAILED' | 'CANCELLED';
  paymentCaptured: boolean;
  paymentIntentId?: string;
  createdAt: string;
}

interface CalendarSyncManagerProps {
  bookings: Booking[];
  onSyncComplete?: () => void;
}

interface GoogleCalendarEvent {
  id: string;
  summary: string;
  description?: string;
  htmlLink?: string;
  start: {
    dateTime?: string;
    date?: string;
  };
  end: {
    dateTime?: string;
    date?: string;
  };
}

export function CalendarSyncManager({ bookings, onSyncComplete }: CalendarSyncManagerProps) {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  
  // Calendar Event States
  const [events, setEvents] = useState<GoogleCalendarEvent[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);
  
  // Create Event Form States
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [eventSummary, setEventSummary] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [eventDescription, setEventDescription] = useState('');
  const [creatingEvent, setCreatingEvent] = useState(false);

  // Status/Feedback Banner State
  const [status, setStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Filter confirmed bookings from pg database
  const confirmedBookings = bookings.filter(b => b.status === 'CONFIRMED');

  // Initialize Auth State Listener
  useEffect(() => {
    const unsubscribe = initAuth(
      (firebaseUser, token) => {
        setUser(firebaseUser);
        setAccessToken(token);
        setLoadingAuth(false);
        fetchEvents(token);
      },
      () => {
        setUser(null);
        setAccessToken(null);
        setLoadingAuth(false);
      }
    );
    return () => unsubscribe();
  }, []);

  const showStatus = (type: 'success' | 'error', message: string) => {
    setStatus({ type, message });
    setTimeout(() => setStatus(null), 6000);
  };

  // Perform Google Sign-In
  const handleSignIn = async () => {
    try {
      setLoadingAuth(true);
      const result = await googleSignIn();
      if (result) {
        setUser(result.user);
        setAccessToken(result.accessToken);
        showStatus('success', 'OAuth session established. Granted Google Calendar access.');
        fetchEvents(result.accessToken);
      }
    } catch (err: any) {
      console.error(err);
      showStatus('error', err.message || 'Verification flow failed during Google Auth.');
    } finally {
      setLoadingAuth(false);
    }
  };

  // Log out of oauth session
  const handleLogOut = async () => {
    try {
      await logout();
      setUser(null);
      setAccessToken(null);
      setEvents([]);
      showStatus('success', 'Authentication cleared.');
    } catch (err: any) {
      showStatus('error', 'Error signing out from Google account.');
    }
  };

  // Fetch Calendar Events from standard Primary calendar List api
  const fetchEvents = async (tokenToCheck?: string | null) => {
    const activeToken = tokenToCheck || accessToken;
    if (!activeToken) return;

    setLoadingEvents(true);
    try {
      // Fetch upcoming events
      const timeMin = new Date().toISOString();
      const response = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${timeMin}&maxResults=50&orderBy=startTime&singleEvents=true`,
        {
          headers: {
            'Authorization': `Bearer ${activeToken}`,
            'Accept': 'application/json'
          }
        }
      );

      if (!response.ok) {
        if (response.status === 401) {
          handleLogOut();
          throw new Error('OAuth access token expired. Re-authentication required.');
        }
        const errJson = await response.json();
        throw new Error(errJson?.error?.message || 'Failed downloading Google Calendar records.');
      }

      const data = await response.json();
      setEvents(data.items || []);
    } catch (err: any) {
      console.error(err);
      showStatus('error', err.message || 'Error communicating with Google Calendar GAPI.');
    } finally {
      setLoadingEvents(false);
    }
  };

  // Create standard google calendar event
  const createEvent = async (summary: string, startIso: string, endIso: string, description: string) => {
    if (!accessToken) {
      showStatus('error', 'Cannot authorize Calendar write without Google Credentials.');
      return;
    }

    setCreatingEvent(true);
    try {
      const payload = {
        summary,
        description,
        start: { dateTime: new Date(startIso).toISOString() },
        end: { dateTime: new Date(endIso).toISOString() },
      };

      const response = await fetch(
        'https://www.googleapis.com/calendar/v3/calendars/primary/events',
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        }
      );

      if (!response.ok) {
        const errJson = await response.json();
        throw new Error(errJson?.error?.message || 'Server rejected event creation.');
      }

      showStatus('success', `Calendar event "${summary}" posted to Workspace!`);
      // Reset form variables
      setEventSummary('');
      setStartTime('');
      setEndTime('');
      setEventDescription('');
      setShowCreateForm(false);
      fetchEvents();
      if (onSyncComplete) onSyncComplete();
    } catch (err: any) {
      console.error(err);
      showStatus('error', err.message || 'Failed storing Calendar Event.');
    } finally {
      setCreatingEvent(false);
    }
  };

  // Handler for custom added calendar event form submit
  const handleCustomEventSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventSummary.trim() || !startTime || !endTime) {
      showStatus('error', 'Complete all required fields.');
      return;
    }
    if (new Date(startTime) >= new Date(endTime)) {
      showStatus('error', 'Start time must be strictly before end time.');
      return;
    }
    createEvent(eventSummary.trim(), startTime, endTime, eventDescription.trim());
  };

  // Sync a Postgres booking row directly to Google Calendar
  const handleSyncBookingToCalendar = async (booking: Booking) => {
    // Generate logical times. Let's make it 1hr slot from now or mock based on booking.
    // We can parse or simulate dates cleanly.
    // Class haircut, Deep massage, etc.
    const title = `ReserveBridge: ${booking.customerName} - Service Reservation`;
    const description = `This event is synchronized dynamically. \n\nBooking Code: #${booking.id}\nCustomer Name: ${booking.customerName}\nCustomer Email: ${booking.customerEmail}\nStatus: ${booking.status}\nReconciled via Stripe: ${booking.paymentCaptured ? 'YES' : 'HOLD'}`;
    
    // Use current date-time for booking or start of tomorrow depending on slot representation.
    const start = new Date();
    start.setHours(start.getHours() + 1, 0, 0, 0);
    const end = new Date(start.getTime() + 60 * 60 * 1000); // 1 hour duration

    await createEvent(title, start.toISOString(), end.toISOString(), description);
  };

  // Delete Calendar Event with mandatory security verification compliance
  const handleDeleteEvent = async (eventId: string, summary: string) => {
    // Mandatory Security Alert Confirmation dialog under Workspace security guidelines.
    const confirmed = window.confirm(
      `SECURITY CHALLENGE: Are you sure you want to permanently delete "${summary}" from your Google Calendar? This cannot be undone.`
    );
    if (!confirmed) return;

    setLoadingEvents(true);
    try {
      const response = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events/${eventId}`,
        {
          method: 'DELETE',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
          }
        }
      );

      if (!response.ok) {
        const errJson = await response.json();
        throw new Error(errJson?.error?.message || 'Calendar server rejected deletion.');
      }

      showStatus('success', `Successfully deleted "${summary}" from your calendar.`);
      fetchEvents();
    } catch (err: any) {
      console.error(err);
      showStatus('error', err.message || 'Error deleting event.');
    } finally {
      setLoadingEvents(false);
    }
  };

  // Utility to determine if a PostgreSQL reservation has already been synchronized to Google Calendar
  const isPostgresBookingSynced = (bookingId: string) => {
    return events.some(e => e.description?.includes(`Booking Code: #${bookingId}`));
  };

  const formatEventDateTime = (start: { dateTime?: string; date?: string }) => {
    const rawVal = start.dateTime || start.date;
    if (!rawVal) return 'Undated';
    const date = new Date(rawVal);
    
    if (start.date && !start.dateTime) {
      // All day event representation
      return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) + ' (All Day)';
    }

    return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) + ' at ' + date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  };

  if (loadingAuth) {
    return (
      <div className="bg-white rounded-lg border border-slate-200 p-6 flex flex-col items-center justify-center h-[340px]">
        <RefreshCw className="h-6 w-6 text-slate-500 animate-spin mb-2" />
        <p className="text-xs text-slate-500 font-medium">Validating workspace state...</p>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-lg border border-slate-200 flex flex-col h-[500px] overflow-hidden">
      {/* Header Bar */}
      <div className="bg-[#1e293b] border-b border-slate-800 px-4 py-3 flex items-center justify-between text-white">
        <div className="flex items-center space-x-2.5">
          <CalendarIcon className="h-4 w-4 text-slate-300 animate-pulse" />
          <h3 className="font-semibold text-sm tracking-tight">Google Calendar Orchestrator</h3>
        </div>
        {user ? (
          <button 
            onClick={handleLogOut}
            className="flex items-center space-x-1.5 text-xs text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2 py-1 rounded transition-all cursor-pointer"
            title={`Connected as ${user.email}`}
          >
            <LogOut className="h-3 w-3" />
            <span className="font-medium text-[10px] hidden sm:inline">Flush Session</span>
          </button>
        ) : (
          <span className="text-[10px] text-slate-400 font-mono tracking-wider">OFFLINE</span>
        )}
      </div>

      {/* Main Body */}
      <div className="flex-1 flex flex-col min-h-0">
        
        {/* Real-time status toast */}
        {status && (
          <div className={`p-2.5 text-xs flex items-center space-x-2 border-b shrink-0 ${status.type === 'success' ? 'bg-[#dcfce7] border-[#bbf7d0] text-[#166534]' : 'bg-[#fee2e2] border-[#fecaca] text-[#991b1b]'}`}>
            {status.type === 'success' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
            <span className="font-medium leading-normal">{status.message}</span>
          </div>
        )}

        {!user ? (
          /* Locked State splash screen */
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="h-12 w-12 rounded-full bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-600">
              <CalendarIcon className="h-6 w-6" />
            </div>
            <div className="space-y-1 max-w-sm">
              <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">Workspace Event Synchronization</h4>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Connect your Google Calendar to synchronize scheduled ReserveBridge bookings, prevent appointment overlaps, and manage customer timelines.
              </p>
            </div>
            
            {/* Standard gsi style Sign-in button conforming to guidelines */}
            <button 
              onClick={handleSignIn}
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded flex items-center space-x-2.5 transition-colors cursor-pointer text-xs font-semibold shadow-xs"
            >
              <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 24 24">
                <path d="M12.24 10.285V13.4h6.887c-.275 1.565-1.88 4.604-6.887 4.604-4.33 0-7.859-3.579-7.859-8s3.53-8 7.859-8c2.46 0 4.105 1.025 5.047 1.926l2.427-2.334C17.955 2.192 15.34 1 12.24 1 6.133 1 1.15 5.925 1.15 12s4.983 11 11.09 11c6.37 0 10.597-4.477 10.597-10.771 0-.726-.078-1.282-.175-1.944h-10.422z" />
              </svg>
              <span>Connect Google Calendar</span>
            </button>
          </div>
        ) : (
          /* Active Interactive Sync Portal */
          <div className="flex-1 flex flex-col min-h-0 bg-slate-50/20">
            
            {/* Top Stats and Navigation Header */}
            <div className="p-3 bg-white border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
              <div className="flex items-center space-x-2">
                {user.photoURL ? (
                  <img src={user.photoURL} alt="Profile" className="h-6 w-6 rounded-full border border-slate-200" referrerPolicy="no-referrer" />
                ) : (
                  <div className="h-6 w-6 rounded-full bg-slate-200 flex items-center justify-center text-slate-600 text-[10px] font-bold">
                    {user.email?.[0]?.toUpperCase()}
                  </div>
                )}
                <div>
                  <div className="text-[10px] text-slate-400 font-mono">Workspace Cal: {events.length} Upcoming</div>
                  <div className="text-xs font-semibold text-slate-900 leading-tight">
                    {user.displayName || user.email}
                  </div>
                </div>
              </div>

              <div className="flex items-center space-x-2">
                <button
                  onClick={() => setShowCreateForm(!showCreateForm)}
                  className={`text-[10px] font-bold uppercase py-1.5 px-3 rounded flex items-center transition-all ${
                    showCreateForm 
                      ? 'bg-slate-100 text-slate-700 border border-slate-200' 
                      : 'bg-slate-900 hover:bg-slate-800 text-white'
                  }`}
                >
                  {showCreateForm ? 'Browse Events' : 'Add Quick Event'}
                </button>
                <button 
                  onClick={() => fetchEvents()}
                  disabled={loadingEvents}
                  className="p-1.5 bg-white hover:bg-slate-50 text-slate-500 rounded border border-slate-200 transition-colors"
                  title="Synchronize calendars"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingEvents ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {showCreateForm ? (
              /* A: Add Calendared Workspace Event Form */
              <form onSubmit={handleCustomEventSubmit} className="p-4 bg-white flex-1 overflow-y-auto space-y-4">
                <div className="pb-2 border-b border-slate-100">
                  <h4 className="text-xs font-bold text-slate-900 flex items-center">
                    <CalendarPlus className="h-3.5 w-3.5 mr-1.5 text-slate-600" />
                    Publish Google Calendar Appointment
                  </h4>
                  <p className="text-[10px] text-slate-400 mt-1 leading-normal">
                    This inserts a real-time event directly into your primary Workspace Calendar directory.
                  </p>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                      Event Summary / Title
                    </label>
                    <input 
                      type="text"
                      required
                      value={eventSummary}
                      onChange={e => setEventSummary(e.target.value)}
                      placeholder="e.g. Alex Carter - ReserveBridge Booking"
                      className="w-full bg-slate-50 text-xs border border-slate-200 rounded px-3 py-2 outline-none focus:bg-white focus:border-slate-800 transition-all font-sans font-medium text-slate-900"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                        Start DateTime
                      </label>
                      <input 
                        type="datetime-local"
                        required
                        value={startTime}
                        onChange={e => setStartTime(e.target.value)}
                        className="w-full bg-slate-50 text-xs border border-slate-200 rounded px-3 py-2 outline-none focus:bg-white focus:border-slate-800 transition-all font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                        End DateTime
                      </label>
                      <input 
                        type="datetime-local"
                        required
                        value={endTime}
                        onChange={e => setEndTime(e.target.value)}
                        className="w-full bg-slate-50 text-xs border border-slate-200 rounded px-3 py-2 outline-none focus:bg-white focus:border-slate-800 transition-all font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                      Detailed Description
                    </label>
                    <textarea 
                      rows={2}
                      value={eventDescription}
                      onChange={e => setEventDescription(e.target.value)}
                      placeholder="Enter coordinates, links, or notes..."
                      className="w-full bg-slate-50 text-xs border border-slate-200 rounded px-3 py-2 outline-none focus:bg-white focus:border-slate-800 transition-all font-sans text-slate-800"
                    />
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-100 flex justify-end space-x-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(false)}
                    className="px-3.5 py-1.5 text-xs text-slate-500 hover:text-slate-700 bg-white border border-slate-200 rounded font-medium transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={creatingEvent}
                    className="px-4 py-1.5 text-xs bg-[#1e293b] hover:bg-slate-800 text-white font-medium rounded transition-all disabled:opacity-50"
                  >
                    {creatingEvent ? 'Publishing Event...' : 'Create Event'}
                  </button>
                </div>
              </form>
            ) : (
              /* B: View Agenda Timeline & postgres Synchronization links */
              <div className="flex-1 flex flex-col min-h-0 bg-white">
                
                {/* Horizontal Splits: Events Agenda Timeline (Left) & Syncable Bookings list (Right) */}
                <div className="flex-1 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 min-h-0">
                  
                  {/* SPLIT 1: Upcoming Calendar Events List */}
                  <div className="flex flex-col min-h-0">
                    <div className="bg-slate-50/50 p-2.5 border-b border-slate-200 flex items-center justify-between shrink-0">
                      <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center">
                        <CalendarIcon className="h-3.5 w-3.5 mr-1 text-slate-400" />
                        Workspace Agenda List
                      </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
                      {loadingEvents ? (
                        <div className="flex flex-col items-center justify-center py-16">
                          <RefreshCw className="h-5 w-5 text-slate-400 animate-spin mb-1" />
                          <p className="text-[10px] text-slate-400">Loading Calendar Agenda...</p>
                        </div>
                      ) : events.length === 0 ? (
                        <div className="text-center text-slate-400 py-16 px-4">
                          <AlertCircle className="h-6 w-6 mx-auto text-slate-200 mb-1" />
                          <p className="text-xs">No upcoming calendar events detected.</p>
                        </div>
                      ) : (
                        events.map(event => (
                          <div 
                            key={event.id}
                            className="p-2 border border-slate-100 rounded hover:border-slate-200 transition-all bg-white relative group"
                          >
                            <div className="flex justify-between items-start">
                              <div className="space-y-0.5 truncate pr-6">
                                <h5 className="font-bold text-xs text-slate-900 leading-tight truncate">{event.summary || 'Untitled Event'}</h5>
                                <div className="text-[10px] text-slate-400 flex items-center">
                                  <Clock className="h-2.5 w-2.5 mr-0.5" />
                                  <span>{formatEventDateTime(event.start)}</span>
                                </div>
                                {event.description && (
                                  <p className="text-[9px] text-slate-500 truncate leading-relaxed max-w-[200px] mt-0.5">
                                    {event.description}
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center space-x-1 shrink-0">
                                {event.htmlLink && (
                                  <a 
                                    href={event.htmlLink} 
                                    target="_blank" 
                                    rel="noopener noreferrer"
                                    className="p-1 hover:bg-slate-100 rounded text-slate-400 hover:text-slate-600 transition"
                                    title="Open raw event in Google Calendar"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                                <button
                                  onClick={() => handleDeleteEvent(event.id, event.summary)}
                                  className="p-1 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded transition duration-200"
                                  title="Delete Event"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* SPLIT 2: Postgres confirmed bookings with Sync status triggers */}
                  <div className="flex flex-col min-h-0 bg-slate-50/10">
                    <div className="bg-slate-50/50 p-2.5 border-b border-slate-200 flex items-center justify-between shrink-0">
                      <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center">
                        <CalendarCheck className="h-3.5 w-3.5 mr-1 text-slate-400" />
                        Sync Local Postgres Bookings
                      </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
                      {confirmedBookings.length === 0 ? (
                        <div className="text-center text-slate-400 py-16 px-4">
                          <AlertCircle className="h-6 w-6 mx-auto text-slate-200 mb-1" />
                          <p className="text-xs">No confirmed bookings found in Postgres.</p>
                          <p className="text-[9px] mt-0.5">Confirm a slot payment to sync to Google Calendar.</p>
                        </div>
                      ) : (
                        confirmedBookings.map(booking => {
                          const isSynced = isPostgresBookingSynced(booking.id);
                          return (
                            <div 
                              key={booking.id}
                              className="p-2 border border-slate-150 rounded bg-white flex items-center justify-between text-xs transition-colors"
                            >
                              <div className="truncate pr-2">
                                <span className={`text-[8px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider ${booking.paymentCaptured ? 'bg-[#dcfce7] text-[#166534]' : 'bg-[#fef3c7] text-[#92400e]'}`}>
                                  {booking.paymentCaptured ? 'Settled' : 'Unsynced'}
                                </span>
                                <h5 className="font-bold text-slate-800 leading-snug truncate mt-1">{booking.customerName}</h5>
                                <div className="text-[9px] font-mono text-slate-400 mt-0.5">Reservation Code: #{booking.id}</div>
                              </div>

                              <button
                                onClick={() => handleSyncBookingToCalendar(booking)}
                                disabled={isSynced || creatingEvent}
                                className={`text-[9px] font-bold uppercase px-2.5 py-1.5 rounded transition shadow-2xs flex items-center space-x-1 ${
                                  isSynced 
                                    ? 'bg-[#dcfce7] text-[#166534] border border-[#bbf7d0] cursor-default' 
                                    : 'bg-[#1e293b] hover:bg-slate-800 text-white cursor-pointer'
                                }`}
                              >
                                {isSynced ? (
                                  <>
                                    <CheckCircle2 className="h-3 w-3 text-[#166534] mr-0.5" />
                                    <span>Synced</span>
                                  </>
                                ) : (
                                  <>
                                    <Plus className="h-3 w-3 mr-0.5" />
                                    <span>Sync Cal</span>
                                  </>
                                )}
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                </div>

              </div>
            )}

          </div>
        )}

      </div>
    </div>
  );
}
