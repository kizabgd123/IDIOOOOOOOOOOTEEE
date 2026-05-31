/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { 
  Users, 
  Search, 
  UserPlus, 
  Check, 
  LogOut, 
  RefreshCw, 
  AlertCircle, 
  CheckCircle2, 
  Plus, 
  Phone, 
  Mail, 
  UserCheck,
  ShieldCheck,
  ArrowRight
} from 'lucide-react';
import { 
  googleSignIn, 
  logout, 
  initAuth 
} from '../lib/firebase';
import { User } from 'firebase/auth';

interface ContactsManagerProps {
  onSelectContact: (contact: { name: string; email: string; phone: string }) => void;
  currentBookingDetails?: { name: string; email: string; phone: string };
}

interface GoogleContact {
  resourceName: string;
  name: string;
  email: string;
  phone: string;
  photoUrl?: string;
}

export function ContactsManager({ onSelectContact, currentBookingDetails }: ContactsManagerProps) {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  
  // Contacts states
  const [contacts, setContacts] = useState<GoogleContact[]>([]);
  const [filteredContacts, setFilteredContacts] = useState<GoogleContact[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [loadingContacts, setLoadingContacts] = useState(false);
  
  // Create contact form states
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newContactName, setNewContactName] = useState('');
  const [newContactEmail, setNewContactEmail] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [creatingContact, setCreatingContact] = useState(false);

  // Status banners
  const [status, setStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Initialize Auth State Listener
  useEffect(() => {
    const unsubscribe = initAuth(
      (firebaseUser, token) => {
        setUser(firebaseUser);
        setAccessToken(token);
        setLoadingAuth(false);
        fetchContacts(token);
      },
      () => {
        setUser(null);
        setAccessToken(null);
        setLoadingAuth(false);
      }
    );
    return () => unsubscribe();
  }, []);

  // Autofill creation form with simulated details if available
  useEffect(() => {
    if (currentBookingDetails && showCreateForm) {
      setNewContactName(currentBookingDetails.name);
      setNewContactEmail(currentBookingDetails.email);
      setNewContactPhone(currentBookingDetails.phone);
    }
  }, [currentBookingDetails, showCreateForm]);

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
        showStatus('success', 'OAuth context created successfully. Granted Contacts access.');
        fetchContacts(result.accessToken);
      }
    } catch (err: any) {
      console.error(err);
      showStatus('error', err.message || 'Failed code challenge with Google auth.');
    } finally {
      setLoadingAuth(false);
    }
  };

  // Log out of context
  const handleLogOut = async () => {
    try {
      await logout();
      setUser(null);
      setAccessToken(null);
      setContacts([]);
      setFilteredContacts([]);
      showStatus('success', 'Logged out and cleared token cache.');
    } catch (err: any) {
      showStatus('error', 'Error signing out.');
    }
  };

  // Fetch connections from People API
  const fetchContacts = async (tokenToCheck?: string | null) => {
    const activeToken = tokenToCheck || accessToken;
    if (!activeToken) return;

    setLoadingContacts(true);
    try {
      const response = await fetch(
        'https://people.googleapis.com/v1/people/me/connections?pageSize=150&personFields=names,emailAddresses,phoneNumbers,photos',
        {
          headers: {
            'Authorization': `Bearer ${activeToken}`,
            'Accept': 'application/json'
          }
        }
      );

      if (!response.ok) {
        if (response.status === 401) {
          // Token expired or revoked
          handleLogOut();
          throw new Error('Access credentials expired. Please log in again.');
        }
        const errJson = await response.json();
        throw new Error(errJson?.error?.message || 'Failed retrieving People records.');
      }

      const data = await response.json();
      const connections = data.connections || [];
      
      const parsedContacts: GoogleContact[] = connections.map((person: any) => {
        const name = person.names?.[0]?.displayName || person.organizations?.[0]?.name || 'Unnamed Contact';
        const email = person.emailAddresses?.[0]?.value || '';
        const phone = person.phoneNumbers?.[0]?.value || '';
        const photoUrl = person.photos?.[0]?.url || '';
        return {
          resourceName: person.resourceName,
          name,
          email,
          phone,
          photoUrl
        };
      });

      // Filter contacts who have at least a Name
      setContacts(parsedContacts);
      setFilteredContacts(parsedContacts);
    } catch (err: any) {
      console.error(err);
      showStatus('error', err.message || 'Failed connecting to Google People server.');
    } finally {
      setLoadingContacts(false);
    }
  };

  // Search filter effect
  useEffect(() => {
    if (!searchTerm.trim()) {
      setFilteredContacts(contacts);
    } else {
      const term = searchTerm.toLowerCase();
      const matching = contacts.filter(
        c => 
          c.name.toLowerCase().includes(term) || 
          c.email.toLowerCase().includes(term) || 
          c.phone.toLowerCase().includes(term)
      );
      setFilteredContacts(matching);
    }
  }, [searchTerm, contacts]);

  // Create new contact in Google Directory
  const handleCreateContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) {
      showStatus('error', 'Must be authenticated to store contacts.');
      return;
    }

    if (!newContactName.trim()) {
      showStatus('error', 'Please provide a Contact Name.');
      return;
    }

    setCreatingContact(true);
    try {
      const parts = newContactName.trim().split(/\s+/);
      const givenName = parts[0] || '';
      const familyName = parts.slice(1).join(' ') || '';

      const bodyPayload = {
        names: [{ givenName, familyName }],
        emailAddresses: newContactEmail.trim() ? [{ value: newContactEmail.trim() }] : [],
        phoneNumbers: newContactPhone.trim() ? [{ value: newContactPhone.trim() }] : []
      };

      const response = await fetch(
        'https://people.googleapis.com/v1/people:createContact',
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(bodyPayload)
        }
      );

      if (!response.ok) {
        const errorDetails = await response.json();
        throw new Error(errorDetails?.error?.message || 'Server rejected contact creation.');
      }

      showStatus('success', `Created Google Contact "${newContactName}" successfully!`);
      
      // Reset state and reload connection sheet
      setNewContactName('');
      setNewContactEmail('');
      setNewContactPhone('');
      setShowCreateForm(false);
      fetchContacts();
    } catch (err: any) {
      console.error(err);
      showStatus('error', err.message || 'Error executing API transaction.');
    } finally {
      setCreatingContact(false);
    }
  };

  if (loadingAuth) {
    return (
      <div className="bg-white rounded-lg border border-slate-200 p-6 flex flex-col items-center justify-center h-[340px]">
        <RefreshCw className="h-6 w-6 text-slate-500 animate-spin mb-2" />
        <p className="text-xs text-slate-500 font-medium">Verifying authorization cache...</p>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-lg border border-slate-200 flex flex-col h-[500px] overflow-hidden">
      {/* Header Panel */}
      <div className="bg-[#0f172a] border-b border-slate-800 px-4 py-3 flex items-center justify-between text-white">
        <div className="flex items-center space-x-2.5">
          <Users className="h-4 w-4 text-slate-300" />
          <h3 className="font-semibold text-sm tracking-tight">Google Connections Engine</h3>
        </div>
        {user ? (
          <button 
            onClick={handleLogOut}
            className="flex items-center space-x-1.3 text-xs text-slate-300 hover:text-white bg-slate-800/60 hover:bg-slate-800 border border-slate-700 px-2 py-1 rounded transition-all"
            title={`Authorized as ${user.email}`}
          >
            <LogOut className="h-3 w-3" />
            <span className="font-medium text-[10px] hidden sm:inline">Flush Auth</span>
          </button>
        ) : (
          <span className="text-[10px] text-slate-400 font-mono tracking-wider">OFFLINE</span>
        )}
      </div>

      {/* Main Panel Content */}
      <div className="flex-1 flex flex-col min-h-0">
        
        {/* Status notification banner inside component layout */}
        {status && (
          <div className={`p-2.5 text-xs flex items-center space-x-2 border-b shrink-0 ${status.type === 'success' ? 'bg-[#dcfce7] border-[#bbf7d0] text-[#166534]' : 'bg-[#fee2e2] border-[#fecaca] text-[#991b1b]'}`}>
            {status.type === 'success' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
            <span className="font-medium leading-normal">{status.message}</span>
          </div>
        )}

        {!user ? (
          /* Sign-In Splash screen */
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="h-12 w-12 rounded-full bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-600">
              <Users className="h-6 w-6" />
            </div>
            <div className="space-y-1 max-w-sm">
              <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">Google Contact Verification</h4>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Unlock bidirectional contact management. Load contacts to autofill bookings or save customers into your Workspace Contacts.
              </p>
            </div>
            
            {/* Standard styled Sign in button conforming to workspace-integration guidelines */}
            <button 
              onClick={handleSignIn}
              className="px-4 py-2 bg-slate-900 text-white rounded hover:bg-slate-800 flex items-center space-x-2.5 transition-colors cursor-pointer text-xs font-semibold shadow-xs"
            >
              <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 24 24">
                <path d="M12.24 10.285V13.4h6.887c-.275 1.565-1.88 4.604-6.887 4.604-4.33 0-7.859-3.579-7.859-8s3.53-8 7.859-8c2.46 0 4.105 1.025 5.047 1.926l2.427-2.334C17.955 2.192 15.34 1 12.24 1 6.133 1 1.15 5.925 1.15 12s4.983 11 11.09 11c6.37 0 10.597-4.477 10.597-10.771 0-.726-.078-1.282-.175-1.944h-10.422z" />
              </svg>
              <span>Connect Google Contacts</span>
            </button>
          </div>
        ) : (
          /* Logged In Workspace Interface */
          <div className="flex-1 flex flex-col min-h-0 bg-slate-50/20">
            
            {/* Connected User Overview & Form Toggles */}
            <div className="p-3 bg-white border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
              <div className="flex items-center space-x-2">
                {user.photoURL ? (
                  <img src={user.photoURL} alt="Profile" className="h-6 w-6 rounded-full border border-slate-200" referrerPolicy="no-referrer" />
                ) : (
                  <div className="h-6 w-6 rounded-full bg-slate-200 flex items-center justify-center text-slate-600 text-[10px] font-bold">
                    {user.displayName?.[0] || 'U'}
                  </div>
                )}
                <div>
                  <div className="text-[10px] text-slate-400 font-mono">Connected Workspace</div>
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
                      : 'bg-[#1e293b] hover:bg-slate-800 text-white border border-transparent'
                  }`}
                >
                  {showCreateForm ? 'View All Contacts' : 'Add New Contact'}
                </button>
                <button 
                  onClick={() => fetchContacts()}
                  disabled={loadingContacts}
                  className="p-1.5 bg-white hover:bg-slate-50 text-slate-500 rounded border border-slate-200 transition-colors"
                  title="Synchronize contacts"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingContacts ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* Sub-Panel A: Add New Contact Form */}
            {showCreateForm ? (
              <form onSubmit={handleCreateContact} className="p-4 bg-white flex-1 overflow-y-auto space-y-4">
                <div className="pb-2 border-b border-slate-100">
                  <h4 className="text-xs font-bold text-slate-900 flex items-center">
                    <UserPlus className="h-3.5 w-3.5 mr-1.5 text-slate-600" />
                    Save Connection in Google Contacts
                  </h4>
                  <p className="text-[10px] text-slate-400 mt-1 leading-normal">
                    This writes directly into your personal Google Contacts Directory under the specified details.
                  </p>
                </div>

                <div className="space-y-3.5">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                      Full Name
                    </label>
                    <input 
                      type="text"
                      required
                      value={newContactName}
                      onChange={e => setNewContactName(e.target.value)}
                      placeholder="e.g. Alex Carter"
                      className="w-full bg-slate-50 text-xs border border-slate-200 rounded px-3 py-2 outline-none focus:bg-white focus:border-slate-800 transition-all font-sans"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                        Email Address
                      </label>
                      <input 
                        type="email"
                        value={newContactEmail}
                        onChange={e => setNewContactEmail(e.target.value)}
                        placeholder="e.g. alex.carter@example.com"
                        className="w-full bg-slate-50 text-xs border border-slate-200 rounded px-3 py-2 outline-none focus:bg-white focus:border-slate-800 transition-all font-sans"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                        Telephone Number
                      </label>
                      <input 
                        type="text"
                        value={newContactPhone}
                        onChange={e => setNewContactPhone(e.target.value)}
                        placeholder="e.g. +1 (555) 0192"
                        className="w-full bg-slate-50 text-xs border border-slate-200 rounded px-3 py-2 outline-none focus:bg-white focus:border-slate-800 transition-all font-sans"
                      />
                    </div>
                  </div>

                  {/* Context Auto-Fill Suggester helper from form state */}
                  {currentBookingDetails && (
                    <div 
                      type="button"
                      onClick={() => {
                        setNewContactName(currentBookingDetails.name);
                        setNewContactEmail(currentBookingDetails.email);
                        setNewContactPhone(currentBookingDetails.phone);
                        showStatus('success', 'Form fields populated with current reservation target.');
                      }}
                      className="p-2.5 bg-slate-50 border border-slate-200 rounded text-[11px] text-slate-600 flex items-center justify-between cursor-pointer hover:bg-slate-100 transition-transform"
                    >
                      <span className="font-semibold flex items-center">
                        <UserCheck className="h-3.5 w-3.5 mr-1 text-slate-500" />
                        Autofill from active booking details
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                    </div>
                  )}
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
                    disabled={creatingContact}
                    className="px-4 py-1.5 text-xs bg-[#1e293b] hover:bg-slate-800 text-white font-medium rounded transition-all disabled:opacity-50"
                  >
                    {creatingContact ? 'Creating Contact...' : 'Save Contact'}
                  </button>
                </div>
              </form>
            ) : (
              /* Sub-Panel B: Search, Browse and Autofill existing contacts */
              <div className="flex-1 flex flex-col min-h-0 bg-white">
                
                {/* Search Bar section */}
                <div className="p-3 bg-slate-50/50 border-b border-slate-200 flex items-center shrink-0">
                  <div className="relative w-full">
                    <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                    <input 
                      type="text"
                      placeholder="Search Google Contacts..."
                      value={searchTerm}
                      onChange={e => setSearchTerm(e.target.value)}
                      className="w-full pl-9 pr-4 py-2 bg-white text-xs border border-slate-200 rounded outline-none focus:border-slate-800 transition-colors font-sans"
                    />
                  </div>
                </div>

                {/* Contacts Sheet */}
                <div className="flex-1 overflow-y-auto p-2 space-y-1 bg-white">
                  {loadingContacts ? (
                    <div className="flex flex-col items-center justify-center py-16">
                      <RefreshCw className="h-5 w-5 text-slate-500 animate-spin mb-1.5" />
                      <p className="text-[11px] text-slate-400 font-medium">Downloading contact connections...</p>
                    </div>
                  ) : filteredContacts.length === 0 ? (
                    <div className="text-center text-slate-400 py-16">
                      <Users className="h-6 w-6 mx-auto text-slate-200 mb-2" />
                      {searchTerm ? (
                        <p className="text-xs">No matching contacts found.</p>
                      ) : (
                        <div className="space-y-1">
                          <p className="text-xs font-semibold text-slate-600">No Google Contacts loaded.</p>
                          <p className="text-[11px] max-w-xs mx-auto">There are no connection records associated with this Google Account or contacts are empty.</p>
                        </div>
                      )}
                    </div>
                  ) : (
                    filteredContacts.map(contact => (
                      <div 
                        key={contact.resourceName}
                        className="p-2 border border-slate-100 rounded hover:border-slate-300 hover:bg-slate-50/50 transition-all flex items-center justify-between text-xs"
                      >
                        <div className="flex items-center space-x-3 truncate">
                          {contact.photoUrl ? (
                            <img src={contact.photoUrl} alt="" className="h-7 w-7 rounded-full border border-slate-100 shrink-0 object-cover" referrerPolicy="no-referrer" />
                          ) : (
                            <div className="h-7 w-7 rounded-full bg-slate-100 flex items-center justify-center font-bold text-slate-500 text-[10px] shrink-0 uppercase border border-slate-200">
                              {contact.name[0] || '?'}
                            </div>
                          )}
                          <div className="truncate pr-2">
                            <h5 className="font-bold text-slate-900 leading-snug truncate">{contact.name}</h5>
                            <div className="text-[10px] text-slate-400 flex items-center space-x-2 truncate">
                              {contact.email && (
                                <span className="flex items-center truncate">
                                  <Mail className="h-2.5 w-2.5 mr-0.5" />
                                  <span className="truncate">{contact.email}</span>
                                </span>
                              )}
                              {contact.phone && (
                                <span className="flex items-center shrink-0">
                                  <Phone className="h-2.5 w-2.5 mr-0.5" />
                                  <span>{contact.phone}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <button
                          onClick={() => {
                            onSelectContact({
                              name: contact.name,
                              email: contact.email,
                              phone: contact.phone
                            });
                            showStatus('success', `Populated simulated booking with "${contact.name}".`);
                          }}
                          className="bg-[#1e293b] hover:bg-slate-800 text-white font-medium text-[10px] px-2.5 py-1.5 rounded transition-colors shrink-0 cursor-pointer flex items-center space-x-1"
                        >
                          <Check className="h-3 w-3 mr-0.5" />
                          <span>Autofill</span>
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

          </div>
        )}

      </div>
    </div>
  );
}
