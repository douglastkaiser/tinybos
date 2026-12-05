export interface RadioChannel {
  id: string;
  label: string;
}

export interface AudioSource {
  url: string;
  loop?: boolean;
  release?: () => void;
}

export interface AudioProvider {
  label: string;
  attribution?: { text: string; url: string };
  channels: readonly RadioChannel[];
  open(channelId: string, signal: AbortSignal): AudioSource | Promise<AudioSource>;
}

export const bostonDirectory = 'https://www.liveatc.net/search/?icao=KBOS';
