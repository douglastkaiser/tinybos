import type { AudioProvider } from './provider';

// Original test tones and seeded noise, no speech or captured radio.
function toneFixture(channel: number) {
  const hz = 8000;
  const samples = hz * 4;
  const buffer = new ArrayBuffer(44 + samples * 2);
  const view = new DataView(buffer);
  const tag = (offset: number, text: string) => {
    [...text].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  };
  tag(0, 'RIFF'); tag(8, 'WAVE'); tag(12, 'fmt '); tag(36, 'data');
  view.setUint32(4, buffer.byteLength - 8, true);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, hz, true);
  view.setUint32(28, hz * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(40, samples * 2, true);
  let seed = 123 + channel;
  for (let i = 0; i < samples; i++) {
    const t = i / hz;
    const beat = (t + .1) % .44;
    const fade = Math.max(0, Math.min(1, beat * 60, (.14 - beat) * 60));
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const sound = fade * (Math.sin(t * Math.PI * (channel ? 1020 : 760)) * .15 + (seed / 2 ** 32 - .5) * .14);
    view.setInt16(44 + 2 * i, t < 1.8 ? sound * 32767 : 0, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export const syntheticRadio: AudioProvider = {
  label: 'Synthetic test audio',
  channels: [{ id: 'tone-a', label: 'Test channel A' }, { id: 'tone-b', label: 'Test channel B' }],
  open(id, signal) {
    signal.throwIfAborted();
    const url = URL.createObjectURL(toneFixture(id === 'tone-b' ? 1 : 0));
    return { url, loop: true, release: () => URL.revokeObjectURL(url) };
  },
};
