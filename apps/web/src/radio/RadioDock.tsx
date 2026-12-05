import { useEffect, useRef, useState } from 'react';
import { Icon } from '../ui/Icon';
import { bostonDirectory, type AudioProvider, type AudioSource } from './provider';

type Connection = 'Ready' | 'Connecting' | 'Playing' | 'Reconnecting' | 'Stopped' | 'Unavailable';
type Session = { stop: () => void };

export function RadioDock({ provider, expanded, toggle }: {
  provider?: AudioProvider; expanded: boolean; toggle: () => void;
}) {
  const [channel, setChannel] = useState(provider?.channels[0]?.id ?? '');
  const [status, setStatus] = useState<Connection>(channel ? 'Ready' : 'Unavailable');
  const [volume, setVolume] = useState(.65);
  const [muted, setMuted] = useState(false);
  const player = useRef<HTMLAudioElement>(null);
  const session = useRef<Session>(undefined);

  useEffect(() => () => session.current?.stop(), []);
  const active = status === 'Playing' || status === 'Connecting' || status === 'Reconnecting';

  function stop() {
    session.current?.stop();
    session.current = undefined;
    setStatus('Stopped');
  }

  function play(id: string) {
    const audio = player.current;
    if (!audio || !provider || !id) return;
    session.current?.stop();
    audio.volume = volume;
    const run = new AbortController();
    let source: AudioSource | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let retries = 0;
    setStatus('Connecting');

    function reset() {
      clearTimeout(timer);
      audio!.onplaying = audio!.onwaiting = audio!.onstalled = audio!.onerror = audio!.onended = null;
      audio!.pause();
      audio!.removeAttribute('src');
      audio!.load();
      source?.release?.();
      source = undefined;
    }

    function unavailable() {
      if (run.signal.aborted) return;
      reset();
      run.abort();
      setStatus('Unavailable');
    }

    function reconnect() {
      if (run.signal.aborted) return;
      reset();
      if (retries >= 2) return unavailable();
      setStatus('Reconnecting');
      timer = setTimeout(connect, 1000 * 2 ** retries++);
    }

    function connect() {
      if (run.signal.aborted) return;
      const attempt = new AbortController();
      const signal = AbortSignal.any([run.signal, attempt.signal]);
      timer = setTimeout(() => { attempt.abort(); reconnect(); }, 8000);
      function attach(next: AudioSource) {
        if (signal.aborted) { next.release?.(); return; }
        source = next;
        audio!.onplaying = () => {
          if (signal.aborted) return;
          clearTimeout(timer);
          setStatus('Playing');
        };
        const waiting = () => {
          if (signal.aborted) return;
          setStatus('Reconnecting');
          clearTimeout(timer);
          timer = setTimeout(failed, 8000);
        };
        function failed() {
          if (signal.aborted) return;
          attempt.abort();
          reconnect();
        }
        audio!.onwaiting = audio!.onstalled = waiting;
        audio!.onerror = audio!.onended = failed;
        audio!.src = next.url;
        audio!.loop = next.loop ?? false;
        void audio!.play().catch(error => {
          if (signal.aborted) return;
          if (error instanceof DOMException && error.name === 'NotAllowedError') unavailable();
          else failed();
        });
      }
      try {
        const next = provider!.open(id, signal);
        if ('then' in next) void next.then(attach).catch(() => {
          if (!signal.aborted) { attempt.abort(); reconnect(); }
        });
        else attach(next);
      } catch {
        attempt.abort();
        reconnect();
      }
    }

    session.current = { stop: () => { run.abort(); reset(); } };
    connect();
  }

  return <aside className="radio" aria-label="Boston radio">
    <audio ref={player} preload="none" />
    <button className="radio-toggle" type="button" aria-expanded={expanded} aria-controls="radio-panel" onClick={toggle}>
      <Icon name="radio" /><span>Boston radio</span><small aria-live="polite">{status}</small>
    </button>
    <div id="radio-panel" className="radio-panel" hidden={!expanded}>
      {provider && channel ? <>
        <div className="radio-row">
          <button className="radio-play" type="button" onClick={() => active ? stop() : play(channel)}>{active ? 'Stop' : 'Play'}</button>
          <label className="radio-select"><span className="sr">Radio channel</span>
            <select value={channel} onChange={event => {
              setChannel(event.target.value);
              if (active) play(event.target.value);
              else setStatus('Ready');
            }}>
              {provider.channels.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
            </select>
          </label>
        </div>
        <div className="radio-row radio-volume">
          <label><span>Volume</span><input type="range" min="0" max="1" step=".05" value={volume} onChange={event => {
            const next = Number(event.target.value);
            if (player.current) player.current.volume = next;
            setVolume(next);
          }} /></label>
          <button type="button" aria-pressed={muted} onClick={() => {
            if (player.current) player.current.muted = !muted;
            setMuted(!muted);
          }}>Mute</button>
        </div>
        <small>{provider.label}</small>
        {provider.attribution && <a href={provider.attribution.url}>{provider.attribution.text}</a>}
      </> : <a href={bostonDirectory} target="_blank" rel="noopener noreferrer">Open LiveATC Boston directory <Icon name="external" /></a>}
    </div>
  </aside>;
}
