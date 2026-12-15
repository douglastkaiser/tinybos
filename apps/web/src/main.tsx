import { Canvas } from '@react-three/fiber';
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { logan } from './geo/previewData';
import { useMapAsset } from './geo/mapAsset';
import { demoProvider, type DemoSample } from './providers/demo';
import { Lighting } from './render/Lighting';
import { Harbor } from './render/Harbor';
import { Transit } from './render/Transit';
import { useTransit } from './transit/client';
import { TRANSIT_FRESH_MS } from '../../../packages/contracts/transit';
import { Ferry } from './render/Ferry';
import { MapCamera } from './render/Camera';
import { AircraftFleet, ObservedFleet } from './render/Aircraft';
import { RenderFrame, type FrameStats } from './render/RenderFrame';
import { createMapRenderer, useMapRenderer } from './render/lifecycle';
import { PlaceLabels } from './render/Labels';
import { AircraftChooser } from './ui/AircraftChooser';
import { AircraftInspection } from './ui/AircraftInspection';
import type { AircraftEntry } from './traffic/identity';
import { Icon } from './ui/Icon';
import type { CameraAction, CameraCommand } from './world/camera';
import { useAircraftFeed, type TrafficMode } from './traffic/client';
import { bostonTime, environmentAt, environmentPreset } from './world/environment';
import { useMetar } from './world/weather-client';
import { WeatherReadout } from './ui/WeatherReadout';
import { Diagnostics } from './ui/Diagnostics';
import { RadioDock } from './radio/RadioDock';
import { syntheticRadio } from './radio/synthetic';
import { Wildlife } from './render/Wildlife';
import { encounters } from './world/ecology';
import { NatureInspection } from './ui/NatureInspection';
import './style.css';

const configuredMode = import.meta.env.VITE_AIRCRAFT_MODE;
const trafficMode: TrafficMode = configuredMode === 'fixture' || configuredMode === 'live' ? configuredMode : 'demo';
const buildCommit = import.meta.env.VITE_BUILD_COMMIT;
const weatherEnabled = import.meta.env.VITE_WEATHER_ENABLED === '1';
const query = new URLSearchParams(location.search);
const debug = query.get('debug') === '1';
const configuredTransit = import.meta.env.VITE_TRANSIT_MODE;
const transitSource = configuredTransit === 'mbta' || configuredTransit === 'fixture' ? configuredTransit : null;
const review = import.meta.env.DEV || import.meta.env.VITE_HARBOR_REVIEW === '1' || configuredMode === 'fixture';
const force = review ? query.get('nature') : null;
const month = review ? Number(query.get('month')) : 0;
const preset = Number.isInteger(month) && month >= 1 && month <= 12
  ? {at:Date.UTC(2026,month-1,15,17),weather:null}
  : environmentPreset(query.get('environment'));
const radio = import.meta.env.VITE_RADIO_TEST === '1' && query.get('radio') === 'test' ? syntheticRadio : undefined;

const aircraftCredits = [
  { prefix: 'adsb-fi:', label: 'adsb.fi', url: 'https://adsb.fi/' },
  { prefix: 'adsb-lol:', label: 'adsb.lol', url: 'https://www.adsb.lol/' },
];

const fallbackImage = import.meta.env.BASE_URL + 'logan-still.webp';
const fallbackReasons = {
  'webgl-unavailable': 'WebGL 2 could not start',
  'renderer-init': 'The 3D renderer could not start',
  'scene-error': 'The airport scene could not render',
  'context-lost': 'The browser interrupted 3D rendering',
};

class MapBoundary extends Component<{ children: ReactNode; onError: (error: unknown) => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { this.props.onError(error); }
  render() { return this.state.failed ? null : this.props.children; }
}

const keys: Record<string, CameraAction> = {
  '+':'in', '=':'in', '-':'out', Home:'home', n:'north', ArrowLeft:'left', ArrowRight:'right',
  ArrowUp:'up', ArrowDown:'down',
};

