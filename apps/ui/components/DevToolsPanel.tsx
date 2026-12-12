'use client';
import {useState} from 'react';
import DesktopPermissions from './DesktopPermissions';

interface DevToolsProps {
  toolList: Array<{name: string; risk: string; description: string}>;
  policies: Array<{name: string; risk: string; minimum: string}>;
  onSetPolicy?: (name: string, risk: string) => Promise<any>;
  native?: {
    propose: (name: string, args: unknown) => Promise<any>;
    decide: (id: string, approved: boolean) => Promise<any>;
  };
}

export default function DevToolsPanel({
  toolList,
  policies,
  onSetPolicy,
  native
}: DevToolsProps) {
  const [toolName, setToolName] = useState(toolList[0]?.name || 'open_app');
  const [toolArgs, setToolArgs] = useState('{"name": "notepad"}');
  const [toolResult, setToolResult] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleExecuteTool() {
    if (!native) {
      setToolResult(JSON.stringify({error: 'Native bridge unavailable in browser mode'}, null, 2));
      return;
    }
    setBusy(true);
    setToolResult('Executing...');
    try {
      let argsObj = {};
      try {
        argsObj = JSON.parse(toolArgs);
      } catch (err: any) {
        throw new Error('Invalid JSON in arguments: ' + err.message);
      }

      const proposal = await native.propose(toolName, argsObj);
      if (proposal.status === 'ok' && proposal.result !== undefined) {
        setToolResult(JSON.stringify(proposal.result, null, 2));
      } else if (proposal.requiresConfirmation && proposal.id) {
        const approved = confirm(`Tool "${toolName}" requires confirmation:\n${JSON.stringify(proposal.preview, null, 2)}\n\nApprove execution?`);
        const decision = await native.decide(proposal.id, approved);
        setToolResult(JSON.stringify(decision, null, 2));
      } else {
        setToolResult(JSON.stringify(proposal, null, 2));
      }
    } catch (e: any) {
      setToolResult(JSON.stringify({error: e?.message || String(e)}, null, 2));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="glass rounded-xl p-5 space-y-5">
      <div>
        <h2 className="text-cyan-300 text-xl font-bold tracking-wide">WINDOWS RUNTIME TOOL INSPECTOR</h2>
        <p className="text-xs text-cyan-400/80">Execute native Win32 tools, inspect process states, and test security permissions.</p>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="space-y-3">
          <label className="block text-xs font-semibold text-cyan-300">Tool Selection</label>
          <select
            className="input w-full text-xs"
            value={toolName}
            onChange={e => {
              const name = e.target.value;
              setToolName(name);
              if (name === 'window_control') setToolArgs('{"name": "Chrome", "action": "maximize"}');
              else if (name === 'open_app') setToolArgs('{"name": "notepad"}');
              else if (name === 'media_control') setToolArgs('{"action": "play_pause"}');
              else if (name === 'mic_mute') setToolArgs('{"mute": true}');
              else if (name === 'browser_open') setToolArgs('{"url": "https://google.com"}');
              else if (name === 'ui_read_window_text') setToolArgs('{"name": "Notepad"}');
              else setToolArgs('{}');
            }}
          >
            {toolList.map(t => (
              <option key={t.name} value={t.name}>
                {t.name} [{t.risk}] — {t.description.slice(0, 45)}
              </option>
            ))}
          </select>

          <label className="block text-xs font-semibold text-cyan-300">Tool Arguments (JSON)</label>
          <textarea
            className="input w-full text-xs font-mono"
            value={toolArgs}
            onChange={e => setToolArgs(e.target.value)}
            rows={4}
          />

          <button
            className="btn text-xs bg-cyan-900 border-cyan-500 font-bold"
            disabled={busy}
            onClick={() => void handleExecuteTool()}
          >
            {busy ? 'Executing...' : '⚡ Execute Native Tool'}
          </button>
        </div>

        <div className="space-y-3">
          <label className="block text-xs font-semibold text-cyan-300">Execution Output (Real OS Verification)</label>
          <pre className="p-3 bg-black/60 border border-cyan-900 rounded-lg text-xs font-mono text-cyan-300 min-h-[140px] max-h-64 overflow-auto">
            {toolResult || '// Awaiting tool execution...'}
          </pre>
        </div>
      </div>

      <div className="border-t border-cyan-900/60 pt-4 space-y-3">
        <h3 className="text-cyan-300 font-bold text-sm">SECURITY POLICIES & PERMISSIONS</h3>
        <DesktopPermissions />
      </div>
    </div>
  );
}
