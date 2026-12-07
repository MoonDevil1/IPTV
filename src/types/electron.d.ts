export type DnsMode = 'system' | 'automatic' | 'secure';
export type DnsProvider = 'cloudflare' | 'google' | 'quad9' | 'custom';

export interface DnsSettings {
  mode: DnsMode;
  provider: DnsProvider;
  customTemplate: string;
}

export interface DnsTestResult {
  ok: boolean;
  host: string;
  addresses?: string[];
  error?: string;
}

declare global {
  interface Window {
    premiumIptv?: {
      getDnsSettings: () => Promise<DnsSettings>;
      setDnsSettings: (settings: DnsSettings) => Promise<{ settings: DnsSettings }>;
      testDns: (host: string) => Promise<DnsTestResult>;
      setStreamHeaders: (url: string, headers: Record<string, string>) => Promise<{ ok: boolean }>;
      clearStreamHeaders: () => Promise<{ ok: boolean }>;
    };
  }
}

export {};
