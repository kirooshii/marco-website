import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const canvas = document.querySelector('canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);

// Studio: softboxes in a dark room. The robot is nearly black, so it is mostly
// these reflections that make its shape readable.
const studio = new THREE.Scene();
studio.background = new THREE.Color(0x15171a);
function softbox(x, y, z, width, height, intensity) {
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  material.color.setScalar(intensity);
  const box = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  box.position.set(x, y, z);
  box.lookAt(0, 0, 0);
  studio.add(box);
}
softbox(0, 6, 0, 8, 5, 9); // overhead
softbox(-7, 2, 3, 3, 7, 6); // left
softbox(7, 2, 1, 2, 7, 12); // right
softbox(0, 1, 8, 8, 3, 4); // front fill
softbox(0, -6, 2, 8, 3, 2); // floor bounce
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(studio, 0.03).texture;

const key = new THREE.DirectionalLight(0xffffff, 2.5);
key.position.set(-3, 5, 4);
const rim = new THREE.DirectionalLight(0xdfe8ff, 6);
rim.position.set(4, 3, -5);
scene.add(key, rim);

// The robot spins around its own centre; the camera and lights stay put.
const robot = new THREE.Group();
robot.rotation.set(0.2, -0.7, 0);
scene.add(robot);

let radius = 1;
function resize() {
  const { clientWidth: width, clientHeight: height } = canvas;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  // Fit the bounding sphere so the robot is never cropped at any angle.
  const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
  const narrowest = Math.min(halfFov, Math.atan(Math.tan(halfFov) * camera.aspect));
  camera.position.z = radius / Math.sin(narrowest);
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const { scene: model } = await new GLTFLoader()
  .setMeshoptDecoder(MeshoptDecoder)
  .loadAsync(import.meta.env.BASE_URL + 'robot.glb');
const sphere = new THREE.Box3().setFromObject(model).getBoundingSphere(new THREE.Sphere());
model.position.sub(sphere.center);
model.traverse(({ material }) => {
  // The lens colour is procedural in Blender, so the GLB export drops it.
  if (material?.name !== '12 | Multi-coated optical lens') return;
  material.color.setRGB(0.58, 0.05, 0.5);
  material.emissive.setRGB(0.2, 0.02, 0.28);
  material.transmission = 0;
});
robot.add(model);
radius = sphere.radius;
resize();

// Turntable: dragging sideways spins the robot around its own vertical axis,
// dragging up or down tilts it. It never rolls, so it always stays upright.
const drag = new THREE.Vector2(); // radians dragged since the last frame
let spinSpeed = 0; // radians per second
let pointer = null;
// Past these the robot stops reading as upright.
const minTilt = THREE.MathUtils.degToRad(-20); // seen from below
const maxTilt = THREE.MathUtils.degToRad(60); // seen from above

function rotate(spin, tilt) {
  robot.rotation.y += spin;
  robot.rotation.x = THREE.MathUtils.clamp(robot.rotation.x + tilt, minTilt, maxTilt);
}

canvas.addEventListener('pointerdown', (event) => {
  if (pointer) return;
  pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', (event) => {
  if (event.pointerId !== pointer?.id) return;
  // Dragging from one side of the robot to the other is half a turn.
  const scale = Math.PI / Math.min(canvas.clientWidth, canvas.clientHeight);
  drag.x += (event.clientX - pointer.x) * scale;
  drag.y += (event.clientY - pointer.y) * scale;
  pointer.x = event.clientX;
  pointer.y = event.clientY;
});
canvas.addEventListener('lostpointercapture', (event) => {
  if (event.pointerId === pointer?.id) pointer = null;
});

const timer = new THREE.Timer();
function frame(now) {
  const seconds = timer.update(now).getDelta();
  rotate(drag.x, drag.y);
  if (pointer && seconds) {
    spinSpeed = THREE.MathUtils.damp(spinSpeed, drag.x / seconds, 20, seconds);
    // Capped so even a hard flick glides less than an eighth of a turn.
    spinSpeed = THREE.MathUtils.clamp(spinSpeed, -3.5, 3.5);
  } else {
    rotate(spinSpeed * seconds, 0);
    spinSpeed *= Math.exp(-5 * seconds);
  }
  drag.set(0, 0);
  renderer.render(scene, camera);
}

// Stop drawing while the robot is scrolled out of view.
new IntersectionObserver(([entry]) => {
  timer.reset();
  renderer.setAnimationLoop(entry.isIntersecting ? frame : null);
}).observe(canvas);
