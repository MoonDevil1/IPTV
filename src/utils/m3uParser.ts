export interface Channel {
  id: string;
  name: string;
  logo: string;
  category: string;
  url: string;
  tvgId: string;
  licenseKey: string | null;
  manifestType: string;
}

export interface Playlist {
  id: string;
  name: string;
  url: string;
  lastUpdated: number;
}

export function parseM3U(content: string): Channel[] {
  const lines = content.split('\n');
  const channels: Channel[] = [];
  let current: Partial<Channel> = {};

  for (const line of lines) {
    const trimmed = line.trim();
    
    if (trimmed.startsWith('#EXTINF:')) {
      const idMatch = trimmed.match(/tvg-id="([^"]*)"/);
      const logoMatch = trimmed.match(/tvg-logo="([^"]*)"/);
      const groupMatch = trimmed.match(/group-title="([^"]*)"/);
      const nameMatch = trimmed.match(/,(.*)$/);
      
      current = {
        id: crypto.randomUUID(),
        tvgId: idMatch ? idMatch[1] : '',
        name: nameMatch ? nameMatch[1].trim() : 'Unknown',
        logo: logoMatch ? logoMatch[1] : '',
        category: groupMatch ? groupMatch[1] : 'Uncategorized',
        manifestType: 'mpd',
        licenseKey: null,
      };
    } else if (trimmed.startsWith('#KODIPROP:inputstream.adaptive.license_key=')) {
      current.licenseKey = trimmed.split('=')[1].trim();
    } else if (trimmed.startsWith('#KODIPROP:inputstream.adaptive.manifest_type=')) {
      current.manifestType = trimmed.split('=')[1].trim();
    } else if (trimmed && !trimmed.startsWith('#')) {
      current.url = trimmed;
      channels.push(current as Channel);
      current = {};
    }
  }
  
  return channels;
}
