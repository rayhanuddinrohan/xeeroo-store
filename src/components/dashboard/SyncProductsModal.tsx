/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { useStore } from '../../context/StoreContext';
import {
  fetchBusinessKoroServerStatus,
  triggerBusinessKoroStockSync,
} from '../../services/productImportService';
import {
  X,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Layers,
  ArrowRight,
  ShieldCheck,
  ShieldAlert,
  Activity,
} from 'lucide-react';

interface SyncProductsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SyncProductsModal: React.FC<SyncProductsModalProps> = ({ isOpen, onClose }) => {
  const { categories, syncBusinessKoroProducts, setDashboardTab, addToast } = useStore();

  const [serverConfigured, setServerConfigured] = useState<boolean | null>(null);
  const [targetCategory, setTargetCategory] = useState<string>(categories[0]?.id || 'cat-audio');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isStockSyncing, setIsStockSyncing] = useState(false);
  const [progress, setProgress] = useState<{ synced: number; total: number } | null>(null);
  const [syncResult, setSyncResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let mounted = true;
    fetchBusinessKoroServerStatus().then((status) => {
      if (mounted) setServerConfigured(status.configured);
    });
    return () => {
      mounted = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const busy = isSyncing || isStockSyncing;

  const handleStockOnlySync = async () => {
    setIsStockSyncing(true);
    setProgress(null);
    setSyncResult(null);
    try {
      const res = await triggerBusinessKoroStockSync();
      const summary = `Matched ${res.matchedCount} products • Updated ${res.updatedCount} (Out of stock: ${res.outOfStockCount}, Restocked: ${res.restockedCount}, Unchanged: ${res.unchangedCount}).`;
      setSyncResult({ success: true, message: summary });
      addToast(`Stock synced: ${res.updatedCount} updated out of ${res.matchedCount} matched.`, 'success');
    } catch (err: any) {
      const msg = err.message || 'Stock sync failed.';
      setSyncResult({ success: false, message: msg });
      addToast(msg, 'error');
    } finally {
      setIsStockSyncing(false);
    }
  };

  const handleFullImportSync = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSyncing(true);
    setProgress(null);
    setSyncResult(null);

    try {
      const res = await syncBusinessKoroProducts(undefined, targetCategory, (synced, total) => {
        setProgress({ synced, total });
      });
      setSyncResult({ success: res.success, message: res.message });
    } catch (err: any) {
      setSyncResult({
        success: false,
        message: err.message || 'Sync failed. Please verify BUSINESSKORO_API_KEY in server secrets.',
      });
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
      <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-gray-200 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
            </div>
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                <span>BusinessKoro API Sync</span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-600 text-white font-mono font-bold">
                  Server Proxy
                </span>
              </h3>
              <p className="text-[11px] text-slate-300">
                Matching stock updates & safe catalog import
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={busy}
            className="text-slate-400 hover:text-white p-1 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 space-y-4 overflow-y-auto">
          {/* Server Secret Status */}
          <div
            className={`rounded-xl p-3.5 border flex items-start gap-2.5 text-xs ${
              serverConfigured
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            {serverConfigured ? (
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            )}
            <div className="space-y-0.5">
              <div className="font-bold">
                {serverConfigured === null
                  ? 'Checking server connection...'
                  : serverConfigured
                  ? 'Server API Key Connected (BUSINESSKORO_API_KEY)'
                  : 'Server Secret Missing: BUSINESSKORO_API_KEY'}
              </div>
              <p className="text-[11px] opacity-90">
                {serverConfigured
                  ? 'Requests run securely through the server proxy. API credentials never reach the browser.'
                  : 'Set BUSINESSKORO_API_KEY in AI Studio Secrets so product import and automatic stock sync can authenticate securely.'}
              </p>
            </div>
          </div>

          {/* Quick Stock-Only Sync */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Sync Matching Stock Only (Recommended)</span>
                </h4>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Matches existing products by ID, SKU, or exact title and updates only stock status without changing your prices, images, or descriptions.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleStockOnlySync}
              disabled={busy || serverConfigured === false}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isStockSyncing ? 'animate-spin' : ''}`} />
              <span>{isStockSyncing ? 'Syncing Matching Stock...' : 'Sync Matching Stock Now'}</span>
            </button>
          </div>

          {/* Catalog Import Form */}
          <form onSubmit={handleFullImportSync} className="space-y-4 pt-2 border-t border-gray-100">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-blue-500" />
                <span>Category for Newly Imported Products:</span>
              </label>
              <select
                value={targetCategory}
                onChange={(e) => setTargetCategory(e.target.value)}
                className="w-full px-3.5 py-2 text-xs bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none text-gray-800"
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-gray-500 mt-1">
                Existing matching products keep their custom category, price, images, and descriptions — only stock is refreshed.
              </p>
            </div>

            {progress && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-bold text-emerald-800">
                  <span>Syncing catalog to Firestore...</span>
                  <span>
                    {progress.synced} / {progress.total}
                  </span>
                </div>
                <div className="w-full bg-emerald-200 rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-emerald-600 h-2 transition-all duration-200"
                    style={{ width: `${(progress.synced / progress.total) * 100}%` }}
                  />
                </div>
              </div>
            )}

            {syncResult && (
              <div
                className={`p-3.5 rounded-xl border flex items-start gap-2.5 text-xs ${
                  syncResult.success
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {syncResult.success ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-bold">
                    {syncResult.success ? 'Sync Completed' : 'Sync Notice'}
                  </div>
                  <div className="text-[11px] mt-0.5">{syncResult.message}</div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  setDashboardTab('importer');
                }}
                className="text-xs text-blue-600 hover:text-blue-800 font-bold flex items-center gap-1 cursor-pointer"
              >
                <span>Open Importer & Auto-Sync</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={busy}
                  className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  {syncResult?.success ? 'Done' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={busy || serverConfigured === false}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>{isSyncing ? 'Importing...' : 'Import New & Sync'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
