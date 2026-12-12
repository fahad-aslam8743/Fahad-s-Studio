'use client';
import {useEffect, useState, useRef} from 'react';

export interface PerformanceStats {
  timestamp: number;
  cpu: {
    usagePercent: number;
    cores: number;
    model: string;
    speedMhz: number;
  };
  ram: {
    totalBytes: number;
    usedBytes: number;
    freeBytes: number;
    usagePercent: number;
  };
  gpu: {
    model: string;
    vramMb?: number;
    utilizationPercent?: number;
  };
  disk: {
    fs: string;
    totalBytes: number;
    usedBytes: number;
    freeBytes: number;
    usagePercent: number;
  };
  network: {
    rxSec: number;
    txSec: number;
    interface: string;
  };
  topProcesses: Array<{
    name: string;
    pid: number;
    cpuPercent: number;
    memMb: number;
  }>;
}

function formatBytes(bytes: number, decimals = 1): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

export default function PerformancePanel({
  native
}: {
  native?: {
    systemPerformance?: () => Promise<PerformanceStats>;
    onPerformanceUpdate?: (listener: (stats: PerformanceStats) => void) => () => void;
  };
}) {
  const [stats, setStats] = useState<PerformanceStats | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  const [isWindowVisible, setIsWindowVisible] = useState(true);

  // Monitor visibility state to prevent any CPU draw when hidden
  useEffect(() => {
    const handleVis = () => {
      setIsWindowVisible(!document.hidden);
    };
    document.addEventListener('visibilitychange', handleVis);
    return () => document.removeEventListener('visibilitychange', handleVis);
  }, []);

  // Listen to IPC stream from Electron main process
  useEffect(() => {
    if (!native?.onPerformanceUpdate) {
      // Browser dev simulation mode
      const simTimer = setInterval(() => {
        if (document.hidden) return; // Low idle CPU guarantee
        const cpuUsage = Math.round(Math.random() * 20 + 8);
        setStats({
          timestamp: Date.now(),
          cpu: {usagePercent: cpuUsage, cores: 8, model: 'Host CPU (Simulated)', speedMhz: 3200},
          ram: {totalBytes: 16 * 1024 * 1024 * 1024, usedBytes: 8.4 * 1024 * 1024 * 1024, freeBytes: 7.6 * 1024 * 1024 * 1024, usagePercent: 52},
          gpu: {model: 'NVIDIA GeForce RTX (CUDA)', vramMb: 8192, utilizationPercent: Math.round(Math.random() * 15 + 5)},
          disk: {fs: 'C:\\', totalBytes: 512 * 1024 * 1024 * 1024, usedBytes: 210 * 1024 * 1024 * 1024, freeBytes: 302 * 1024 * 1024 * 1024, usagePercent: 41},
          network: {rxSec: Math.round(Math.random() * 45000 + 2000), txSec: Math.round(Math.random() * 12000 + 1000), interface: 'Wi-Fi 6'},
          topProcesses: [
            {name: 'electron.exe', pid: 1420, cpuPercent: 3.2, memMb: 180},
            {name: 'chrome.exe', pid: 4890, cpuPercent: 2.1, memMb: 420},
            {name: 'node.exe', pid: 8904, cpuPercent: 1.5, memMb: 95},
            {name: 'System', pid: 4, cpuPercent: 0.9, memMb: 110},
            {name: 'explorer.exe', pid: 900, cpuPercent: 0.4, memMb: 140}
          ]
        });
        setHistory(prev => [...prev.slice(-20), cpuUsage]);
      }, 1500);
      return () => clearInterval(simTimer);
    }

    // Live Electron native listener
    const cleanup = native.onPerformanceUpdate((data: PerformanceStats) => {
      setStats(data);
      setHistory(prev => [...prev.slice(-20), data.cpu.usagePercent]);
    });

    // Initial fetch
    if (native.systemPerformance) {
      native.systemPerformance().then(s => {
        setStats(s);
        setHistory([s.cpu.usagePercent]);
      }).catch(() => {});
    }

    return () => {
      cleanup();
    };
  }, [native]);

  if (!stats) {
    return (
      <div className="glass rounded-xl p-8 text-center text-cyan-400 font-mono text-xs animate-pulse">
        CONNECTING TO TELEMETRY BUS (systeminformation / Windows PerfCounters)...
      </div>
    );
  }

  const cpuColor = stats.cpu.usagePercent > 80 ? 'text-red-400' : stats.cpu.usagePercent > 50 ? 'text-amber-400' : 'text-cyan-300';
  const ramColor = stats.ram.usagePercent > 85 ? 'text-red-400' : stats.ram.usagePercent > 60 ? 'text-amber-400' : 'text-emerald-400';
  const diskColor = stats.disk.usagePercent > 90 ? 'text-red-400' : 'text-cyan-300';

  return (
    <div className="glass rounded-xl p-5 space-y-5">
      {/* Header */}
      <div className="flex justify-between items-center border-b border-cyan-800/40 pb-3">
        <div>
          <h2 className="text-cyan-300 text-xl font-bold tracking-wider flex items-center gap-2">
            <span>⚡ HARDWARE TELEMETRY & SYSTEM PERFORMANCE</span>
          </h2>
          <p className="text-xs text-gray-400">
            Real-time Windows subsystem monitoring (systeminformation + WMI + zero-latency statfsSync)
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono text-cyan-400 bg-cyan-950/60 border border-cyan-800 px-2.5 py-1 rounded">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
          <span>POLL: 1.5s (IDLE THROTTLED)</span>
        </div>
      </div>

      {/* Grid of Key Metric Gauges */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {/* CPU Card */}
        <div className="bg-black/50 border border-cyan-800/60 p-4 rounded-lg space-y-2">
          <div className="flex justify-between text-xs text-gray-400">
            <span>CPU UTILIZATION</span>
            <span className="font-mono text-cyan-300">{stats.cpu.cores} Cores</span>
          </div>
          <div className={`text-3xl font-black font-mono ${cpuColor}`}>
            {stats.cpu.usagePercent}%
          </div>
          <div className="w-full bg-gray-900 rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-cyan-400 h-1.5 rounded-full transition-all duration-500"
              style={{width: `${Math.min(100, stats.cpu.usagePercent)}%`}}
            />
          </div>
          <div className="text-[10px] text-gray-400 truncate" title={stats.cpu.model}>
            {stats.cpu.model}
          </div>
        </div>

        {/* RAM Card */}
        <div className="bg-black/50 border border-cyan-800/60 p-4 rounded-lg space-y-2">
          <div className="flex justify-between text-xs text-gray-400">
            <span>MEMORY (RAM)</span>
            <span className="font-mono text-emerald-300">{formatBytes(stats.ram.usedBytes)}</span>
          </div>
          <div className={`text-3xl font-black font-mono ${ramColor}`}>
            {stats.ram.usagePercent}%
          </div>
          <div className="w-full bg-gray-900 rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-emerald-400 h-1.5 rounded-full transition-all duration-500"
              style={{width: `${Math.min(100, stats.ram.usagePercent)}%`}}
            />
          </div>
          <div className="text-[10px] text-gray-400">
            Total: {formatBytes(stats.ram.totalBytes)} | Free: {formatBytes(stats.ram.freeBytes)}
          </div>
        </div>

        {/* GPU Card */}
        <div className="bg-black/50 border border-cyan-800/60 p-4 rounded-lg space-y-2">
          <div className="flex justify-between text-xs text-gray-400">
            <span>GPU ACCELERATION</span>
            <span className="font-mono text-cyan-300">{stats.gpu.vramMb ? `${stats.gpu.vramMb} MB` : 'VRAM'}</span>
          </div>
          <div className="text-3xl font-black font-mono text-cyan-300">
            {stats.gpu.utilizationPercent !== undefined ? `${stats.gpu.utilizationPercent}%` : 'Active'}
          </div>
          <div className="w-full bg-gray-900 rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-cyan-400 h-1.5 rounded-full transition-all duration-500"
              style={{width: `${Math.min(100, stats.gpu.utilizationPercent || 20)}%`}}
            />
          </div>
          <div className="text-[10px] text-gray-400 truncate" title={stats.gpu.model}>
            {stats.gpu.model}
          </div>
        </div>

        {/* Storage Disk Card */}
        <div className="bg-black/50 border border-cyan-800/60 p-4 rounded-lg space-y-2">
          <div className="flex justify-between text-xs text-gray-400">
            <span>PRIMARY DRIVE ({stats.disk.fs})</span>
            <span className="font-mono text-cyan-300">{formatBytes(stats.disk.freeBytes)} Free</span>
          </div>
          <div className={`text-3xl font-black font-mono ${diskColor}`}>
            {stats.disk.usagePercent}%
          </div>
          <div className="w-full bg-gray-900 rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-cyan-500 h-1.5 rounded-full transition-all duration-500"
              style={{width: `${Math.min(100, stats.disk.usagePercent)}%`}}
            />
          </div>
          <div className="text-[10px] text-gray-400">
            {formatBytes(stats.disk.usedBytes)} of {formatBytes(stats.disk.totalBytes)}
          </div>
        </div>
      </div>

      {/* Network & CPU Sparkline Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Network Throughput */}
        <div className="bg-black/50 border border-cyan-800/60 p-4 rounded-lg space-y-3 text-xs">
          <div className="flex justify-between items-center text-cyan-300 font-semibold">
            <span>NETWORK I/O THROUGHPUT</span>
            <span className="font-mono text-[10px] text-gray-400">{stats.network.interface}</span>
          </div>
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="bg-cyan-950/40 border border-cyan-900/60 p-2.5 rounded">
              <span className="text-[10px] text-gray-400 block">DOWNLOAD (RX)</span>
              <span className="font-mono text-lg font-bold text-emerald-400">
                ↓ {formatBytes(stats.network.rxSec)}/s
              </span>
            </div>
            <div className="bg-cyan-950/40 border border-cyan-900/60 p-2.5 rounded">
              <span className="text-[10px] text-gray-400 block">UPLOAD (TX)</span>
              <span className="font-mono text-lg font-bold text-cyan-400">
                ↑ {formatBytes(stats.network.txSec)}/s
              </span>
            </div>
          </div>
        </div>

        {/* CPU History Sparkline */}
        <div className="bg-black/50 border border-cyan-800/60 p-4 rounded-lg space-y-2 text-xs">
          <div className="flex justify-between items-center text-cyan-300 font-semibold">
            <span>CPU LOAD HISTORY (LAST 30s)</span>
            <span className="font-mono text-cyan-400">{stats.cpu.usagePercent}% CURRENT</span>
          </div>
          <div className="h-16 flex items-end gap-1 pt-2">
            {history.map((val, idx) => (
              <div
                key={idx}
                className="flex-1 bg-cyan-500/80 hover:bg-cyan-400 rounded-t transition-all"
                style={{height: `${Math.max(8, val)}%`}}
                title={`${val}%`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Top Resource-Consuming Processes Table */}
      <div className="bg-black/50 border border-cyan-800/60 p-4 rounded-lg space-y-3 text-xs">
        <div className="flex justify-between items-center">
          <h3 className="font-semibold text-cyan-300 tracking-wide uppercase">Top Active Windows Processes</h3>
          <span className="text-[10px] text-gray-500 font-mono">Sorted by CPU & WorkingSet Memory</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-[11px] border border-cyan-950">
            <thead className="bg-cyan-950/60 text-cyan-300">
              <tr>
                <th className="p-2 border border-cyan-950">PID</th>
                <th className="p-2 border border-cyan-950">Process Name</th>
                <th className="p-2 border border-cyan-950">CPU (%)</th>
                <th className="p-2 border border-cyan-950">Working Set (RAM)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cyan-950/50 text-gray-300">
              {stats.topProcesses.map((proc, i) => (
                <tr key={proc.pid || i} className="hover:bg-cyan-950/30">
                  <td className="p-2 text-gray-500 border border-cyan-950">{proc.pid}</td>
                  <td className="p-2 text-cyan-200 font-semibold border border-cyan-950">{proc.name}</td>
                  <td className="p-2 border border-cyan-950">
                    <span className={proc.cpuPercent > 10 ? 'text-amber-400 font-bold' : 'text-gray-300'}>
                      {proc.cpuPercent.toFixed(1)}%
                    </span>
                  </td>
                  <td className="p-2 text-emerald-400 border border-cyan-950">{proc.memMb} MB</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
