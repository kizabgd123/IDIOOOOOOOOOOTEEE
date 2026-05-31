/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { PostgresQueryLog, LogEntry } from '../types';
import { Database, Terminal, Clock, RefreshCw } from 'lucide-react';

interface LogsViewerProps {
  queryLogs: PostgresQueryLog[];
  systemLogs: LogEntry[];
  onRefresh: () => void;
}

export function LogsViewer({ queryLogs, systemLogs, onRefresh }: LogsViewerProps) {
  const [activeTab, setActiveTab] = React.useState<'sql' | 'system'>('system');

  const getServiceBadgeClass = (service: LogEntry['service']) => {
    switch (service) {
      case 'GOOG_RESERVE_API': return 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300';
      case 'BOOKING_SERVICE': return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300';
      case 'REDIS_LOCKER': return 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300';
      case 'POSTGRES_DB': return 'bg-slate-100 text-slate-800 dark:bg-slate-900/40 dark:text-slate-300';
      case 'STRIPE_PSP': return 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300';
      case 'NOTIFICATION_SERVICE': return 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300';
      case 'QUEUE_BULLMQ': return 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300';
      default: return 'bg-gray-100 text-gray-800';
    }
  };

  const getLevelClass = (level: LogEntry['level']) => {
    switch (level) {
      case 'INFO': return 'text-slate-500';
      case 'SUCCESS': return 'text-emerald-600 font-semibold';
      case 'WARN': return 'text-amber-600 font-semibold';
      case 'ERROR': return 'text-red-600 font-semibold';
      default: return 'text-gray-500';
    }
  };

  return (
    <div className="bg-white rounded-lg border border-slate-200 overflow-hidden flex flex-col h-[500px]">
      <div className="bg-slate-55 border-b border-slate-200 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <Database className="h-4 w-4 text-slate-700" />
          <h3 className="font-semibold text-slate-900 text-sm tracking-tight">System Logs & DB Schema</h3>
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={() => setActiveTab('system')}
            className={`px-3 py-1 text-xs font-medium rounded transition-colors ${activeTab === 'system' ? 'bg-[#1e293b] text-white' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            System Rails
          </button>
          <button
            onClick={() => setActiveTab('sql')}
            className={`px-3 py-1 text-xs font-medium rounded transition-colors ${activeTab === 'sql' ? 'bg-[#1e293b] text-white' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            SQL Query Analyzer
          </button>
          <button onClick={onRefresh} className="p-1 text-slate-500 hover:text-slate-800 transition-colors" title="Refresh Log data">
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 font-mono text-xs">
        {activeTab === 'system' ? (
          <div className="space-y-2">
            {systemLogs.length === 0 ? (
              <div className="text-center text-slate-400 py-10">No system transaction logs recorded yet.</div>
            ) : (
              systemLogs.map((log) => (
                <div key={log.id} className="p-2.5 rounded border border-slate-100 bg-slate-50/50 hover:bg-slate-50 transition-all">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold tracking-wide ${getServiceBadgeClass(log.service)}`}>
                      {log.service}
                    </span>
                    <span className="text-[10px] text-slate-400 flex items-center font-sans">
                      <Clock className="h-3 w-3 mr-1" />
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="text-slate-800 leading-relaxed font-sans">
                    <span className={`${getLevelClass(log.level)} mr-1 font-mono text-[10px]`}>[{log.level}]</span>
                    {log.message}
                  </div>
                  {log.details && (
                    <div className="mt-1 p-1.5 bg-white border border-slate-200 text-slate-500 rounded text-[11px] break-all max-h-24 overflow-y-auto">
                      {log.details}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded text-slate-700 text-[11px] mb-2 leading-relaxed font-sans">
              <span className="font-semibold text-slate-900 flex items-center mb-1">
                <Terminal className="h-3.5 w-3.5 mr-1 text-slate-600" /> PostgreSQL Booking Schema Configured:
              </span>
              <code className="block bg-white p-2 rounded border border-slate-100 mt-1.5 font-mono text-[10px] text-slate-600 leading-normal overflow-x-auto">
                bookings (id VARCHAR(255), slot_id VARCHAR(255), status VARCHAR(50), customer_name VARCHAR(255), customer_email VARCHAR(255), payment_intent_id VARCHAR(255), payment_sca_authenticated BOOLEAN, payment_captured BOOLEAN)
              </code>
            </div>

            {queryLogs.length === 0 ? (
              <div className="text-center text-slate-400 py-10">No SQL queries analyzed yet.</div>
            ) : (
              queryLogs.map((q) => (
                <div key={q.id} className="p-2.5 rounded bg-[#1e293b] text-slate-200 border border-slate-800 transition-colors">
                  <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1.5 pl-0.5">
                    <span className="text-slate-300 font-bold uppercase tracking-wider">SQL TRANSACTION</span>
                    <span>{q.durationMs}ms | Affected: {q.affectedRows}</span>
                  </div>
                  <div className="text-emerald-400 font-semibold break-words font-mono">
                    {q.query}
                  </div>
                  {q.params && (
                    <div className="mt-1.5 text-[10px] text-slate-400 bg-slate-900 p-1.5 rounded border border-slate-800 break-all font-mono">
                      <span className="text-amber-400 font-semibold">Parameters:</span> {q.params}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
