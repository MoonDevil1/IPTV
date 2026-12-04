import { useEffect, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, Globe2, Info, Loader2, RefreshCw, ShieldCheck, ShieldOff, Wifi } from 'lucide-react';
import type { DnsMode, DnsProvider, DnsSettings, DnsTestResult } from '../types/electron';

interface SettingsViewProps {
  onBack: () => void;
}

const defaults: DnsSettings = { mode: 'system', provider: 'cloudflare', customTemplate: '' };

const providers: Array<{ id: DnsProvider; name: string; description: string }> = [
  { id: 'cloudflare', name: 'Cloudflare', description: 'Fast public resolver · 1.1.1.1' },
  { id: 'google', name: 'Google', description: 'Google Public DNS · 8.8.8.8' },
  { id: 'quad9', name: 'Quad9', description: 'Security-focused resolver · 9.9.9.9' },
  { id: 'custom', name: 'Custom endpoint', description: 'Use your own HTTPS DNS-over-HTTPS endpoint' },
];

export default function SettingsView({ onBack }: SettingsViewProps) {
  const [settings, setSettings] = useState<DnsSettings>(defaults);
  const [savedSettings, setSavedSettings] = useState<DnsSettings>(defaults);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [host, setHost] = useState('livetgtv.lovable.app');
  const [testResult, setTestResult] = useState<DnsTestResult | null>(null);
  const [message, setMessage] = useState('');

  const desktopBridge = typeof window !== 'undefined' && Boolean(window.premiumIptv);

  useEffect(() => {
    let active = true;
    window.premiumIptv?.getDnsSettings()
      .then(value => {
        if (!active) return;
        setSettings(value);
        setSavedSettings(value);
      })
      .catch(error => {
        if (active) setMessage(error instanceof Error ? error.message : 'Could not load DNS settings.');
      })
      .finally(() => { if (active) setLoading(false); });
    if (!window.premiumIptv) setLoading(false);
    return () => { active = false; };
  }, []);

  const update = <K extends keyof DnsSettings>(key: K, value: DnsSettings[K]) => {
    setSettings(current => ({ ...current, [key]: value }));
    setMessage('');
    setTestResult(null);
  };

  const save = async () => {
    if (!window.premiumIptv) {
      setMessage('DNS settings are available in the Windows desktop app.');
      return;
    }
    setSaving(true);
    setMessage('');
    try {
      const response = await window.premiumIptv.setDnsSettings(settings);
      setSettings(response.settings);
      setSavedSettings(response.settings);
      setMessage('DNS settings applied to Premium IPTV.');
      setTestResult(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not apply DNS settings.');
    } finally {
      setSaving(false);
    }
  };

  const testDns = async () => {
    if (!window.premiumIptv) return;
    setTesting(true);
    setTestResult(null);
    try {
      setTestResult(await window.premiumIptv.testDns(host));
    } catch (error) {
      setTestResult({ ok: false, host, error: error instanceof Error ? error.message : 'DNS lookup failed.' });
    } finally {
      setTesting(false);
    }
  };

  const dirty = JSON.stringify(settings) !== JSON.stringify(savedSettings);

  return (
    <div className="app-shell h-full w-full overflow-y-auto">
      <header className="app-topbar sticky top-0 z-20 flex h-16 items-center justify-between px-6">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="btn-icon rounded-lg p-2 text-zinc-400" aria-label="Back to library"><ArrowLeft size={18} /></button>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-zinc-500">Preferences</p>
            <h1 className="text-base font-semibold text-zinc-100">Settings</h1>
          </div>
        </div>
        <span className="hidden items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/70 px-3 py-1.5 text-xs text-zinc-400 sm:flex"><Wifi size={13} /> Network & playback</span>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-6 pb-12 pt-8">
        <section className="settings-intro">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-orange-300">Application preferences</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-white">Make the connection yours.</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-400">Configure how Premium IPTV resolves channel and playlist hosts. These settings are stored locally on this Windows device.</p>
        </section>

        <section className="settings-panel overflow-hidden">
          <div className="flex items-start justify-between gap-4 border-b border-zinc-800/80 px-5 py-5 sm:px-6">
            <div className="flex gap-3">
              <div className="settings-icon"><Globe2 size={19} /></div>
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">DNS resolution</h3>
                <p className="mt-1 text-xs leading-5 text-zinc-500">Choose the resolver used by the app's Chromium network stack.</p>
              </div>
            </div>
            <span className={settings.mode === 'secure' ? 'status-pill status-secure' : 'status-pill'}>{settings.mode === 'secure' ? 'Encrypted only' : settings.mode === 'automatic' ? 'Automatic' : 'System'}</span>
          </div>

          <div className="grid gap-6 px-5 py-6 sm:px-6 lg:grid-cols-[1fr_1fr]">
            <div className="space-y-2">
              <label className="field-label" htmlFor="dns-mode">DNS mode</label>
              <div className="relative">
                <select id="dns-mode" value={settings.mode} onChange={event => update('mode', event.target.value as DnsMode)} disabled={loading || !desktopBridge} className="field-control appearance-none pr-10">
                  <option value="system">System DNS</option>
                  <option value="automatic">Automatic DoH with fallback</option>
                  <option value="secure">Secure DoH only</option>
                </select>
                <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500" />
              </div>
              <p className="field-help">{settings.mode === 'system' ? 'Uses the DNS configured in Windows.' : settings.mode === 'automatic' ? 'Tries encrypted DNS first and can fall back to the system resolver.' : 'Requires the encrypted resolver to work. There is no insecure DNS fallback.'}</p>
            </div>

            <div className="space-y-2">
              <label className="field-label" htmlFor="dns-provider">DoH provider</label>
              <div className="relative">
                <select id="dns-provider" value={settings.provider} onChange={event => update('provider', event.target.value as DnsProvider)} disabled={loading || !desktopBridge || settings.mode === 'system'} className="field-control appearance-none pr-10">
                  {providers.map(provider => <option key={provider.id} value={provider.id}>{provider.name}</option>)}
                </select>
                <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500" />
              </div>
              <p className="field-help">{providers.find(provider => provider.id === settings.provider)?.description}</p>
            </div>

            {settings.provider === 'custom' && settings.mode !== 'system' && <div className="space-y-2 lg:col-span-2">
              <label className="field-label" htmlFor="dns-template">Custom DoH endpoint</label>
              <input id="dns-template" value={settings.customTemplate} onChange={event => update('customTemplate', event.target.value)} disabled={!desktopBridge} placeholder="https://dns.example/dns-query" className="field-control font-mono text-xs" autoComplete="off" spellCheck={false} />
              <p className="field-help">Enter an HTTPS DNS-over-HTTPS endpoint. Plain HTTP and IP-only DNS servers are not accepted here.</p>
            </div>}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 bg-zinc-950/50 px-5 py-4 sm:px-6">
            <div className="flex items-center gap-2 text-xs text-zinc-500"><ShieldCheck size={15} className="text-emerald-400" /> Settings apply to app traffic, not Windows or other apps.</div>
            <button onClick={save} disabled={!desktopBridge || !dirty || saving || loading} className="inline-flex items-center gap-2 rounded-md bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40">
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Apply DNS
            </button>
          </div>
        </section>

        <section className="settings-panel px-5 py-5 sm:px-6">
          <div className="flex items-start gap-3">
            <div className="settings-icon"><RefreshCw size={18} /></div>
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">Test DNS resolution</h3>
              <p className="mt-1 text-xs leading-5 text-zinc-500">Run a fresh hostname lookup through the app's active resolver, without using a cached result.</p>
            </div>
          </div>
          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            <input value={host} onChange={event => { setHost(event.target.value); setTestResult(null); }} onKeyDown={event => { if (event.key === 'Enter') testDns(); }} placeholder="example.com" className="field-control min-w-0 flex-1 font-mono text-xs" />
            <button onClick={testDns} disabled={!desktopBridge || testing || !host.trim() || dirty} className="inline-flex items-center justify-center gap-2 rounded-md border border-zinc-700 bg-zinc-800 px-4 py-2.5 text-xs font-semibold text-zinc-100 transition-colors hover:bg-zinc-700 disabled:opacity-40">
              {testing ? <Loader2 size={14} className="animate-spin" /> : <Globe2 size={14} />} Test lookup
            </button>
          </div>
          {dirty && <p className="mt-2 text-[10px] text-zinc-500">Apply your pending DNS changes before testing the new resolver.</p>}
          {testResult && <div className={`mt-4 rounded-md border px-4 py-3 ${testResult.ok ? 'border-emerald-900/70 bg-emerald-950/20' : 'border-red-900/70 bg-red-950/20'}`}>
            <p className={`text-xs font-semibold ${testResult.ok ? 'text-emerald-300' : 'text-red-300'}`}>{testResult.ok ? `Resolved ${testResult.host}` : `Lookup failed for ${testResult.host}`}</p>
            {testResult.ok ? <p className="mt-2 break-all font-mono text-xs leading-5 text-zinc-300">{testResult.addresses?.join(' · ') || 'Host resolved, but no address details were returned.'}</p> : <p className="mt-2 text-xs text-zinc-400">{testResult.error}</p>}
          </div>}
        </section>

        {message && <p role="status" className="rounded-md border border-zinc-800 bg-zinc-900/70 px-4 py-3 text-xs text-zinc-300">{message}</p>}

        {!desktopBridge && <div className="flex gap-3 rounded-md border border-amber-900/50 bg-amber-950/20 px-4 py-3 text-xs leading-5 text-amber-200"><Info size={16} className="mt-0.5 shrink-0" /> DNS controls are available in the installed Windows desktop app. This web preview does not expose the Electron DNS resolver.</div>}
        {settings.mode === 'secure' && <div className="flex gap-3 rounded-md border border-amber-900/50 bg-amber-950/20 px-4 py-3 text-xs leading-5 text-amber-200"><ShieldOff size={16} className="mt-0.5 shrink-0" /> Secure-only mode will fail to resolve hosts when the selected DoH service is blocked or unavailable. Switch to Automatic to allow system DNS fallback.</div>}
      </main>
    </div>
  );
}