function App() {
  const airport = logan;
  const demo = useMemo(() => demoProvider(airport), [airport]);
  const [selected, select] = useState('');
  const [following, follow] = useState('');
  const [demoSample, setDemoSample] = useState<{ id: string; sample: DemoSample }>();
  const onSample = useCallback((id: string, sample: DemoSample) => setDemoSample({ id, sample }), []);
  const [ambient, setAmbient] = useState(query.get('ambient') === '1');
  const [drift, setDrift] = useState(query.get('camera') === 'drift');
  const [orbit, setOrbit] = useState(false);
  const [credits, setCredits] = useState(false);
  const [radioOpen, setRadioOpen] = useState(false);
  const [sequence, setSequence] = useState<CameraCommand>({action:'home',serial:0});
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [onScreen, setOnScreen] = useState(!document.hidden);
  const [showTransit, setShowTransit] = useState(query.get('transit') === '1');
  const transit = useTransit(transitSource, showTransit, onScreen);
  const oldestTransit = Math.min(...transit.vehicles.map(vehicle => vehicle.observedAtMs));
  const latestTransit = Math.max(...transit.vehicles.map(vehicle => vehicle.observedAtMs));
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    if (!onScreen || preset) return;
    const tick = () => setClock(Date.now());
    tick();
    const interval = setInterval(tick, 30_000);
    return () => clearInterval(interval);
  }, [onScreen]);
  const metar = useMetar(weatherEnabled && !preset, onScreen, clock);
  const environmentClock = preset?.at ?? clock;
  const weather = preset ? preset.weather : metar.observation;
  const environment = environmentAt(environmentClock, weather);
  const wildlife = encounters(airport.origin,environmentClock,environment,force);
  const animal = wildlife.find(group => group.id===selected);
  const focus = wildlife.find(group => group.kind===force);
  const experience = useRef<HTMLElement>(null);
  const enteredFullscreen = useRef(false);
  const map = useRef<HTMLDivElement>(null);
  const aircraftLabel = useRef<HTMLSpanElement>(null);
  const compass = useRef<HTMLSpanElement>(null);
  const elements = useRef<(HTMLSpanElement | null)[]>([]);
  const feed = useAircraftFeed(airport.origin, trafficMode);
  const demoMode = trafficMode === 'demo';
  const ids = demoMode ? demo.ids : feed.ids;
  const aircraftCredit = trafficMode === 'live' && aircraftCredits.find(source => ids.some(id => id.startsWith(source.prefix)));
  const selectedId = ids.includes(selected) ? selected : '';
  const entries = useMemo<AircraftEntry[]>(() => ids.map(id => {
    const track = demoMode ? undefined : feed.engine.measured(id, feed.now);
    return { id, callsign: demoMode ? id : track?.callsign ?? null,
      identity: demoMode ? demo.profile(id)?.identity : track?.identity };
  }), [demo, demoMode, feed.engine, feed.now, ids]);
  const observedTracks = useMemo(() => entries.map(({ id, identity }) => ({ id, typeCode: identity?.typeCode })), [entries]);
  const aircraft = entries.find(entry => entry.id === selectedId);
  const observation = feed.engine.measured(selectedId, feed.now);
  const detail = aircraft?.callsign ?? aircraft?.identity?.registration ?? (aircraft ? 'Unidentified aircraft' : undefined);
  const status = demoMode || (trafficMode === 'fixture' && feed.health === 'ready') ? 'Demo'
    : feed.health === 'ready' ? 'Live' : feed.health === 'delayed' ? 'Delayed' : 'Unavailable';

  useEffect(() => {
    if (selected && !selectedId && !animal) {
      select('');
      follow('');
    }
  }, [selected, selectedId, animal]);
  const [low] = useState(() => {
    const quality = query.get('quality');
    return quality === 'low' || (quality !== 'standard' && matchMedia('(max-width: 600px)').matches);
  });
  const renderer = useMapRenderer(map, debug);
  const { asset, retry: retryAsset } = useMapAsset(low, renderer.requestedMesh);
  const frames = useRef<FrameStats | null>(null);
  const [still, setStill] = useState('Not requested');
  const stage = renderer.stage;
  const rendererFailed = stage === 'webgl-unavailable' || stage === 'renderer-init' || stage === 'scene-error';
  const reason = rendererFailed || stage === 'context-lost' ? fallbackReasons[stage]
    : asset.phase === 'failed' ? asset.reason : '';
  const mapReady = stage === 'ready' && !reason;
  const showingStill = !mapReady;
  const mode = mapReady ? '3D map' : reason ? 'Static map' : stage === 'restoring' ? 'Restoring 3D' : 'Starting 3D';
  const capabilities = renderer.capabilities;

  function retry3D() {
    frames.current = null;
    map.current?.focus({ preventScroll: true });
    if (asset.phase === 'failed') retryAsset();
    if (rendererFailed || stage === 'context-lost') renderer.retry();
  }

  const interrupt = useCallback(() => { follow(''); setDrift(false); }, []);
  useEffect(() => {
    const url = new URL(location.href);
    if (ambient) url.searchParams.set('ambient', '1');
    else url.searchParams.delete('ambient');
    if (ambient && drift) url.searchParams.set('camera', 'drift');
    else url.searchParams.delete('camera');
    if (url.href !== location.href) history.replaceState(history.state, '', url);
  }, [ambient, drift]);
  function move(action: CameraAction) {
    interrupt();
    setSequence(previous => ({action, serial:previous.serial+1}));
  }
  function choose(id: string) {
    interrupt(); select(id); setCredits(false);
    if (id) setRadioOpen(false);
  }

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => setReduced(media.matches);
    const visibility = () => setOnScreen(!document.hidden);
    media.addEventListener('change', change);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      media.removeEventListener('change', change);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  const exitAmbient = useCallback(() => {
    setAmbient(false);
    setDrift(false);
    if (document.fullscreenElement === experience.current) void document.exitFullscreen().catch(() => {});
  }, []);
  useEffect(() => {
    function onFullscreenChange() {
      if (document.fullscreenElement === experience.current) enteredFullscreen.current = true;
      else if (enteredFullscreen.current) {
        enteredFullscreen.current = false;
        setAmbient(false);
        setDrift(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && ambient) exitAmbient();
    }
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('keydown', onKey);
    };
  }, [ambient, exitAmbient]);

  function toggleAmbient() {
    if (ambient) { exitAmbient(); return; }
    setCredits(false);
    setRadioOpen(false);
    choose('');
    setAmbient(true);
    void experience.current?.requestFullscreen?.().catch(() => {});
  }

  return <main ref={experience} className="experience" data-ambient={ambient} data-visible={onScreen} data-map-ready={mapReady}>
    <div ref={map} className="map" role="region" aria-label={mapReady ? 'Interactive airport map' : 'Boston Logan map'}
      tabIndex={mapReady ? 0 : -1}
      onPointerDown={event => { if (mapReady) event.currentTarget.focus({ preventScroll: true }); }}
      onKeyDown={event => {
        if (!mapReady || event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return;
        const action = keys[event.key];
        if (action) { event.preventDefault(); move(action); }
      }}>
      {!rendererFailed && <MapBoundary key={renderer.attempt} onError={renderer.failed}>
        <Canvas orthographic shadows={!low} dpr={low ? 1 : [1,1.5]}
          gl={createMapRenderer} onCreated={renderer.created}
          frameloop={!onScreen || stage === 'context-lost' || asset.phase !== 'ready' ? 'never' : reduced ? 'demand' : 'always'}
          camera={{ near: .5, far: 35000, position: [-3100,7200,4800] }}>
          {asset.phase === 'ready' && <>
            <Lighting environment={environment} low={low} />
            <Harbor model={asset.mesh} low={low} environment={environment} reduced={reduced} />
            {transit.samples && transit.vehicles.length > 0 && <Transit origin={airport.origin} vehicles={transit.vehicles}
              previous={transit.samples.previous} animateFromMs={transit.samples.animateFromMs} now={transit.now} reduced={reduced} />}
            <Ferry origin={airport.origin} daylight={environment.daylight} reduced={reduced} />
            <MapCamera focus={focus} animal={animal} airport={airport} command={sequence} orbit={orbit} reduced={reduced} drift={ambient && drift && !reduced}
              following={selectedId || animal ? following : ''} provider={demoMode ? demo : feed.engine} interrupt={interrupt} compass={compass} />
            <Wildlife groups={wildlife} select={choose} reduced={reduced} low={low} ambient={ambient} />
            {demoMode ? <AircraftFleet provider={demo} select={choose} selected={selectedId} reduced={reduced} lamps={environment.lamps} onSample={onSample} />
              : <ObservedFleet provider={feed.engine} tracks={observedTracks} select={choose} selected={selectedId} />}
            <PlaceLabels airport={airport} elements={elements} provider={demoMode ? demo : feed.engine}
              selected={selectedId} reduced={reduced} trackElement={aircraftLabel} />
            <RenderFrame limit={ambient} continuous={!reduced} lost={renderer.lost}
              stats={debug ? frames : undefined} onPaint={renderer.painted} onError={renderer.failed} />
          </>}
        </Canvas>
      </MapBoundary>}
      {showingStill && <div className="fallback">
        <img src={fallbackImage} alt={reason ? 'Static overview of Boston Logan and its runways' : ''}
          onLoad={debug ? () => setStill('Loaded') : undefined} onError={event => {
            event.currentTarget.hidden = true;
            setStill('Failed to load');
          }} />
        <div className="fallback-status">
          <span role="status">{reason ? 'Static map' : stage === 'restoring' ? 'Restoring 3D…' : 'Building the miniature…'}</span>
          {reason && <button type="button" onClick={retry3D}>Retry 3D</button>}
        </div>
      </div>}
    </div>
    <div className="place-labels" aria-hidden="true">{airport.places.map(({name}, index) =>
      <span key={name} ref={node => { elements.current[index] = node; }} hidden>{name}</span>)}
      <span className="track-label" ref={aircraftLabel} hidden>{detail}</span>
    </div>
    <div className="shade" />
    {environment.precipitation && <div className="precipitation" data-kind={environment.precipitation} aria-hidden="true"
      style={{ '--drift': (Math.sin((environment.windFrom ?? 0) * Math.PI / 180) * environment.wind * -22) + 'px' } as React.CSSProperties} />}
    <header className="identity">
      <div className="wordmark" aria-label="TinyBOS">Tiny<span>BOS</span><i>.</i></div>
      <h1>{airport.name}<span>{airport.code}</span></h1>
    </header>
    <WeatherReadout at={environmentClock} weather={weather} phase={environment.phase} manual={!!preset}
      enabled={weatherEnabled} holding={metar.holding} connecting={metar.reply === 'Connecting'} />
    <div className="toolbar">
      <span className="demo" data-status={status} role="status"><i />
        {status === 'Demo' || status === 'Live' ? status + ' traffic'
          : trafficMode === 'fixture' ? 'Demo ' + status.toLowerCase() : 'Traffic ' + status.toLowerCase()}
      </span>
      {!ambient && <AircraftChooser entries={entries} selected={selectedId} choose={choose} live={trafficMode === 'live'} />}
    </div>
    {debug && <Diagnostics active={mapReady} continuous={!reduced} visible={onScreen} frames={frames} rows={{
      Build: buildCommit,
      Rendering: reason ? mode + ' · ' + reason : mode,
      'WebGL 2': capabilities ? (stage === 'context-lost' ? 'Context lost' : 'Available') : stage === 'webgl-unavailable' ? 'Unavailable' : 'Pending or failed initialization',
      ...(capabilities && {
        Renderer: capabilities.renderer,
        'Maximum texture / renderbuffer': capabilities.maxTextureSize + ' / ' + capabilities.maxRenderbufferSize + ' px',
        Antialiasing: capabilities.antialias ? 'On' : 'Off',
      }),
      'Device pixel ratio': String(window.devicePixelRatio),
      'Native gzip decoding': typeof DecompressionStream === 'function' ? 'Available' : 'Unavailable (JavaScript decoder)',
      'Scene mesh': (low ? 'Low' : 'Standard') + ' · ' + (asset.phase === 'failed' ? asset.reason : asset.phase),
      'Static image': still,
      Weather: preset ? 'Demo environment' : !weatherEnabled ? 'Disabled' : metar.freshness + (metar.age === null ? '' : ' · ' + Math.floor(metar.age / 60_000) + ' min old'),
      'Weather endpoint': preset ? 'Idle in Demo environment' : metar.reply,
      Aircraft: trafficMode === 'demo' ? 'Demo · no observations' : status + (feed.latestPositionAtMs === null ? ''
        : ' · latest fix ' + Math.max(0, Math.floor((feed.now - feed.latestPositionAtMs) / 1000)) + ' s old'),
      Transit: !transitSource ? 'Disabled' : !showTransit ? 'Hidden' : !transit.available ? 'Unavailable'
        : !transit.vehicles.length ? 'No recent fixes' : (transitSource === 'fixture' ? 'Demo' : 'Reported')
          + ' · latest fix ' + Math.max(0, Math.floor((transit.now - latestTransit) / 1000)) + ' s old',
      Radio: radio ? 'Synthetic test audio' : 'External listening only',
    }} />}
    <nav className="controls" aria-label="Map controls">
      <button title="North up" aria-label="North up" className="compass" disabled={!mapReady} onClick={() => move('north')}>
        <span ref={compass}><Icon name="north" /></span><small>N</small></button>
      <div className="rail">
        {ambient && !reduced && <button className="ambient-camera" disabled={!mapReady} title="Gentle camera movement"
          aria-label="Gentle camera movement" aria-pressed={drift} onClick={() => setDrift(!drift)}>
          <Icon name="orbit" />
        </button>}
        <button disabled={!mapReady} title="Zoom in" aria-label="Zoom in" onClick={() => move('in')}><Icon name="plus" /></button>
        <button disabled={!mapReady} title="Zoom out" aria-label="Zoom out" onClick={() => move('out')}><Icon name="minus" /></button>
        <button disabled={!mapReady} title="Orbit mode" aria-label="Orbit mode" aria-pressed={orbit} onClick={() => {
          interrupt(); setOrbit(!orbit);
        }}><Icon name="orbit" /></button>
        <button disabled={!mapReady} title="Reset view" aria-label="Reset view" onClick={() => move('home')}><Icon name="home" /></button>
        <button className="ambient-toggle" title={ambient ? 'Exit ambient view' : 'Ambient view'}
          aria-label={ambient ? 'Exit ambient view' : 'Ambient view'} aria-pressed={ambient}
          onClick={toggleAmbient}><Icon name={ambient ? 'close' : 'ambient'} /></button>
      </div>
    </nav>
    <RadioDock provider={radio} expanded={radioOpen} toggle={() => {
      if (!radioOpen) choose('');
      setRadioOpen(!radioOpen);
    }} />
    {animal && !ambient && <NatureInspection group={animal} following={following===selected}
      onFollow={() => { setDrift(false); follow(following ? '' : selected); }}
      onOverview={() => move('home')} onClose={() => choose('')} />}
    {aircraft && !ambient && <AircraftInspection aircraft={aircraft} observation={observation}
      sample={demoMode ? (demoSample?.id === selectedId ? demoSample.sample : demo.sample(selectedId, 21)) : undefined}
      now={feed.now} paint={demo.profile(selectedId)?.paint ?? 'neutral'} following={following === selectedId}
      credit={trafficMode === 'live' ? aircraftCredits.find(source => selectedId.startsWith(source.prefix)) : undefined}
      synthetic={trafficMode !== 'live'} mapReady={mapReady}
      onFollow={() => { setDrift(false); follow(following ? '' : selectedId); }}
      onOverview={() => move('home')} onClose={() => choose('')} />}
    {credits && <aside className="credits">
      <strong>About this model</strong>
      <p>Build <code title={buildCommit}>{buildCommit.slice(0, 12)}</code></p>
      <p>Interactive prototype. {trafficMode !== 'live' && 'Aircraft are simulated. '}Bridges, apron markings, equipment and built details are illustrative. Wildlife and decorative vessels are simulated. For exploration only.</p>
      {transitSource && <label><input type="checkbox" checked={showTransit}
        onChange={event => setShowTransit(event.target.checked)} /> {transitSource === 'fixture' ? 'Demo transportation' : 'MBTA SL1 vehicles'}</label>}
      {showTransit && transitSource && <p>{!transit.available ? 'Transportation unavailable'
        : !transit.vehicles.length ? 'No recent fixes in the terminal area'
          : <>{transitSource === 'fixture' ? 'Synthetic transportation' : 'Reported positions'}
            {transit.now - oldestTransit >= TRANSIT_FRESH_MS && ' · Includes stale fixes'}
            {' · Latest position '}
            <time dateTime={new Date(latestTransit).toISOString()}>{bostonTime.format(latestTransit)}</time></>}
      </p>}
      {showTransit && transitSource === 'mbta' && <a href="https://www.mass.gov/lists/mbta-and-transit-data-for-developers">Transit data provided by MassDOT (MBTA)</a>}
      {mapReady && <p>Drag to pan, scroll or pinch to zoom, and use Orbit to turn the model. With the map focused, use arrow keys to pan, + and − to zoom, N for north and Home to reset.</p>}
      <a href="https://www.faa.gov/air_traffic/flight_info/aeronav/aero_data/NASR_Subscription/2026-11-26">FAA NASR runway data</a>
      <a href="https://www.openstreetmap.org/copyright">OpenStreetMap data and license</a>
      {aircraftCredit && <a href={aircraftCredit.url}>Aircraft data by {aircraftCredit.label}</a>}
      <a href="https://github.com/douglastkaiser/tinybos/blob/main/assets/README.md">Download the derived map data</a>
    </aside>}
    <footer>
      <button aria-label="About this model" aria-expanded={credits} onClick={() => {
        choose(''); setRadioOpen(false); setCredits(!credits);
      }}><Icon name="info" /></button>
      <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
      {aircraftCredit && <a href={aircraftCredit.url}>{aircraftCredit.label}</a>}
      {showTransit && transitSource === 'mbta' && <a href="https://www.mass.gov/lists/mbta-and-transit-data-for-developers">Transit data by MassDOT</a>}
      {showTransit && transitSource === 'fixture' && <span>Demo transit</span>}
    </footer>
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
