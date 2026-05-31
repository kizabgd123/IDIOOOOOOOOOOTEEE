/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { StripeLogEntry } from '../../server/stripe_psp';
import { CreditCard, ArrowRight, CheckCircle2, AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react';

interface StripeDashboardProps {
  logs: StripeLogEntry[];
  onRefresh: () => void;
}

export function StripeDashboard({ logs, onRefresh }: StripeDashboardProps) {
  const [expandedLogId, setExpandedLogId] = React.useState<string | null>(null);

  const toggleExpand = (id: string) => {
    setExpandedLogId(expandedLogId === id ? null : id);
  };

  const getStatusIcon = (status: StripeLogEntry['status']) => {
    switch (status) {
      case 'SUCCESS':
        return <CheckCircle2 className="h-4 w-4 text-emerald-500" />;
      case 'REQUIRES_ACTION':
        return <AlertTriangle className="h-4 w-4 text-amber-500" />;
      case 'FAILED':
        return <AlertTriangle className="h-4 w-4 text-red-500" />;
    }
  };

  return (
    <div className="bg-slate-900 text-slate-100 rounded-lg border border-slate-800 overflow-hidden flex flex-col h-[500px]">
      <div className="bg-[#0f172a] border-b border-slate-800 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <CreditCard className="h-4 w-4 text-slate-350" />
          <h3 className="font-semibold text-slate-100 text-sm tracking-tight">Stripe PSP Terminal</h3>
        </div>
        <div className="flex items-center space-x-2">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
          <span className="text-[10px] text-slate-400 font-mono tracking-wider">SANDBOX GATEWAY ACTIVE</span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 font-mono text-xs space-y-2">
        <div className="bg-[#0f172a] p-3 rounded border border-slate-800 text-slate-300 leading-relaxed text-[11px] mb-2.5">
          <div className="text-slate-200 font-bold mb-1 tracking-wider uppercase text-[10px]">Stripe API Integration Flows</div>
          <div>Pre-authorizes hold charges with <code>capture_method: manual</code> on list item selection, locks space in Redis/mem, then calls <code>/v1/payment_intents/:id/capture</code> inside the postgres write loop. Ensures SCA 3D-Secure triggers if email includes <span className="text-amber-400">'3ds'</span>.</div>
        </div>

        {logs.length === 0 ? (
          <div className="text-center text-slate-500 py-16">
            <CreditCard className="h-8 w-8 mx-auto text-slate-600 mb-2" />
            <p>No card payments processed or logged yet.</p>
          </div>
        ) : (
          logs.map((log) => {
            const isExpanded = expandedLogId === log.id;
            return (
              <div key={log.id} className="border border-slate-800 rounded-lg overflow-hidden bg-slate-950/40">
                <div
                  onClick={() => toggleExpand(log.id)}
                  className="flex items-center justify-between p-3 cursor-pointer hover:bg-slate-850/80 transition-colors"
                >
                  <div className="flex items-center space-x-2.5">
                    {isExpanded ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />}
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${log.method === 'POST' ? 'bg-[#1e293b] text-slate-200 border border-slate-700' : 'bg-slate-800 text-slate-300 border border-slate-700'}`}>
                      {log.method}
                    </span>
                    <span className="text-slate-300 font-semibold">{log.apiEndpoint}</span>
                  </div>
                  <div className="flex items-center space-x-3">
                    <span className="text-[10px] text-slate-500">{new Date(log.timestamp).toLocaleTimeString()}</span>
                    {getStatusIcon(log.status)}
                  </div>
                </div>

                {isExpanded && (
                  <div className="p-3 bg-[#0f172a] border-t border-slate-800 space-y-3 text-[11px]">
                    <div>
                      <div className="text-[10px] text-slate-400 font-bold uppercase mb-1 flex items-center">
                        Request Payload <ArrowRight className="h-3 w-3 mx-1 text-slate-550" />
                      </div>
                      <pre className="bg-[#020617] p-2.5 rounded border border-slate-900 max-h-36 overflow-y-auto text-emerald-400">
                        {JSON.stringify(log.requestBody, null, 2)}
                      </pre>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 font-bold uppercase mb-1 flex items-center">
                        Response Payload <ArrowRight className="h-3 w-3 mx-1 text-slate-550" />
                      </div>
                      <pre className="bg-[#020617] p-2.5 rounded border border-slate-900 max-h-48 overflow-y-auto text-slate-300">
                        {JSON.stringify(log.responseBody, null, 2)}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
