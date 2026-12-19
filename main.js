import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
// Imported as URLs so they load from any page, including /es/.
import robotUrl from '/robot.glb?url';
import studioUrl from '/studio.bin?url';
import aoUrl from '/robot-ao.bin?url';

const canvas = document.querySelector('canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
// Match the Blender Cycles AgX view transform used in the studio master scene.
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.environmentIntensity = 1.05;
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);

// Direct lights complement the Cycles HDRI with real-time moving shadows and rim accents.
const key = new THREE.DirectionalLight(0xf7faff, 2.2);
key.position.set(-2.6, 5.4, 4.2);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.014;
key.shadow.radius = 2.5;

const rim = new THREE.DirectionalLight(0xd6e6ff, 4.4);
rim.position.set(4.2, 3.6, -5.2);

const sideFill = new THREE.DirectionalLight(0xeef4ff, 0.85);
sideFill.position.set(-5.2, 1.3, 3.4);

scene.add(key, rim, sideFill);

// The robot spins around its own centre; the camera and lights stay put.
const robot = new THREE.Group();
robot.rotation.set(0.2, -0.7, 0);
scene.add(robot);

let radius = 1;
function resize() {
  const { clientWidth: width, clientHeight: height } = canvas;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  // Fit the bounding sphere into the shorter side so the robot is never cropped at
  // any angle. The camera distance stays the same at every window size, so the robot
  // always lines up with the still image (robot.webp) it replaces.
  const halfView = THREE.MathUtils.degToRad(15);
  camera.fov = THREE.MathUtils.radToDeg(
    2 * Math.atan(Math.tan(halfView) / Math.min(camera.aspect, 1)),
  );
  camera.position.z = radius / Math.sin(halfView);
  camera.near = Math.max(0.1, camera.position.z - radius * 2.5);
  camera.far = camera.position.z + radius * 2.5;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// Vertex counts & exact glTF mesh order for per-vertex Cycles ray-traced AO (robot-ao.bin).
const AO_SLICES = [
  ['01 | Black anodized CNC aluminum', 47376],
  ['10 | Clear polycarbonate shield', 432],
  ['11 | Milled acrylic edge', 864],
  ['12 | Multi-coated optical lens', 626],
  ['02 | Matte black structural alloy', 59836],
  ['06 | Brushed silver aluminum', 67856],
  ['07 | Machined stainless steel', 75344],
  ['08 | Deep optical & socket black', 6288],
  ['13 | Front LED illuminator', 896],
  ['09 | Sensor obsidian slate', 432],
  ['05 | Black polyurethane wheel tire', 32256],
  ['03 | Vulcanized black track rubber', 34852],
  ['04 | Molded black tread lugs', 126792],
];

// Material parameters lost during GLB export because Blender procedural roughness/bump
// nodes cannot be serialized to standard glTF (causing glTF to fall back to roughness = 1.0).
const MATERIAL_PRESETS = {
  '01 | Black anodized CNC aluminum': {
    roughness: 0.27,
    metalness: 0.86,
    aoIntensity: 0.82,
    grain: { scale: 240, roughVar: 0.035, bump: 0.0035 },
  },
  '02 | Matte black structural alloy': {
    roughness: 0.44,
    metalness: 0.52,
    aoIntensity: 0.88,
    grain: { scale: 180, roughVar: 0.045, bump: 0.005 },
  },
  '03 | Vulcanized black track rubber': {
    roughness: 0.6,
    metalness: 0.02,
    clearcoat: 0.06,
    clearcoatRoughness: 0.5,
    specularIntensity: 0.46,
    envMapIntensity: 0.82,
    aoIntensity: 0.9,
    grain: { scale: 210, roughVar: 0.06, bump: 0.009 },
  },
  '04 | Molded black tread lugs': {
    roughness: 0.55,
    metalness: 0.03,
    clearcoat: 0.08,
    clearcoatRoughness: 0.46,
    specularIntensity: 0.48,
    envMapIntensity: 0.85,
    aoIntensity: 0.9,
    grain: { scale: 155, roughVar: 0.06, bump: 0.011 },
  },
  '05 | Black polyurethane wheel tire': {
    roughness: 0.38,
    metalness: 0.06,
    clearcoat: 0.08,
    clearcoatRoughness: 0.32,
    specularIntensity: 0.62,
    envMapIntensity: 0.9,
    aoIntensity: 0.88,
  },
  '06 | Brushed silver aluminum': {
    roughness: 0.19,
    metalness: 0.92,
    envMapIntensity: 1.2,
    aoIntensity: 0.78,
    grain: { scale: 380, roughVar: 0.03, bump: 0.0025 },
  },
  '07 | Machined stainless steel': {
    roughness: 0.13,
    metalness: 0.96,
    envMapIntensity: 1.25,
    aoIntensity: 0.76,
  },
  '08 | Deep optical & socket black': {
    roughness: 0.7,
    metalness: 0.1,
    aoIntensity: 0.92,
  },
  '09 | Sensor obsidian slate': {
    roughness: 0.22,
    metalness: 0.3,
    clearcoat: 0.4,
    clearcoatRoughness: 0.1,
    aoIntensity: 0.65,
  },
  '13 | Front LED illuminator': {
    roughness: 0.16,
    metalness: 0.0,
    aoIntensity: 0.35,
  },
};

function enhanceShader(material, { aoIntensity = 0.8, grain = null, metricScale = 1, multiCoatedLens = false }) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uAoIntensity = { value: aoIntensity };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aAo;
        varying float vAo;
        varying vec3 vObjPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vAo = aAo;
        vObjPos = position;`,
      );

    let fragPars = `#include <aomap_pars_fragment>
      varying float vAo;
      varying vec3 vObjPos;
      uniform float uAoIntensity;`;

    if (grain) {
      shader.uniforms.uGrainScale = { value: grain.scale * metricScale };
      shader.uniforms.uRoughVar = { value: grain.roughVar };
      shader.uniforms.uBumpStrength = { value: grain.bump };
      fragPars += `
        uniform float uGrainScale;
        uniform float uRoughVar;
        uniform float uBumpStrength;
        float hash31( vec3 p ) {
          p = fract( p * 0.1031 );
          p += dot( p, p.zyx + 31.32 );
          return fract( ( p.x + p.y ) * p.z );
        }
        float valueNoise3( vec3 x ) {
          vec3 i = floor( x );
          vec3 f = fract( x );
          f = f * f * ( 3.0 - 2.0 * f );
          return mix(
            mix( mix( hash31( i ), hash31( i + vec3( 1, 0, 0 ) ), f.x ),
                 mix( hash31( i + vec3( 0, 1, 0 ) ), hash31( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
            mix( mix( hash31( i + vec3( 0, 0, 1 ) ), hash31( i + vec3( 1, 0, 1 ) ), f.x ),
                 mix( hash31( i + vec3( 0, 1, 1 ) ), hash31( i + vec3( 1, 1, 1 ) ), f.x ), f.y ),
            f.z
          );
        }
        float microNoise3( vec3 p ) {
          return 0.65 * valueNoise3( p ) + 0.35 * valueNoise3( p * 2.07 );
        }`;
    }

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <aomap_pars_fragment>', fragPars)
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        {
          float shapedAo = mix( 0.14, 1.0, smoothstep( 0.0, 0.88, clamp( vAo, 0.0, 1.0 ) ) );
          float ambientOcclusion = ( shapedAo - 1.0 ) * uAoIntensity + 1.0;
          reflectedLight.indirectDiffuse *= ambientOcclusion;
          #if defined( USE_CLEARCOAT )
            float dotNVccAo = saturate( dot( geometryClearcoatNormal, geometryViewDir ) );
            clearcoatSpecularIndirect *= computeSpecularOcclusion( dotNVccAo, ambientOcclusion, material.clearcoatRoughness );
          #endif
          #if defined( USE_ENVMAP ) && defined( STANDARD )
            float dotNVAo = saturate( dot( geometryNormal, geometryViewDir ) );
            reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNVAo, ambientOcclusion, material.roughness );
          #endif
        }`,
      );

    if (grain) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          vec3 grainCoord = vObjPos * uGrainScale;
          float grainFw = length( fwidth( grainCoord ) );
          float grainAtten = 1.0 / ( 1.0 + grainFw * grainFw * 1.6 );
          float nGrain = ( microNoise3( grainCoord ) - 0.5 ) * grainAtten;
          roughnessFactor = clamp( roughnessFactor + nGrain * 2.0 * uRoughVar, 0.04, 0.98 );`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          {
            vec3 surfPos = -vViewPosition;
            vec3 vSigmaX = normalize( dFdx( surfPos ) );
            vec3 vSigmaY = normalize( dFdy( surfPos ) );
            vec3 r1 = cross( vSigmaY, normal );
            vec3 r2 = cross( normal, vSigmaX );
            float fDet = dot( vSigmaX, r1 ) * faceDirection;
            vec2 dHdxy = vec2( dFdx( nGrain ), dFdy( nGrain ) ) * uBumpStrength;
            vec3 vGrad = sign( fDet ) * ( dHdxy.x * r1 + dHdxy.y * r2 );
            if ( abs( fDet ) > 1e-7 ) {
              normal = normalize( abs( fDet ) * normal - vGrad );
            }
          }`,
        );
    }

    if (multiCoatedLens) {
      // Exact Blender Cycles LayerWeight (Facing, blend = 0.42) -> 3-stop AR optical coating ramp
      // (deep sapphire -> vivid magenta-violet -> cyan-teal).
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_physical_fragment>',
        `{
          float dotNVLens = saturate( dot( normal, normalize( vViewPosition ) ) );
          float facingFac = clamp( 1.0 - pow( dotNVLens, 0.84 ), 0.0, 1.0 );
          vec3 cSapphire = vec3( 0.03, 0.05, 0.34 );
          vec3 cMagenta  = vec3( 0.58, 0.05, 0.50 );
          vec3 cCyan     = vec3( 0.06, 0.36, 0.55 );
          vec3 arCoat = facingFac < 0.46
            ? mix( cSapphire, cMagenta, facingFac / 0.46 )
            : mix( cMagenta, cCyan, clamp( ( facingFac - 0.46 ) / ( 0.84 - 0.46 ), 0.0, 1.0 ) );
          diffuseColor.rgb = arCoat;
          totalEmissiveRadiance = arCoat * 0.22;
        }
        #include <lights_physical_fragment>`,
      );
    }
  };
  material.customProgramCacheKey = () =>
    `marco:${aoIntensity}:${grain ? grain.scale : 0}:${multiCoatedLens ? 1 : 0}`;
}

