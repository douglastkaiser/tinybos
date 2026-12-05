import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import { Vector3 } from 'three';
import { localFrame } from '../../../../packages/geo/enu';
import type { Airport } from '../geo/airport';
import type { SceneTraffic } from '../traffic/scene';
import { simulationTime } from '../world/time';

export function PlaceLabels({ airport, elements }: {
  airport: Airport; elements: { current: (HTMLSpanElement | null)[] };
}) {
  const points = useMemo(() => {
    const project = localFrame(airport.origin);
    return airport.places.map(({point}) => {
      const [x,,z] = project(point);
      return new Vector3(x, 42, z);
    });
  }, [airport]);
  const screen = useMemo(() => new Vector3(), []);
  useFrame(({ camera, size }) => {
    const accepted: [number, number][] = [];
    points.forEach((position, index) => {
      const element = elements.current[index];
      if (!element) return;
      screen.copy(position).project(camera);
      const x = (screen.x*.5+.5)*size.width, y = (.5-screen.y*.5)*size.height;
      const visible = camera.zoom > 1.28 && x > 45 && x < size.width-45 && y > 110 &&
        y < size.height-100 && accepted.every(([a,b]) => Math.abs(x-a)>75 || Math.abs(y-b)>24);
      element.hidden = !visible;
      if (visible) {
        accepted.push([x,y]);
        element.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-100%)';
      }
    });
  });
  return null;
}

export function SelectedLabel({ provider, id, reduced, element }: {
  provider: SceneTraffic; id: string; reduced: boolean; element: { current: HTMLSpanElement | null };
}) {
  const screen = useMemo(() => new Vector3(), []);
  useFrame(({ camera, size, clock }) => {
    const label = element.current;
    if (!label) return;
    const track = id && provider.sample(id, simulationTime(clock.elapsedTime, reduced));
    if (!track) { label.hidden = true; return; }
    const [x, y, z] = track.position;
    screen.set(x, y + 12, z).project(camera);
    const left = (screen.x * .5 + .5) * size.width;
    const top = (.5 - screen.y * .5) * size.height;
    label.hidden = left < 56 || left > size.width - 56 || top < 120 || top > size.height - 110 || Math.abs(screen.z) > 1;
    if (!label.hidden) label.style.transform = 'translate(' + left + 'px,' + (top - 11) + 'px) translate(-50%,-100%)';
  });
  return null;
}
