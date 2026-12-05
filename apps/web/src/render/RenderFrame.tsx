import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';

export function RenderFrame({ limit, continuous }: { limit: boolean; continuous: boolean }) {
  const nextFrame = useRef(0);
  useFrame(({ gl, scene, camera }) => {
    const now = performance.now();
    if (limit && continuous && now < nextFrame.current) return;
    nextFrame.current = now + 1000 / 30 - 2;
    gl.render(scene,camera);
    if (gl.info.render.triangles) {
      if (!gl.domElement.dataset.rendered) gl.domElement.dataset.rendered = 'true';
      const triangles = String(gl.info.render.triangles);
      const drawCalls = String(gl.info.render.calls);
      if (gl.domElement.dataset.triangles !== triangles) gl.domElement.dataset.triangles = triangles;
      if (gl.domElement.dataset.drawCalls !== drawCalls) gl.domElement.dataset.drawCalls = drawCalls;
    }
  }, 1);
  return null;
}