async function loadBakedAO(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const u8 = new Uint8Array(buf);
    const bytes =
      u8[0] === 0x1f && u8[1] === 0x8b && typeof DecompressionStream !== 'undefined'
        ? new Uint8Array(
            await new Response(
              new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip')),
            ).arrayBuffer(),
          )
        : u8;

    const byMaterial = new Map();
    let offset = 0;
    for (const [matName, count] of AO_SLICES) {
      if (offset + count > bytes.length) return null;
      byMaterial.set(matName, bytes.subarray(offset, offset + count));
      offset += count;
    }
    return byMaterial;
  } catch {
    return null;
  }
}

// Studio lighting made ahead of time from studio.hdr: a cube map with one blurrier
// level per roughness step. three.js can build this itself, but then the phone has to
// draw into half-float textures, which some Android phones can't do. The lighting
// comes out black and the robot looks dark. Reading such textures works everywhere.
function studioLighting(buffer) {
  const faces = Array.from({ length: 6 }, () => ({ width: 128, height: 128, mipmaps: [] }));
  let offset = 0;
  for (let size = 128; size >= 8; size /= 2) {
    for (const face of faces) {
      const data = new Uint16Array(buffer, offset, size * size * 4);
      face.mipmaps.push({ width: size, height: size, data });
      offset += data.byteLength;
    }
  }
  const texture = new THREE.CompressedCubeTexture(faces, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.isPMREMTexture = true;
  texture.needsUpdate = true;
  return texture;
}

function makeContactShadowTexture() {
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const ctx = shadowCanvas.getContext('2d');
  const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 126);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.48, 'rgba(0, 0, 0, 0.42)');
  grad.addColorStop(0.78, 'rgba(0, 0, 0, 0.12)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(shadowCanvas);
}

