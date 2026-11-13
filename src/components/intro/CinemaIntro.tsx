import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { ChevronRight } from 'lucide-react';
import artwork from '../../generated/artwork.json';
import './intro.css';

const DURATION = 3800;
const WORLDS = [
  { id: 'rick', color: '#b2cf82', position: '56% 50%' },
  { id: 'ladybug', color: '#ec5669', position: '54% 50%' },
  { id: 'star', color: '#e7b5d6', position: '50% 50%' },
  { id: 'breaking', color: '#c5b06e', position: '54% 50%' },
] as const;

type ImageAsset = { variants: { src: string; width: number }[] };
const images = artwork as Record<string, ImageAsset>;
const imageFor = (id: string) => {
  const original = `/assets/${id}-backdrop.jpg`;
  return images[original]?.variants.find((image) => image.width === 960)?.src ?? original;
};

/** A bounded, dismissible opening; playback and the rest of FRAME never depend on WebGL. */
export default function CinemaIntro({ onComplete }: { onComplete: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const skipRef = useRef<HTMLButtonElement>(null);
  const completeRef = useRef(onComplete);
  const finishRef = useRef<() => void>(() => {});

  useLayoutEffect(() => {
    completeRef.current = onComplete;
  }, [onComplete]);

  useLayoutEffect(() => {
    const dialogElement = dialogRef.current;
    const canvasHost = canvasHostRef.current;
    if (!dialogElement || !canvasHost) return;
    const dialog = dialogElement;
    const host = canvasHost;

    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const controller = new AbortController();
    const started = performance.now();
    const textures = new Set<import('three').Texture>();
    const materials = new Set<import('three').Material>();
    const geometries = new Set<import('three').BufferGeometry>();
    const bitmaps = new Set<ImageBitmap>();
    let renderer: import('three').WebGLRenderer | undefined;
    let resize: (() => void) | undefined;
    let animationFrame = 0;
    let deadline = 0;
    let active = true;
    let graphicsStopped = false;

    const disposeGraphics = () => {
      graphicsStopped = true;
      cancelAnimationFrame(animationFrame);
      if (resize) window.removeEventListener('resize', resize);
      controller.abort();
      if (renderer) {
        renderer.domElement.removeEventListener('webglcontextlost', contextLost);
        renderer.dispose();
        renderer.forceContextLoss();
        renderer.domElement.remove();
        renderer = undefined;
      }
      textures.forEach((texture) => texture.dispose());
      materials.forEach((material) => material.dispose());
      geometries.forEach((geometry) => geometry.dispose());
      bitmaps.forEach((bitmap) => bitmap.close());
      textures.clear();
      materials.clear();
      geometries.clear();
      bitmaps.clear();
      delete dialog.dataset.rendered;
    };

    const cleanup = () => {
      if (!active) return;
      active = false;
      clearTimeout(deadline);
      motion.removeEventListener('change', motionChanged);
      document.removeEventListener('visibilitychange', visibilityChanged);
      preferenceObserver.disconnect();
      disposeGraphics();
      if (dialog.open) dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };

    const finish = () => {
      if (!active) return;
      cleanup();
      completeRef.current();
    };
    finishRef.current = finish;

    const motionChanged = () => {
      if (motion.matches) finish();
    };
    const visibilityChanged = () => {
      if (document.visibilityState === 'hidden') finish();
    };
    const contextLost = (event: Event) => {
      event.preventDefault();
      // The artwork underneath continues the same timeline when a GPU context disappears.
      disposeGraphics();
    };
    const preferenceObserver = new MutationObserver(() => {
      if (document.documentElement.classList.contains('reduce-motion')) finish();
    });

    deadline = window.setTimeout(finish, DURATION);
    motion.addEventListener('change', motionChanged);
    document.addEventListener('visibilitychange', visibilityChanged);
    preferenceObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    if (
      motion.matches ||
      document.documentElement.classList.contains('reduce-motion') ||
      typeof dialog.showModal !== 'function'
    ) {
      finish();
      return cleanup;
    }

    document.body.style.overflow = 'hidden';
    try {
      dialog.showModal();
      skipRef.current?.focus({ preventScroll: true });
    } catch {
      finish();
      return cleanup;
    }

    async function startCinema() {
      try {
        const THREE = await import('three');
        if (!active || graphicsStopped) return;

        renderer = new THREE.WebGLRenderer({
          alpha: false,
          antialias: true,
          powerPreference: 'low-power',
          depth: true,
          stencil: false,
        });
        renderer.setClearColor('#0d0e11', 1);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.domElement.setAttribute('aria-hidden', 'true');
        renderer.domElement.addEventListener('webglcontextlost', contextLost);
        host.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(52, 1, 0.12, 90);
        const panels: import('three').Group[] = [];

        const loadTexture = async (id: string) => {
          const response = await fetch(imageFor(id), { signal: controller.signal });
          if (!response.ok) throw new Error('Artwork unavailable');
          const bitmap = await createImageBitmap(await response.blob(), {
            imageOrientation: 'flipY',
            premultiplyAlpha: 'none',
          });
          if (!active || graphicsStopped) {
            bitmap.close();
            throw new DOMException('Intro closed', 'AbortError');
          }
          bitmaps.add(bitmap);
          const texture = new THREE.Texture(bitmap);
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.flipY = false;
          texture.needsUpdate = true;
          texture.anisotropy = Math.min(renderer?.capabilities.getMaxAnisotropy() ?? 1, 4);
          textures.add(texture);
          return texture;
        };

        const loaded = await Promise.allSettled(WORLDS.map((world) => loadTexture(world.id)));
        if (!active || graphicsStopped) return;
        if (loaded.some((result) => result.status === 'rejected')) {
          disposeGraphics();
          return;
        }

        const planeGeometry = new THREE.PlaneGeometry(1, 1);
        const edgeGeometry = new THREE.BoxGeometry(1, 1, 0.07);
        geometries.add(planeGeometry);
        geometries.add(edgeGeometry);

        WORLDS.forEach((world, index) => {
          const result = loaded[index];
          if (result.status !== 'fulfilled') return;
          const panel = new THREE.Group();
          const frameMaterial = new THREE.MeshBasicMaterial({ color: '#24272d' });
          const edgeMaterial = new THREE.MeshBasicMaterial({ color: world.color });
          const pictureMaterial = new THREE.MeshBasicMaterial({ map: result.value });
          materials.add(frameMaterial);
          materials.add(edgeMaterial);
          materials.add(pictureMaterial);
          const frame = new THREE.Mesh(edgeGeometry, frameMaterial);
          const edge = new THREE.Mesh(planeGeometry, edgeMaterial);
          const picture = new THREE.Mesh(planeGeometry, pictureMaterial);
          frame.scale.set(1.012, 1.022, 1);
          edge.scale.set(1.004, 1.007, 1);
          edge.position.z = 0.036;
          picture.position.z = 0.038;
          panel.add(frame, edge, picture);
          panel.position.z = 2 - index * 5;
          panels.push(panel);
          scene.add(panel);
        });

        let portrait = false;
        resize = () => {
          if (!renderer || !active || graphicsStopped) return;
          const width = host.clientWidth;
          const height = host.clientHeight;
          portrait = width / Math.max(height, 1) < 0.85;
          camera.aspect = width / Math.max(height, 1);
          camera.fov = portrait ? 59 : 52;
          camera.updateProjectionMatrix();
          renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
          renderer.setSize(width, height);
          panels.forEach((panel, index) => {
            const side = index % 2 === 0 ? -1 : 1;
            const frameWidth = portrait ? 6.1 : 6.8;
            const frameHeight = frameWidth / (16 / 9);
            panel.scale.set(frameWidth, frameHeight, 1);
            panel.position.x = portrait ? side * 0.16 : side * (frameWidth / 2 + 0.12);
            panel.position.y = portrait ? -side * (frameHeight / 2 + 0.06) : side * 0.18;
            panel.rotation.y = portrait ? 0 : -side * 0.075;
            panel.rotation.x = portrait ? -side * 0.045 : 0;
          });
        };
        resize();
        window.addEventListener('resize', resize, { passive: true });

        const render = (now: number) => {
          if (!active || graphicsStopped || !renderer) return;
          const elapsed = now - started;
          if (elapsed >= DURATION) {
            finish();
            return;
          }
          const travel = Math.min(elapsed / 2800, 1);
          const eased = travel * travel * (3 - 2 * travel);
          camera.position.set(
            portrait ? 0 : Math.sin(travel * Math.PI * 2) * 0.12,
            portrait ? Math.sin(travel * Math.PI * 2) * 0.04 : 0,
            10.6 - eased * 24.6,
          );
          camera.lookAt(0, 0, camera.position.z - 15);
          try {
            renderer.render(scene, camera);
            dialog.dataset.rendered = 'true';
          } catch {
            disposeGraphics();
            return;
          }
          // The final wordmark is HTML; the GPU can rest as soon as the last shot is gone.
          if (elapsed < 3050) animationFrame = requestAnimationFrame(render);
        };
        animationFrame = requestAnimationFrame(render);
      } catch {
        if (active) disposeGraphics();
      }
    }

    void startCinema();
    return cleanup;
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="cinema-intro"
      aria-label="Заставка FRAME"
      style={{ '--intro-duration': `${DURATION}ms` } as CSSProperties}
      onCancel={(event) => {
        event.preventDefault();
        finishRef.current();
      }}
    >
      <div className="cinema-intro__veil" aria-hidden="true" />
      <div className="cinema-intro__art" aria-hidden="true">
        <div className="cinema-intro__fallback">
          {WORLDS.map((world) => (
            <div
              className="cinema-intro__still"
              key={world.id}
              style={{ '--intro-edge': world.color } as CSSProperties}
            >
              <img
                src={imageFor(world.id)}
                alt=""
                loading="eager"
                decoding="async"
                fetchPriority="high"
                style={{ objectPosition: world.position }}
                onError={(event) => {
                  const fallback = `/assets/${world.id}-backdrop.jpg`;
                  if (event.currentTarget.getAttribute('src') !== fallback) {
                    event.currentTarget.src = fallback;
                  }
                }}
              />
            </div>
          ))}
        </div>
        <div className="cinema-intro__canvas" ref={canvasHostRef} />
      </div>
      <div className="cinema-intro__end" aria-hidden="true">
        <span className="cinema-intro__frame" />
        <span className="cinema-intro__wordmark">FRAME</span>
      </div>
      <button
        ref={skipRef}
        type="button"
        className="cinema-intro__skip"
        onClick={() => finishRef.current()}
        autoFocus
      >
        Пропустить <ChevronRight size={18} strokeWidth={1.7} aria-hidden="true" />
      </button>
    </dialog>
  );
}
