'use client';
import {useEffect, useState} from 'react';

type Check = {name: string; result: 'pass' | 'warning' | 'fail'; detail: string};
type Native = {
  desktopDiagnostics?: () => Promise<{
    platform: string;
    packaged: boolean;
    uiPresent: boolean;
    encryptedStorage: boolean;
    browserAvailable: boolean;
    ffmpegAvailable: boolean;
  }>;
};

export default function DiagnosticsPanel({
  request,
  native
}: {
  request: (route: string, init?: RequestInit) => Promise<any>;
  native?: Native;
}) {
  const [checks, setChecks] = useState<Check[]>([]);
  const [loading, setLoading] = useState(false);
  const [ran, setRan] = useState(false);

  async function run() {
    if (loading) return;
    setLoading(true);
    const next: Check[] = [];
    const add = (name: string, pass: boolean, detail: string, required = true) =>
      next.push({name, result: pass ? 'pass' : required ? 'fail' : 'warning', detail});

    try {
      if (native?.desktopDiagnostics) {
        const d = await native.desktopDiagnostics();
        add(
          'Windows desktop package',
          d.packaged && d.uiPresent,
          d.packaged ? (d.uiPresent ? 'Installer and bundled interface detected.' : 'The bundled UI is missing.') : 'Development mode; client installer not in use.'
        );
        add('Credential protection', d.encryptedStorage, d.encryptedStorage ? 'OS-backed secure storage is available.' : 'Windows DPAPI/secure storage unavailable.');
        add('Chrome or Edge', d.browserAvailable, d.browserAvailable ? 'Supported browser detected for WhatsApp Web.' : 'Install Microsoft Edge or Google Chrome for WhatsApp.', false);
        add('Local video editor', d.ffmpegAvailable, d.ffmpegAvailable ? 'FFmpeg executable is available.' : 'Install FFmpeg using the Video Studio approval flow.', false);
      } else {
        add('Desktop bridge', false, 'Browser preview mode: Windows desktop bridge checks are intentionally unavailable here.', false);
      }
    } catch (e) {
      add('Local device checks', false, String(e));
    }

    try {
      const health = await request('/health');
      add('Worker backend network', Boolean(health && typeof health === 'object'), 'Backend health endpoint responded.');
      const authorized = await request('/personas');
      add('Backend authentication and services', Boolean(authorized), 'Authorized backend API request succeeded.');
    } catch (e) {
      add('Backend / authentication', false, 'Live backend unavailable or access token is missing. Check settings and backend configuration. ' + String(e).slice(0, 130));
    }

    setChecks(next);
    setRan(true);
    setLoading(false);
  }

  useEffect(() => {
    void run();
  }, []);

  return (
    <section className="glass rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap justify-between items-center gap-2">
        <h2 className="text-cyan-300 text-lg">SYSTEM DIAGNOSTICS &amp; READINESS</h2>
        <button className="btn" disabled={loading} onClick={() => void run()}>
          {loading ? 'Checking…' : 'Run checks again'}
        </button>
      </div>
      <p className="text-xs">These checks verify your Windows desktop environment, DPAPI storage, browser detection, FFmpeg installation, and backend connectivity.</p>
      {ran &&
        checks.map((c, i) => (
          <div key={i} className="border-b border-cyan-900 pb-2">
            <p>
              <span className={c.result === 'pass' ? 'text-cyan-300' : c.result === 'warning' ? 'text-amber-300' : 'text-red-300'}>
                {c.result === 'pass' ? 'PASS' : c.result === 'warning' ? 'ACTION' : 'FIX'}{' '}
              </span>
              {c.name}
            </p>
            <p className="text-xs opacity-80">{c.detail}</p>
          </div>
        ))}
    </section>
  );
}
