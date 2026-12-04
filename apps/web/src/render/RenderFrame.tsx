import { useFrame } from '@react-three/fiber';

export function RenderFrame() {
  useFrame(({ gl, scene, camera }) => {
    gl.render(scene,camera);
    if (!gl.domElement.dataset.rendered && gl.info.render.triangles) {
      gl.domElement.dataset.rendered = 'true';
      gl.domElement.dataset.triangles = String(gl.info.render.triangles);
      gl.domElement.dataset.drawCalls = String(gl.info.render.calls);
    }
  }, 1);
  return null;
}
