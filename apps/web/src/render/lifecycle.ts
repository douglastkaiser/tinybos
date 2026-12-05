import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { WebGLRenderer } from 'three';
import type { RootState } from '@react-three/fiber';

export type MapFailure = 'webgl-unavailable' | 'renderer-init' | 'scene-error';
export type MapStage = 'starting' | 'painting' | 'ready' | 'context-lost' | 'restoring' | MapFailure;

export class RendererError extends Error {
  constructor(readonly reason: MapFailure) { super(reason); }
}

const contextOptions = { alpha: true, antialias: true, powerPreference: 'high-performance',
  failIfMajorPerformanceCaveat: false } as const;

export function createMapRenderer({ canvas }: { canvas: EventTarget }) {
  // Use the real rendering surface. A disposable probe consumes another context
  // and can behave differently from the renderer's configured context.
  if (!(canvas instanceof HTMLCanvasElement)) throw new RendererError('renderer-init');
  let context: WebGL2RenderingContext | null;
  try {
    context = canvas.getContext('webgl2', contextOptions) as WebGL2RenderingContext | null;
  } catch {
    throw new RendererError('webgl-unavailable');
  }
  if (!context) throw new RendererError('webgl-unavailable');
  try {
    const renderer = new WebGLRenderer({ ...contextOptions, canvas, context });
    renderer.debug.onShaderError = () => { throw new RendererError('scene-error'); };
    return renderer;
  } catch {
    context.getExtension('WEBGL_lose_context')?.loseContext();
    throw new RendererError('renderer-init');
  }
}

export function useMapRenderer(map: RefObject<HTMLDivElement | null>, debug: boolean) {
  const [stage, setStage] = useState<MapStage>('starting');
  const [attempt, setAttempt] = useState(0);
  const [requestedMesh, requestMesh] = useState(false);
  const [capabilities, setCapabilities] = useState<RenderingCapabilities>();
  const active = useRef<RootState>(null);
  const lost = useRef(false);

  const created = useCallback((state: RootState) => {
    active.current = state;
    state.gl.shadowMap.autoUpdate = false;
    state.gl.shadowMap.needsUpdate = true;
    if (debug) setCapabilities(readCapabilities(state.gl));
    requestMesh(true);
    setStage('painting');
  }, [debug]);

  useLayoutEffect(() => {
    const element = map.current;
    function lose(event: Event) {
      const state = active.current;
      if (!state || event.target !== state.gl.domElement) return;
      event.preventDefault();
      lost.current = true;
      delete state.gl.domElement.dataset.rendered;
      setStage('context-lost');
    }
    function restore(event: Event) {
      const state = active.current;
      if (!state || event.target !== state.gl.domElement) return;
      // Three restores its internals in its own listener on the canvas.
      queueMicrotask(() => {
        if (active.current !== state) return;
        state.gl.shadowMap.autoUpdate = false;
        state.gl.shadowMap.needsUpdate = true;
        lost.current = false;
        if (debug) setCapabilities(readCapabilities(state.gl));
        setStage('restoring');
      });
    }
    element?.addEventListener('webglcontextlost', lose, true);
    element?.addEventListener('webglcontextrestored', restore, true);
    return () => {
      active.current = null;
      element?.removeEventListener('webglcontextlost', lose, true);
      element?.removeEventListener('webglcontextrestored', restore, true);
    };
  }, [debug, map]);

  const painted = useCallback(() => {
    if (!lost.current) setStage('ready');
  }, []);
  const failed = useCallback((error: unknown) => {
    lost.current = false;
    active.current = null;
    setStage(error instanceof RendererError ? error.reason : 'scene-error');
  }, []);
  function retry() {
    active.current = null;
    lost.current = false;
    setCapabilities(undefined);
    setStage('starting');
    setAttempt(previous => previous + 1);
  }

  return { stage, attempt, requestedMesh, capabilities, created, painted, failed, retry, lost };
}

function readCapabilities(gl: WebGLRenderer) {
  const context = gl.getContext();
  const info = context.getExtension('WEBGL_debug_renderer_info');
  return {
    renderer: String(context.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : context.RENDERER)),
    maxTextureSize: gl.capabilities.maxTextureSize,
    maxRenderbufferSize: Number(context.getParameter(context.MAX_RENDERBUFFER_SIZE)),
    antialias: context.getContextAttributes()?.antialias ?? false,
  };
}
type RenderingCapabilities = ReturnType<typeof readCapabilities>;
