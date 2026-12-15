import { pose, type Encounter } from '../world/ecology';
import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { MOUSE, TOUCH, OrthographicCamera, Vector3, MathUtils } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { localFrame } from '../../../../packages/geo/enu';
import type { SceneTraffic } from '../traffic/scene';
import type { Airport } from '../geo/airport';
import type { CameraCommand } from '../world/camera';
import { simulationTime } from '../world/time';

export function MapCamera({ focus, animal, airport, command, orbit, reduced, drift, following, provider, interrupt, compass }: {
  airport: Airport; command: CameraCommand; orbit: boolean; reduced: boolean; drift: boolean;
  focus?: Encounter; animal?: Encounter; following: string; provider: SceneTraffic; interrupt: () => void;
  compass: { current: HTMLSpanElement | null };
}) {
  const { camera, gl, size, invalidate } = useThree();
  const ortho = camera as OrthographicCamera;
  const controls = useRef<OrbitControls>(null);
  const anim = useRef<{target: Vector3; position: Vector3; zoom: number} | null>(null);
  const projector = useRef(localFrame(airport.origin));
  useEffect(() => { projector.current = localFrame(airport.origin); }, [airport]);
  const followShift = useRef(new Vector3());
  const initial = useRef(false);
  const last = useRef(-1);
  const tour = useRef<{ seconds: number; azimuth: number; offset: Vector3 } | null>(null);

  useEffect(() => {
    const control = new OrbitControls(ortho, gl.domElement);
    control.screenSpacePanning = false;
    control.minPolarAngle = .21;
    control.maxPolarAngle = 1.07;
    control.minZoom = .65;
    control.maxZoom = 12;
    control.zoomToCursor = true;
    const start = () => { anim.current = null; tour.current = null; interrupt(); };
    control.addEventListener('start', start);
    control.addEventListener('change', () => invalidate());
    controls.current = control;
    return () => { control.dispose(); controls.current = null; };
  }, [ortho, gl, interrupt, invalidate]);

  useEffect(() => {
    const ratio = Math.max(.38, size.width / size.height);
    const span = airport.home.span / Math.min(1, ratio * 1.01);
    ortho.left = -span*ratio/2; ortho.right = span*ratio/2;
    ortho.top = span/2; ortho.bottom = -span/2;
    ortho.updateProjectionMatrix();
    invalidate();
  }, [size, ortho, airport, invalidate]);

  useEffect(() => { invalidate(); }, [command, orbit, following, reduced, invalidate]);

  useFrame(({ clock }, delta) => {
    const control = controls.current;
    if (!control) return;
    control.enableDamping = !reduced;
    control.dampingFactor = .13;
    control.mouseButtons.LEFT = orbit ? MOUSE.ROTATE : MOUSE.PAN;
    control.mouseButtons.RIGHT = MOUSE.ROTATE;
    control.touches.ONE = orbit ? TOUCH.ROTATE : TOUCH.PAN;
    control.touches.TWO = TOUCH.DOLLY_PAN;
    const project = projector.current;
    if (!initial.current || command.serial !== last.current) {
      last.current = command.serial;
      const action = command.action;
      const target = control.target.clone(), position = ortho.position.clone();
      let zoom = ortho.zoom;
      if (!initial.current || action === 'home' || action === 'north') {
        target.set(...project(airport.home.focus));
        target.y = 0;
        if (!initial.current && focus) target.set(...pose(focus, 0, reduced ? 0 : clock.elapsedTime).position);
        const azimuth = action === 'north' ? 0 : airport.home.azimuth;
        position.copy(target).add(new Vector3(5100*Math.sin(azimuth), 4100, 5100*Math.cos(azimuth)));
        zoom = !initial.current && focus ? 12 : 1;
      } else if (action === 'in' || action === 'out') {
        zoom = MathUtils.clamp((anim.current?.zoom ?? zoom) * (action === 'in' ? 1.55 : 1/1.55), .65, 12);
      } else {
        const move = new Vector3(action === 'left' ? -1 : action === 'right' ? 1 : 0,0,
          action === 'up' ? -1 : action === 'down' ? 1 : 0)
          .applyAxisAngle(new Vector3(0,1,0), control.getAzimuthalAngle()).multiplyScalar(240/zoom);
        target.add(move); position.add(move);
      }
      anim.current = {target, position, zoom};
      if (!initial.current) { control.target.copy(target); ortho.position.copy(position); ortho.zoom = zoom; }
      initial.current = true;
    }

    if (!drift) tour.current = null;
    if (anim.current) {
      const {target, position, zoom} = anim.current;
      const factor = reduced ? 1 : 1 - Math.exp(-11 * Math.min(delta, .05));
      control.target.lerp(target, factor);
      ortho.position.lerp(position, factor);
      ortho.zoom = MathUtils.lerp(ortho.zoom, zoom, factor);
      ortho.updateProjectionMatrix();
      if (ortho.position.distanceToSquared(position) < .01 && Math.abs(ortho.zoom - zoom) < .001) {
        control.target.copy(target);
        ortho.position.copy(position);
        ortho.zoom = zoom;
        ortho.updateProjectionMatrix();
        anim.current = null;
      }
    } else if (following) {
      const subject = animal
        ? pose(animal, 0, reduced ? 0 : animal.featured ? clock.elapsedTime : Date.now() / 1000)
        : provider.sample(following, simulationTime(clock.elapsedTime, reduced));
      if (subject) {
        const [x, y, z] = subject.position;
        const shift = followShift.current.set(x, animal ? Math.max(-5.3,y) : Math.max(0, y - 5), z);
        // Keep the subject above the bottom sheet on portrait phones.
        if (animal && size.width < 601 && size.height > size.width) {
          const offset = (ortho.top - ortho.bottom) * .21 / ortho.zoom / Math.cos(control.getPolarAngle());
          shift.x += Math.sin(control.getAzimuthalAngle()) * offset;
          shift.z += Math.cos(control.getAzimuthalAngle()) * offset;
        }
        shift.sub(control.target).multiplyScalar(reduced ? 1 : 1 - Math.exp(-4.8 * Math.min(delta, .05)));
        control.target.add(shift); ortho.position.add(shift);
      }
    } else if (drift) {
      const current = tour.current ??= {
        seconds: 0, azimuth: control.getAzimuthalAngle(), offset: new Vector3().subVectors(ortho.position, control.target),
      };
      current.seconds += Math.min(delta, .05);
      // Ease away from the current view, then alternate between gentle harbor-side angles.
      const angle = .26 * (1 - Math.cos(current.seconds * Math.PI / 44));
      ortho.position.set(
        control.target.x + Math.hypot(current.offset.x, current.offset.z) * Math.sin(current.azimuth + angle),
        control.target.y + current.offset.y,
        control.target.z + Math.hypot(current.offset.x, current.offset.z) * Math.cos(current.azimuth + angle),
      );
    }
    control.update();
    if (compass.current) compass.current.style.transform = 'rotate(' + (-control.getAzimuthalAngle()) + 'rad)';
  });
  return null;
}
