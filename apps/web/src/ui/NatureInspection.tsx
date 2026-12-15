import { Canvas } from '@react-three/fiber';
import { catalog, type Encounter } from '../world/ecology';
import { Wildlife } from '../render/Wildlife';
import { ThumbnailBoundary, InspectionActions } from './AircraftInspection';
import { Icon } from './Icon';

export function NatureInspection({
  group,
  following,
  onClose,
  onFollow,
  onOverview,
}: {
  group: Encounter;
  following: boolean;
  onClose: () => void;
  onFollow: () => void;
  onOverview: () => void;
}) {
  if (group.kind === 'sail') return null;
  const entry = catalog[group.kind];
  return (
    <aside className="aircraft-detail nature" aria-label="Selected wildlife">
      <div className="aircraft-heading">
        <div>
          <small className="aircraft-provenance">
            Simulated encounter{group.count > 1 ? ' · Group of ' + group.count : ''}
          </small>
          <h2>{entry.name}</h2>
          <p>
            <i>{entry.latin}</i>
          </p>
        </div>
        <button type="button" className="aircraft-close" aria-label="Close wildlife" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="aircraft-thumbnail" role="img" aria-label={entry.name + ' miniature'}>
        <ThumbnailBoundary>
          <div className="aircraft-preview">
            <Canvas
              orthographic
              frameloop="demand"
              dpr={1.5}
              camera={{ position: [0, 38, 100], zoom: 2.15, near: 0.1, far: 250 }}
              onCreated={({ camera }) => camera.lookAt(0, 4, 0)}
            >
              <hemisphereLight args={['#fffefa', '#c0e5ff', 1.8]} />
              <directionalLight position={[20, 40, 25]} intensity={2} />
              <Wildlife groups={[group]} portrait reduced low={false} />
            </Canvas>
          </div>
        </ThumbnailBoundary>
      </div>
      <p>{entry.marks}</p>
      <p>{entry.life}</p>
      <p>{entry.fact}</p>
      <small>
        <a href={entry.source} target="_blank" rel="noreferrer">
          {entry.source.includes('noaa') ? 'NOAA Fisheries' : 'Cornell Lab'}
        </a>{' '}
        · Illustration © TinyBOS
      </small>
      <InspectionActions {...{ following, onFollow, onOverview }} />
    </aside>
  );
}
