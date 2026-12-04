import { useFrame } from '@react-three/fiber';

export function RenderFrame() {
  useFrame(({ gl, scene, camera }) => {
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
