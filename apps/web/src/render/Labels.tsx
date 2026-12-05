import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import { Vector3 } from 'three';
import { localFrame } from '../../../../packages/geo/enu';
import type { Airport } from '../geo/airport';
import type { SceneTraffic } from '../traffic/scene';
import { simulationTime } from '../world/time';

export function PlaceLabels({ airport, elements, provider, selected, reduced, trackElement }: {
  airport: Airport; elements: { current: (HTMLSpanElement | null)[] };
  provider: SceneTraffic; selected: string; reduced: boolean; trackElement: { current: HTMLSpanElement | null };
}) {
  const points = useMemo(() => {
    const project = localFrame(airport.origin);
    return airport.places.map(({point}) => {
      const [x,,z] = project(point);
      return new Vector3(x, 42, z);
    });
  }, [airport]);
  const screen = useMemo(() => new Vector3(), []);

  useFrame(({ camera, size, clock }) => {
    const accepted: [number, number][] = [];
    function place(element: HTMLSpanElement, point: Vector3, lift = 0) {
      screen.copy(point).project(camera);
      const x = (screen.x * .5 + .5) * size.width, y = (.5 - screen.y * .5) * size.height - lift;
      const coversControls = x > size.width - 103 && y > size.height - 313;
      const visible = x > 45 && x < size.width - 45 && y > 110 && y < size.height - 100 &&
        Math.abs(screen.z) < 1 && !coversControls && accepted.every(([a,b]) => Math.abs(x-a)>75 || Math.abs(y-b)>24);
      element.hidden = !visible;
      if (visible) {
        accepted.push([x,y]);
        element.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-100%)';
      }
    }

    const label = trackElement.current;
    if (label) {
      const track = selected && provider.sample(selected, simulationTime(clock.elapsedTime, reduced));
      if (track) place(label, screen.set(...track.position), 20 + camera.zoom * 3.6);
      else label.hidden = true;
    }
    points.forEach((position, index) => {
      const element = elements.current[index];
      if (!element) return;
      if (camera.zoom > 1.28) place(element, position);
      else element.hidden = true;
    });
  });
  return null;
}
