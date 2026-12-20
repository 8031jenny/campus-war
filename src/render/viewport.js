import { Color, PerspectiveCamera, Scene, WebGLRenderer } from 'three';

export function createViewport(container) {
  const scene = new Scene();
  scene.background = new Color(0x101621);

  const camera = new PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(0, 8, 8);
  camera.lookAt(0, 0, 0);

  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  container.append(renderer.domElement);

  function draw() {
    renderer.render(scene, camera);
  }

  function resize() {
    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    draw();
  }

  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();
}
