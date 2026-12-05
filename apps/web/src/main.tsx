import { Canvas } from '@react-three/fiber';
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { loadAirportMesh, logan } from './geo/previewData';
import type { AirportMesh } from './geo/meshFormat';
import { demoProvider } from './providers/demo';
import { Lighting } from './render/Lighting';
import { Harbor } from './render/Harbor';
import { Transit } from './render/Transit';
import { useTransit } from './transit/client';
import { TRANSIT_FRESH_MS } from '../../../packages/contracts/transit';
import { Ferry } from './render/Ferry';
import { MapCamera } from './render/Camera';
import { AircraftFleet, ObservedFleet } from './render/Aircraft';
import { RenderFrame } from './render/RenderFrame';
import { PlaceLabels } from './render/Labels';
import { planeModels } from './render/planeModel';
import { Icon } from './ui/Icon';
import type { CameraAction, CameraCommand } from './world/camera';
import { useAircraftFeed, type TrafficMode } from './traffic/client';
import { staleAfterMs } from './traffic/engine';
import { bostonTime, environmentAt, environmentPreset } from './world/environment';
import { useMetar } from './world/weather-client';
import { WeatherReadout } from './ui/WeatherReadout';
import { RadioDock } from './radio/RadioDock';
import { syntheticRadio } from './radio/synthetic';
import './style.css';

const configuredMode = import.meta.env.VITE_AIRCRAFT_MODE;
const trafficMode: TrafficMode = configuredMode === 'fixture' || configuredMode === 'live' ? configuredMode : 'demo';
const buildCommit = import.meta.env.VITE_BUILD_COMMIT;
const weatherEnabled = import.meta.env.VITE_WEATHER_ENABLED === '1';
const query = new URLSearchParams(location.search);
const configuredTransit = import.meta.env.VITE_TRANSIT_MODE;
const transitSource = configuredTransit === 'mbta' || configuredTransit === 'fixture' ? configuredTransit : null;
const preset = environmentPreset(query.get('environment'));
const radio = import.meta.env.VITE_RADIO_TEST === '1' && query.get('radio') === 'test' ? syntheticRadio : undefined;

const aircraftCredits = [
  { prefix: 'adsb-fi:', label: 'adsb.fi', url: 'https://adsb.fi/' },
  { prefix: 'adsb-lol:', label: 'adsb.lol', url: 'https://www.adsb.lol/' },
];

function Fallback() {
  return <div className="fallback"><img src={fallbackImage} alt="Static overview of Boston Logan and its runways" />
    <p>3D view unavailable. This is a still of the Logan airport model.</p></div>;
}
const fallbackImage = import.meta.env.BASE_URL + 'logan-still.webp';

class MapBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <Fallback /> : this.props.children; }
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
  const [contextLost, setContextLost] = useState(false);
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
  const weather = preset ? preset.weather : metar;
  const environment = environmentAt(environmentClock, weather);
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
  const demoModel = demoMode && selectedId ? planeModels[ids.indexOf(selectedId) % planeModels.length] : null;
  const observation = feed.engine.measured(selectedId, feed.now);
  const detail = demoMode ? demo.sample(selectedId, 21)?.callsign : observation?.callsign ?? observation?.id;
  const status = demoMode || (trafficMode === 'fixture' && feed.health === 'ready') ? 'Demo'
    : feed.health === 'ready' ? 'Live' : feed.health === 'delayed' ? 'Delayed' : 'Unavailable';
  const positionAge = observation && Math.max(0, feed.now - observation.positionAtMs);
  const stale = observation && positionAge !== undefined && positionAge >= staleAfterMs(observation);

  useEffect(() => {
    if (selected && !selectedId) {
      select('');
      follow('');
    }
  }, [selected, selectedId]);
  const [low] = useState(() => {
    const quality = query.get('quality');
    return quality === 'low' || (quality !== 'standard' && matchMedia('(max-width: 600px)').matches);
  });
  const [mesh, setMesh] = useState<AirportMesh>();
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let loaded: AirportMesh | undefined;
    loadAirportMesh(low, controller.signal).then(model => {
      loaded = model;
      if (!controller.signal.aborted) setMesh(model);
    }).catch(() => {
      if (!controller.signal.aborted) setLoadError(true);
    });
    return () => {
      controller.abort();
      loaded?.geometry.forEach(batch => batch.geometry.dispose());
      if (loaded) Object.values(loaded.lights).forEach(geometry => geometry.dispose());
    };
  }, [low]);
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
    const element = map.current;
    const loseContext = () => setContextLost(true);
    element?.addEventListener('webglcontextlost', loseContext, true);
    media.addEventListener('change', change);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      element?.removeEventListener('webglcontextlost', loseContext, true);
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

  return <main ref={experience} className="experience" data-ambient={ambient} data-visible={onScreen}>
    <div ref={map} className="map" role="region" aria-label="Interactive airport map" tabIndex={0}
      onPointerDown={event => event.currentTarget.focus({preventScroll:true})}
      onKeyDown={event => {
        const action = keys[event.key];
        if (action) {event.preventDefault(); move(action);}
      }}>
      {contextLost || loadError ? <Fallback /> : !mesh ?
        <div className="fallback" role="status"><img src={fallbackImage} alt="" /><p>Building the miniature…</p></div> : <MapBoundary>
        <Canvas orthographic shadows={!low} dpr={low ? 1 : [1,1.5]}
          frameloop={onScreen ? reduced ? 'demand' : 'always' : 'never'}
          onCreated={({gl}) => {
            gl.shadowMap.autoUpdate = false;
            gl.shadowMap.needsUpdate = true;
          }} camera={{ near: .5, far: 35000, position: [-3100,7200,4800] }}
          fallback={<Fallback />}>
          <Lighting environment={environment} low={low} />
          <Harbor model={mesh} low={low} environment={environment} reduced={reduced} />
          {transit.vehicles.length > 0 && <Transit origin={airport.origin} vehicles={transit.vehicles} now={transit.now} />}
          <Ferry origin={airport.origin} daylight={environment.daylight} reduced={reduced} />
          <MapCamera airport={airport} command={sequence} orbit={orbit} reduced={reduced} drift={ambient && drift && !reduced}
            following={selectedId ? following : ''} provider={demoMode ? demo : feed.engine} interrupt={interrupt} compass={compass} />
          {demoMode ? <AircraftFleet provider={demo} select={choose} selected={selectedId} reduced={reduced} lamps={environment.lamps} />
            : <ObservedFleet provider={feed.engine} ids={ids} select={choose} selected={selectedId} />}
          <PlaceLabels airport={airport} elements={elements} provider={demoMode ? demo : feed.engine}
            selected={selectedId} reduced={reduced} trackElement={aircraftLabel} />
          <RenderFrame limit={ambient} continuous={!reduced} />
        </Canvas>
      </MapBoundary>}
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
    <WeatherReadout at={environmentClock} weather={weather} phase={environment.phase} manual={!!preset} enabled={weatherEnabled} />
    <div className="toolbar">
      <span className="demo" data-status={status} role="status"><i />
        {status === 'Demo' || status === 'Live' ? status + ' traffic'
          : trafficMode === 'fixture' ? 'Demo ' + status.toLowerCase() : 'Traffic ' + status.toLowerCase()}
      </span>
      <label className="chooser">
        <Icon name="plane" /><span className="sr">{trafficMode === 'live' ? 'Choose aircraft' : 'Choose demo aircraft'}</span>
        <select value={selectedId} onChange={event => choose(event.target.value)}>
          <option value="">Aircraft</option>
          {ids.map(id => <option key={id} value={id}>{feed.engine.measured(id, feed.now)?.callsign ?? id}</option>)}
        </select>
      </label>
    </div>
    <nav className="controls" aria-label="Map controls">
      <button title="North up" aria-label="North up" className="compass" onClick={() => move('north')}>
        <span ref={compass}><Icon name="north" /></span><small>N</small></button>
      <div className="rail">
        {ambient && !reduced && <button className="ambient-camera" title="Gentle camera movement"
          aria-label="Gentle camera movement" aria-pressed={drift} onClick={() => setDrift(!drift)}>
          <Icon name="orbit" />
        </button>}
        <button title="Zoom in" aria-label="Zoom in" onClick={() => move('in')}><Icon name="plus" /></button>
        <button title="Zoom out" aria-label="Zoom out" onClick={() => move('out')}><Icon name="minus" /></button>
        <button title="Orbit mode" aria-label="Orbit mode" aria-pressed={orbit} onClick={() => {
          interrupt(); setOrbit(!orbit);
        }}><Icon name="orbit" /></button>
        <button title="Reset view" aria-label="Reset view" onClick={() => move('home')}><Icon name="home" /></button>
        <button className="ambient-toggle" title={ambient ? 'Exit ambient view' : 'Ambient view'}
          aria-label={ambient ? 'Exit ambient view' : 'Ambient view'} aria-pressed={ambient}
          onClick={toggleAmbient}><Icon name={ambient ? 'close' : 'ambient'} /></button>
      </div>
    </nav>
    <RadioDock provider={radio} expanded={radioOpen} toggle={() => {
      if (!radioOpen) choose('');
      setRadioOpen(!radioOpen);
    }} />
    {detail && <aside className="aircraft-detail" aria-label="Selected aircraft">
      <div><strong>{detail}</strong>
        {aircraftCredit && <small><a href={aircraftCredit.url}>{aircraftCredit.label}</a></small>}
        <small>{demoMode ? 'Simulated aircraft · ' + demoModel?.name : [
          trafficMode === 'fixture' ? 'Fixture' : observation?.method.toUpperCase(),
          positionAge !== undefined ? (stale ? 'Stale · ' : '') + Math.floor(positionAge / 1000) + ' s old' : null,
          observation?.groundState === 'ground' ? 'On ground' : observation?.altitude
            ? Math.round(observation.altitude.meters / .3048).toLocaleString('en-US') + ' ft ' + observation.altitude.reference
            : null,
        ].filter(Boolean).join(' · ')}</small>
        {observation && <small title={'Received ' + new Date(observation.receivedAtMs).toISOString()}>
          Fix <time dateTime={new Date(observation.positionAtMs).toISOString()}>
            {new Date(observation.positionAtMs).toISOString().slice(11, 19)} UTC
          </time>
        </small>}
      </div>
      <button onClick={() => { setDrift(false); follow(following ? '' : selected); }}>{following ? 'Stop following' : 'Follow'}</button>
      <button aria-label="Close aircraft" onClick={() => choose('')}><Icon name="close" /></button>
    </aside>}
    {credits && <aside className="credits">
      <strong>About this model</strong>
      <p>Build <code title={buildCommit}>{buildCommit.slice(0, 12)}</code></p>
      <p>Interactive prototype. {trafficMode !== 'live' && 'Aircraft are simulated. '}Bridges, apron markings, equipment and built details are illustrative. The harbor ferry is decorative. For exploration only.</p>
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
      <p>Drag to pan, scroll or pinch to zoom, and use Orbit to turn the model.</p>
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
