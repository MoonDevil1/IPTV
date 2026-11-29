export interface EPGProgram {
  title: string;
  start: number;
  stop: number;
}

export interface EPGData {
  current: EPGProgram | null;
  next: EPGProgram | null;
  progress: number;
}

function parseXMLTVTime(timeStr: string): number {
  const year = timeStr.substring(0, 4);
  const month = timeStr.substring(4, 6);
  const day = timeStr.substring(6, 8);
  const hour = timeStr.substring(8, 10);
  const min = timeStr.substring(10, 12);
  const sec = timeStr.substring(12, 14);
  return new Date(`${year}-${month}-${day}T${hour}:${min}:${sec}Z`).getTime();
}

export async function fetchEPG(tvgId: string): Promise<EPGData> {
  try {
    const url = `https://corsproxy.io/?${encodeURIComponent('https://epg.iptv-org.github.io/epg/guides/in/default.xml')}`;
    const response = await fetch(url);
    const text = await response.text();
    const parser = new DOMParser();
    const xml = parser.parseFromString(text, "text/xml");
    
    const programmes = Array.from(xml.querySelectorAll(`programme[channel="${tvgId}"]`));
    const now = Date.now();
    
    let current: EPGProgram | null = null;
    let next: EPGProgram | null = null;
    let minTimeDiff = Infinity;

    programmes.forEach(prog => {
      const start = parseXMLTVTime(prog.getAttribute('start') || '');
      const stop = parseXMLTVTime(prog.getAttribute('stop') || '');
      const title = prog.querySelector('title')?.textContent || 'Unknown Program';

      if (now >= start && now < stop) {
        current = { title, start, stop };
      } else if (start > now && (start - now) < minTimeDiff) {
        next = { title, start, stop };
        minTimeDiff = start - now;
      }
    });

    const progress = current 
      ? Math.min(100, Math.max(0, ((now - current.start) / (current.stop - current.start)) * 100))
      : 0;

    return { current, next, progress };
  } catch (error) {
    console.warn("EPG fetch failed, using fallback", error);
    const now = Date.now();
    return {
      current: { title: "Live Broadcast", start: now - 3600000, stop: now + 3600000 },
      next: { title: "Upcoming Show", start: now + 3600000, stop: now + 7200000 },
      progress: 50
    };
  }
}
