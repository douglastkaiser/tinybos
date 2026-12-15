import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Component, useState, type ReactNode } from 'react';
import { DoubleSide } from 'three';
import type { AircraftObservation } from '../../../../packages/contracts/aircraft';
import { planeModel, type AircraftPaint } from '../render/planeModel';
import { staleAfterMs } from '../traffic/engine';
import { aircraftName, type AircraftEntry } from '../traffic/identity';
import type { DemoSample } from '../providers/demo';
import { Icon } from './Icon';

export class ThumbnailBoundary extends Component<{children: ReactNode}, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

function Turntable({ model, angle, onGround }: {
  model: ReturnType<typeof planeModel>; angle: number; onGround: boolean;
}) {
  const { height } = useThree(state => state.size);
  useFrame(({ gl }) => {
    if (!gl.domElement.dataset.previewRendered) gl.domElement.dataset.previewRendered = 'true';
  });
  return <group rotation-y={angle * Math.PI / 180} scale={Math.min(64, height * .64) / Math.max(model.span, model.length)}>
    <mesh geometry={onGround ? model.withGear : model.geometry}>
      <meshLambertMaterial vertexColors side={DoubleSide} />
    </mesh>
  </group>;
}

function Thumbnail({ typeCode, paint, onGround }: { typeCode?: string; paint: AircraftPaint; onGround: boolean }) {
  const [angle, setAngle] = useState(62);
  const model = planeModel(typeCode, paint, true);
  return <div className="aircraft-thumbnail">
    <ThumbnailBoundary>
      <div className="aircraft-preview" aria-hidden="true">
        <Canvas orthographic frameloop="demand" dpr={1}
          camera={{ near: .1, far: 400, position: [54, 33, 62], zoom: 2.55 }}
          onCreated={({ camera }) => camera.lookAt(0, 8, 0)}>
          <hemisphereLight args={['#f1e9d7', '#7d98a0', 2.2]} />
          <directionalLight position={[24, 44, 38]} color="#fff0d6" intensity={2.1} />
          <Turntable model={model} angle={angle} onGround={onGround} />
        </Canvas>
      </div>
      <label className="aircraft-rotate"><Icon name="orbit" /><span className="sr">Rotate aircraft preview</span>
        <input type="range" min="-180" max="180" value={angle} onChange={event => setAngle(Number(event.target.value))} />
      </label>
    </ThumbnailBoundary>
  </div>;
}

export function AircraftInspection({ aircraft, observation, sample, now, paint, following, credit, synthetic, mapReady, onFollow, onOverview, onClose }: {
  aircraft: AircraftEntry; observation?: AircraftObservation; sample?: DemoSample; now: number; paint: AircraftPaint;
  following: boolean; credit?: { label: string; url: string }; synthetic: boolean; mapReady: boolean;
  onFollow: () => void; onOverview: () => void; onClose: () => void;
}) {
  const { identity } = aircraft;
  const type = aircraftName(identity?.typeCode);
  const seconds = observation && Math.floor(Math.max(0, now - observation.positionAtMs) / 1000);
  const stale = observation && now - observation.positionAtMs >= staleAfterMs(observation);
  const altitude = observation?.altitude?.meters ?? sample?.altitudeM;
  const speed = observation?.groundSpeedMps ?? sample?.speedMps;
  const heading = observation?.trueHeadingDeg;
  const direction = heading ?? observation?.trueTrackDeg ?? sample?.trueTrackDeg;
  const ground = observation?.groundState ?? sample?.groundState;
  const positionTime = observation && new Date(observation.positionAtMs).toISOString();
  const flightNumber = identity?.flightNumber && identity.flightNumber !== aircraft.callsign ? identity.flightNumber : undefined;

  return <aside className="aircraft-detail" aria-label="Selected aircraft">
    <div className="aircraft-heading">
      <div><small className="aircraft-provenance">{synthetic ? 'Synthetic flight information'
        : credit ? <a href={credit.url}>{credit.label}</a> : 'Aircraft observation'}</small>
        <h2>{aircraft.callsign ?? identity?.registration ?? 'Unidentified aircraft'}</h2>
        <p>{[type ?? (identity?.typeCode ? 'Type details unavailable' : 'Aircraft type unknown'), identity?.typeCode].filter(Boolean).join(' · ')}</p>
      </div>
      <button type="button" className="aircraft-close" aria-label="Close aircraft" onClick={onClose}><Icon name="close" /></button>
    </div>
    {mapReady && <Thumbnail typeCode={identity?.typeCode} paint={paint} onGround={ground === 'ground'} />}
    {(identity?.operator || identity?.registration || flightNumber) && <p className="aircraft-identifiers">
      {[identity?.operator, identity?.registration, flightNumber].filter(Boolean).join(' · ')}
    </p>}
    {identity?.route && <p className="aircraft-route" aria-label="Origin and destination">
      <strong><span className="sr">Origin </span>{identity.route.origin}</strong>
      <span aria-hidden="true">→</span>
      <strong><span className="sr">Destination </span>{identity.route.destination}</strong>
    </p>}
    <dl className="aircraft-readings">
      <div><dt>Altitude</dt><dd title={observation?.altitude?.reference ?? undefined}>
        {altitude !== undefined ? Math.round(altitude / .3048).toLocaleString('en-US') + ' ft' : '—'}
      </dd></div>
      <div><dt>Speed</dt><dd>{speed !== undefined ? Math.round(speed * 3600 / 1852) + ' kt' : '—'}</dd></div>
      <div><dt>{heading === undefined ? 'Track' : 'Heading'}</dt><dd>
        {direction !== undefined ? Math.round(direction) % 360 + '°' : '—'}
      </dd></div>
      <div><dt>State</dt><dd>{ground === 'ground' ? 'Ground' : ground === 'air' ? 'Airborne' : 'Unknown'}</dd></div>
    </dl>
    {positionTime && <small className="aircraft-fix">
      {stale ? 'Stale · ' : ''}{seconds} s old · <time dateTime={positionTime}>{positionTime.slice(11, 19)} UTC</time>
      {observation.method !== 'synthetic' && observation.method !== 'unknown' ? ' · ' + observation.method.toUpperCase() : ''}
      {observation.altitude ? ' · ' + (observation.altitude.reference === 'barometric' ? 'Barometric' : 'Geometric') : ''}
    </small>}
    <InspectionActions {...{mapReady,following,onFollow,onOverview}} />
  </aside>;
}

export function InspectionActions({mapReady=true,following,onFollow,onOverview}:{
 mapReady?:boolean;following:boolean;onFollow:()=>void;onOverview:()=>void;
}) {
 return <div className="aircraft-actions">
      <button type="button" disabled={!mapReady} onClick={onFollow}>{following ? 'Stop following' : 'Follow'}</button>
      <button type="button" disabled={!mapReady} onClick={onOverview}><Icon name="home" />Overview</button>
    </div>;
}