const [{ scene: model }, studio, aoByMaterial] = await Promise.all([
  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(robotUrl),
  fetch(studioUrl).then((response) => response.arrayBuffer()),
  loadBakedAO(aoUrl),
]);

scene.environment = studioLighting(studio);

const box = new THREE.Box3().setFromObject(model);
const sphere = box.getBoundingSphere(new THREE.Sphere());
model.position.sub(sphere.center);

// Fit shadow frustum tightly around the robot's bounding sphere.
const shadowExtent = sphere.radius * 1.12;
key.shadow.camera.left = -shadowExtent;
key.shadow.camera.right = shadowExtent;
key.shadow.camera.top = shadowExtent;
key.shadow.camera.bottom = -shadowExtent;
key.shadow.camera.near = 1;
key.shadow.camera.far = 16;
key.shadow.camera.updateProjectionMatrix();

// Soft studio contact shadow beneath the tracks (fades smoothly if tilted below horizon).
const boxSize = box.getSize(new THREE.Vector3());
const contactShadowMat = new THREE.MeshBasicMaterial({
  map: makeContactShadowTexture(),
  transparent: true,
  opacity: 0.58,
  depthWrite: false,
});
const contactShadow = new THREE.Mesh(
  new THREE.PlaneGeometry(boxSize.x * 1.24, boxSize.z * 1.32),
  contactShadowMat,
);
contactShadow.rotation.x = -Math.PI / 2;
contactShadow.position.set(
  (box.min.x + box.max.x) * 0.5 - sphere.center.x,
  box.min.y - sphere.center.y - 0.006,
  (box.min.z + box.max.z) * 0.5 - sphere.center.z,
);
robot.add(contactShadow);

