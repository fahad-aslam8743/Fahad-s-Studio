'use client';
import {useState} from 'react';
import DiagnosticsPanel from './DiagnosticsPanel';
import DesktopPermissions from './DesktopPermissions';

interface SettingsPanelProps {
  apiUrl: string;
  setApiUrl: (url: string) => void;
  token: string;
  setToken: (token: string) => void;
  memories: Array<{id: string; fact: string}>;
  fact: string;
  setFact: (fact: string) => void;
  reloadMemories: () => void;
  request: (url: string, init?: RequestInit) => Promise<any>;
  native?: {
    saveSettings?: (apiUrl: string, token: string) => Promise<{status: string}>;
    desktopDiagnostics?: () => Promise<any>;
    exportDiagnosticsBundle?: () => Promise<{success: boolean; filePath: string; error?: string; bundle?: any}>;
  };
  onOpenSetupWizard?: () => void;
  setError: (err: string) => void;
}

export default function SettingsPanel({
  apiUrl,
  setApiUrl,
  token,
  setToken,
  memories,
  fact,
  setFact,
  reloadMemories,
  request,
  native,
  onOpenSetupWizard,
  setError
}: SettingsPanelProps) {
  const [saveStatus, setSaveStatus] = useState('');
  const isLocalWorker = apiUrl.includes('127.0.0.1') || apiUrl.includes('localhost');

  async function handleSaveCredentials() {
    setSaveStatus('Saving...');
    try {
      if (native?.saveSettings) {
        await native.saveSettings(apiUrl, token);
        setSaveStatus('✓ Credentials saved to Windows DPAPI credential store');
        setTimeout(() => setSaveStatus(''), 4000);
      } else {
        localStorage.setItem('jarvis_api_url', apiUrl);
        if (token.trim()) sessionStorage.setItem('jarvis_token', token);
        else sessionStorage.removeItem('jarvis_token');
        setSaveStatus('✓ Saved for this browser session');
        setTimeout(() => setSaveStatus(''), 4000);
      }
    } catch (e: any) {
      setError(String(e));
      setSaveStatus('Failed to save');
    }
  }

  async function handleAddMemory() {
    if (!fact.trim()) return;
    try {
      await request('/memories', {
        method: 'POST',
        body: JSON.stringify({fact: fact.trim(), importance: 3})
      });
      setFact('');
      reloadMemories();
    } catch (e: any) {
      setError('Memory creation error: ' + (e?.message || e));
    }
  }

  async function handleDeleteMemory(id: string) {
    try {
      await request('/memories/' + id, {method: 'DELETE'});
      reloadMemories();
    } catch (e: any) {
      setError('Memory deletion error: ' + (e?.message || e));
    }
  }

  return (
    <div className="glass rounded-xl p-5 space-y-5">
      <h2 className="text-cyan-300 text-xl font-bold tracking-wide">SYSTEM SETTINGS, CREDENTIALS & MEMORY</h2>

      {/* Target Backend Selector */}
      <div className="p-3.5 bg-cyan-950/40 border border-cyan-800 rounded-lg space-y-2">
        <span className="text-xs text-cyan-400 font-semibold uppercase tracking-wider">Active Target Backend</span>
        <div className="flex gap-2">
          {native && (
            <button
              type="button"
              className={`btn text-xs ${isLocalWorker ? 'border-emerald-500 text-emerald-300 bg-emerald-950/40' : ''}`}
              onClick={() => setApiUrl('http://127.0.0.1:8787')}
            >
              Local Worker (127.0.0.1:8787)
            </button>
          )}
          <button
            type="button"
            className={`btn text-xs ${!isLocalWorker ? 'border-cyan-500 text-cyan-300 bg-cyan-950/40' : ''}`}
            onClick={() => setApiUrl('https://fahad-s-studio.notxfahad.workers.dev')}
          >
            Production Cloud Worker
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <label className="block text-xs font-semibold text-cyan-300">
          Backend API URL
          <input
            className="input block w-full mt-1 font-mono text-xs"
            value={apiUrl}
            onChange={e => setApiUrl(e.target.value)}
            readOnly={!native}
            placeholder={native ? "http://127.0.0.1:8787" : "Cloud Worker is fixed in browser test mode"}
          />
        </label>
        <label className="block text-xs font-semibold text-cyan-300">
          {native ? 'API Access Token (Windows Encrypted)' : 'API Access Token (this browser session)'}
          <input
            type="password"
            className="input block w-full mt-1 font-mono text-xs"
            value={token}
            onChange={e => setToken(e.target.value)}
            placeholder="Enter backend APP_TOKEN"
          />
        </label>
      </div>

      <div className="flex items-center gap-3">
        <button
          className="btn text-xs bg-cyan-900 border-cyan-500 text-white font-bold"
          onClick={() => void handleSaveCredentials()}
        >
          {native ? 'Save to Windows Credentials' : 'Save browser settings'}
        </button>
        {saveStatus && <span className="text-xs text-emerald-400 font-mono">{saveStatus}</span>}
        {!native && token && (
          <button
            type="button"
            className="btn text-xs border-red-800 text-red-300"
            onClick={() => {
              try { sessionStorage.removeItem('jarvis_token'); } catch {}
              setToken('');
              setSaveStatus('Browser token cleared');
            }}
          >
            Forget browser token
          </button>
        )}
      </div>

      {native && <DesktopPermissions />}
      <DiagnosticsPanel request={request} native={native} />

      {native && (
        <>
      {/* Long-Term Memory Section */}
      <div className="space-y-3 border-t border-cyan-900 pt-4">
        <h3 className="text-cyan-300 font-bold text-sm uppercase">Long-Term Memory Storage (pgvector)</h3>
        <p className="text-xs text-gray-400">Stores permanent context and user facts across sessions.</p>
        <div className="flex gap-2">
          <input
            className="input flex-1 text-xs"
            value={fact}
            onChange={e => setFact(e.target.value)}
            placeholder="Store a persistent fact about you..."
            onKeyDown={e => {
              if (e.key === 'Enter') void handleAddMemory();
            }}
          />
          <button className="btn text-xs bg-cyan-800 text-cyan-200" onClick={() => void handleAddMemory()}>
            Remember Fact
          </button>
        </div>

        <ul className="space-y-1.5 text-xs max-h-56 overflow-auto">
          {memories.length === 0 ? (
            <li className="text-gray-500 italic p-2 border border-dashed border-gray-800 rounded">
              No memories stored yet. Add facts above to persist context.
            </li>
          ) : (
            memories.map(m => (
              <li key={m.id} className="flex justify-between items-center bg-cyan-950/20 border border-cyan-900/40 p-2.5 rounded">
                <span>{m.fact}</span>
                <button
                  className="text-red-400 hover:text-red-300 ml-2 font-bold px-1.5"
                  onClick={() => void handleDeleteMemory(m.id)}
                >
                  ✕
                </button>
              </li>
            ))
          )}
        </ul>
      </div>

      {/* Diagnostics Bundle Export for Bug Reports */}
      <div className="space-y-3 border-t border-cyan-900 pt-4">
        <h3 className="text-cyan-300 font-bold text-sm uppercase font-mono">Bug Report &amp; Diagnostics Bundle</h3>
        <p className="text-xs text-cyan-400/80">
          Export a complete, sanitized diagnostics snapshot (OS, CPU, GPU, memory, subsystem status, and redacted recent error logs) to your Downloads folder for troubleshooting.
        </p>
        <div className="flex gap-2 flex-wrap">
          <button
            className="btn text-xs bg-cyan-900 border-cyan-500 text-cyan-200"
            onClick={async () => {
              try {
                if (native?.exportDiagnosticsBundle) {
                  const res = await native.exportDiagnosticsBundle();
                  if (res.success) {
                    alert(`Diagnostics bundle exported successfully to:\n${res.filePath}`);
                  } else {
                    alert(`Failed to export diagnostics: ${res.error || 'Unknown error'}`);
                  }
                } else {
                  alert('Diagnostics export is available in Windows desktop Electron mode.');
                }
              } catch (err: any) {
                setError(String(err?.message || err));
              }
            }}
          >
            📦 Export Diagnostics Bundle (.json)
          </button>
          {onOpenSetupWizard && (
            <button
              className="btn text-xs bg-cyan-950 border-cyan-700 text-cyan-300"
              onClick={onOpenSetupWizard}
            >
              🛠️ Re-run Setup Wizard
            </button>
          )}
        </div>
      </div>

        </>
      )}
    </div>
  );
}