model.traverse((node) => {
  if (!node.isMesh) return;
  const { material, geometry } = node;
  if (!material) return;

  const matName = material.name;
  const aoSlice = aoByMaterial?.get(matName);
  const hasAo = Boolean(aoSlice && aoSlice.length === geometry.attributes.position.count);
  if (hasAo) {
    // As floats: single-byte vertex data is not reliable on every phone.
    const ao = Float32Array.from(aoSlice, (value) => value / 255);
    geometry.setAttribute('aAo', new THREE.BufferAttribute(ao, 1));
  }

  if (matName === '10 | Clear polycarbonate shield') {
    // Additive specular + minimal alpha attenuation keeps the lens, silver pillars, and
    // sonar icons 100% razor-sharp (zero milky haze) while preserving crisp Fresnel reflections.
    const shieldMat = new THREE.MeshPhysicalMaterial({
      name: matName,
      color: new THREE.Color(0x010204),
      roughness: 0.012,
      metalness: 0,
      ior: 1.58,
      clearcoat: 1,
      clearcoatRoughness: 0.015,
      specularIntensity: 1,
      envMapIntensity: 1.35,
      transparent: true,
      opacity: 0.045,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      side: THREE.DoubleSide,
    });
    node.material = shieldMat;
    node.renderOrder = 2;
    node.castShadow = false;
    node.receiveShadow = false;
    return;
  }

  if (matName === '11 | Milled acrylic edge') {
    // Frosted/machined chamfered acrylic outer rim around the clear polycarbonate window.
    const rimMat = new THREE.MeshPhysicalMaterial({
      name: matName,
      color: new THREE.Color(0x161d26),
      roughness: 0.1,
      metalness: 0.04,
      ior: 1.56,
      clearcoat: 1,
      clearcoatRoughness: 0.025,
      specularIntensity: 1.15,
      envMapIntensity: 1.5,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      side: THREE.DoubleSide,
    });
    node.material = rimMat;
    node.renderOrder = 3;
    node.castShadow = false;
    node.receiveShadow = false;
    return;
  }

  node.castShadow = true;
  node.receiveShadow = true;

  if (matName === '12 | Multi-coated optical lens') {
    material.metalness = 0.72;
    material.roughness = 0.035;
    material.transmission = 0; // Opaque so it renders inside the polycarbonate shield's transmission pass
    if ('iridescence' in material) {
      material.iridescence = 0.55;
      material.iridescenceIOR = 1.45;
      material.iridescenceThicknessRange = [220, 460];
    }
    enhanceShader(material, {
      aoIntensity: hasAo ? 0.55 : 0,
      multiCoatedLens: true,
    });
    material.needsUpdate = true;
    return;
  }

  const preset = MATERIAL_PRESETS[matName];
  if (preset) {
    material.roughness = preset.roughness;
    material.metalness = preset.metalness;
    if (preset.envMapIntensity !== undefined) {
      material.envMapIntensity = preset.envMapIntensity;
    }
    if (preset.specularIntensity !== undefined && 'specularIntensity' in material) {
      material.specularIntensity = preset.specularIntensity;
    }
    if (preset.clearcoat !== undefined && 'clearcoat' in material) {
      material.clearcoat = preset.clearcoat;
      material.clearcoatRoughness = preset.clearcoatRoughness;
    }
    enhanceShader(material, {
      aoIntensity: hasAo ? preset.aoIntensity : 0,
      grain: preset.grain ?? null,
      metricScale: Math.abs(node.scale.x) || 1,
    });
    material.needsUpdate = true;
  } else if (hasAo) {
    enhanceShader(material, { aoIntensity: 0.8 });
    material.needsUpdate = true;
  }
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
  // Smoothly fade the studio floor shadow if tilted below horizontal to inspect underside treads.
  contactShadowMat.opacity = 0.58 * THREE.MathUtils.smoothstep(robot.rotation.x, minTilt * 0.85, 0.04);
  renderer.render(scene, camera);
}

// The 3D robot is ready: draw it and take the still image away in the same step.
renderer.render(scene, camera);
document.querySelector('.poster').remove();

// Stop drawing while the robot is scrolled out of view.
new IntersectionObserver(([entry]) => {
  timer.reset();
  renderer.setAnimationLoop(entry.isIntersecting ? frame : null);
}).observe(canvas);
