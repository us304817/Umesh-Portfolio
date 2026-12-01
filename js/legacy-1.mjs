
  /* ---------------------------------------------------------
     The scene: a night launch, then Earth orbit, then deep space.
     --------------------------------------------------------- */
  import * as THREE from 'three';
  import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
  import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
  import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
  import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
  import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

  const canvas = document.getElementById('sky-canvas');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  } catch (err) {
    document.body.classList.add('no-webgl');
    window.dispatchEvent(new Event('sky-ready'));
    throw err;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.autoClear = false;

  const mobile = window.innerWidth < 760;

  /* --- background gradient + ground silhouette --- */
  const bgScene = new THREE.Scene();
  const bgCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const skyUniforms = {
    uTop: { value: new THREE.Color('#04060e') },
    uBot: { value: new THREE.Color('#101c3d') },
    uGround: { value: 1.0 }
  };

  bgScene.add(new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      depthTest: false, depthWrite: false,
      vertexShader: `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: `
        uniform vec3 uTop; uniform vec3 uBot; uniform float uGround;
        varying vec2 vUv;
        float ridge(float x) {
          return 0.050 + 0.028 * sin(x * 6.0 + 0.5)
               + 0.016 * sin(x * 13.0 + 2.0) + 0.009 * sin(x * 27.0 + 4.0);
        }
        void main() {
          vec3 col = mix(uBot, uTop, pow(vUv.y, 0.8));
          float d = distance(vUv, vec2(0.5, -0.02));
          col += uGround * vec3(0.32, 0.46, 0.85) * smoothstep(0.7, 0.0, d) * 0.30;
          float h = ridge(vUv.x) * uGround;
          float g = smoothstep(h, h - 0.004, vUv.y);
          col = mix(col, vec3(0.008, 0.012, 0.026), g * uGround);
          float n = fract(sin(dot(vUv * 900.0, vec2(12.9898, 78.233))) * 43758.5453);
          gl_FragColor = vec4(col + (n - 0.5) * 0.006, 1.0);
        }
      `
    })
  ));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 1, 6000);

  scene.add(new THREE.AmbientLight(0x8fb4ff, 0.75));
  const keyLight = new THREE.DirectionalLight(0xffffff, 3.0);
  keyLight.position.set(-1, 0.9, 0.8);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0x8fcaff, 1.1);
  rimLight.position.set(1, -0.3, -0.6);
  scene.add(rimLight);

  function discTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0.0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.85)');
    g.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }
  const disc = discTexture();

  /* ---------------------------------------------------------
     Procedural Earth. Value-noise fbm decides land vs ocean, a second
     octave set picks the biome colour, and latitude adds ice caps.
     --------------------------------------------------------- */
  function makeNoise(seed) {
    const perm = new Uint8Array(512);
    let s = seed;
    const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; }
    for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

    const fade = t => t * t * (3 - 2 * t);
    // value noise on a wrapping grid, so the texture tiles horizontally
    return function noise(x, y, wrap) {
      const xi = Math.floor(x), yi = Math.floor(y);
      const xf = x - xi, yf = y - yi;
      const u = fade(xf), v = fade(yf);
      const at = (a, b) => {
        const ax = ((a % wrap) + wrap) % wrap;
        return perm[(perm[(ax + perm[b & 255]) & 255] + b) & 255] / 255;
      };
      const n00 = at(xi, yi),     n10 = at(xi + 1, yi);
      const n01 = at(xi, yi + 1), n11 = at(xi + 1, yi + 1);
      return (n00 * (1 - u) + n10 * u) * (1 - v) + (n01 * (1 - u) + n11 * u) * v;
    };
  }

  function earthTextures() {
    const W = 1024, H = 512;
    const land = document.createElement('canvas'); land.width = W; land.height = H;
    const cloud = document.createElement('canvas'); cloud.width = W; cloud.height = H;
    const lctx = land.getContext('2d'), cctx = cloud.getContext('2d');
    const limg = lctx.createImageData(W, H), cimg = cctx.createImageData(W, H);

    const nA = makeNoise(1337), nB = makeNoise(9021), nC = makeNoise(4477);

    const fbm = (fn, x, y, wrap, oct) => {
      let v = 0, amp = 0.5, f = 1;
      for (let i = 0; i < oct; i++) {
        v += fn(x * f, y * f, wrap * f) * amp;
        amp *= 0.5; f *= 2;
      }
      return v;
    };

    const BASE = 8;   // grid cells across at octave 0

    for (let y = 0; y < H; y++) {
      const lat = y / H;                       // 0 = north pole
      // squash toward the poles so continents don't smear
      const yy = (lat - 0.5) * 2;
      for (let x = 0; x < W; x++) {
        const u = x / W;
        const gx = u * BASE, gy = lat * BASE * 0.5;
        let h = fbm(nA, gx, gy, BASE, 5);
        // pull height down near the equator edges so oceans dominate
        h = h * 1.25 - 0.30 - Math.abs(yy) * 0.10;

        const i = (y * W + x) * 4;
        let r, g, b;

        // ocean colour, always computed so we can blend the shoreline into it
        const deep = Math.min(1, Math.max(0, (0.30 - h) * 3.2));
        const or_ = 12 + (1 - deep) * 26;
        const og = 54 + (1 - deep) * 60;
        const ob = 104 + (1 - deep) * 62;

        if (h > 0.27) {
          const dry = fbm(nB, gx * 2.2, gy * 2.2, BASE * 2, 3);
          if (h > 0.50) { r = 128; g = 122; b = 104; }           // highland
          else if (dry > 0.55) { r = 176; g = 152; b = 96; }     // arid
          else { r = 58; g = 104; b = 52; }                      // vegetation
          const shade = 0.82 + fbm(nC, gx * 5, gy * 5, BASE * 5, 2) * 0.36;
          r *= shade; g *= shade; b *= shade;
          // feather the coast over a band of height rather than cutting it
          // hard, which was giving the continents jagged, spiky edges
          const coast = Math.min(1, (h - 0.27) / 0.05);
          const e = coast * coast * (3 - 2 * coast);
          r = or_ * (1 - e) + r * e;
          g = og  * (1 - e) + g * e;
          b = ob  * (1 - e) + b * e;
        } else {
          r = or_; g = og; b = ob;
        }

        // ice caps
        const ice = Math.max(0, (Math.abs(yy) - 0.80) / 0.20);
        if (ice > 0) {
          const t = Math.min(1, ice * 1.4);
          r = r * (1 - t) + 236 * t;
          g = g * (1 - t) + 242 * t;
          b = b * (1 - t) + 250 * t;
        }

        limg.data[i] = r; limg.data[i + 1] = g; limg.data[i + 2] = b; limg.data[i + 3] = 255;

        // clouds: separate fbm, thinned at the poles
        let c = fbm(nB, gx * 1.7 + 40, gy * 1.7, BASE * 1.7, 4);
        c = Math.max(0, c * 1.7 - 0.62) * (1 - Math.abs(yy) * 0.45);
        cimg.data[i] = 255; cimg.data[i + 1] = 255; cimg.data[i + 2] = 255;
        cimg.data[i + 3] = Math.min(255, c * 420);
      }
    }

    lctx.putImageData(limg, 0, 0);
    cctx.putImageData(cimg, 0, 0);

    const lt = new THREE.CanvasTexture(land);
    const ct = new THREE.CanvasTexture(cloud);
    lt.colorSpace = THREE.SRGBColorSpace;
    lt.wrapS = ct.wrapS = THREE.RepeatWrapping;
    return { landTex: lt, cloudTex: ct };
  }

  const { landTex, cloudTex } = earthTextures();

  /* --- starfield --- */
  const STAR_COUNT = mobile ? 2600 : 7000;
  const FIELD_DEPTH = 3000;
  const starPos = new Float32Array(STAR_COUNT * 3);
  const starCol = new Float32Array(STAR_COUNT * 3);
  const tint = new THREE.Color();

  for (let i = 0; i < STAR_COUNT; i++) {
    const r = 140 + Math.random() * 1100;
    const a = Math.random() * Math.PI * 2;
    starPos[i * 3]     = Math.cos(a) * r;
    starPos[i * 3 + 1] = Math.sin(a) * r * 0.8;
    starPos[i * 3 + 2] = -Math.random() * FIELD_DEPTH;
    const roll = Math.random();
    if (roll > 0.86)      tint.set('#8fcaff');
    else if (roll > 0.78) tint.set('#ffd9b8');
    else                  tint.set('#ffffff');
    tint.toArray(starCol, i * 3);
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
  const starMat = new THREE.PointsMaterial({
    size: 5, map: disc, vertexColors: true, transparent: true, opacity: 0.35,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true
  });
  scene.add(new THREE.Points(starGeo, starMat));

  /* --- drifting dust, close to camera, for a sense of speed --- */
  const DUST = mobile ? 260 : 600;
  const dustPos = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) {
    dustPos[i * 3]     = (Math.random() - 0.5) * 900;
    dustPos[i * 3 + 1] = (Math.random() - 0.5) * 700;
    dustPos[i * 3 + 2] = -Math.random() * 900;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    size: 2.4, map: disc, color: 0xbcd8ff, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  scene.add(dust);

  /* --- nebulae --- */
  const nebulaGroup = new THREE.Group();
  const nebulaMats = [];
  ['#3b86ff', '#7c5cff', '#2f6fe0', '#ff9ec7', '#5aa6ff'].forEach((hex, i) => {
    const mat = new THREE.SpriteMaterial({
      map: disc, color: new THREE.Color(hex), transparent: true, opacity: 0,
      depthWrite: false, blending: THREE.AdditiveBlending
    });
    const sprite = new THREE.Sprite(mat);
    const s = 600 + Math.random() * 800;
    sprite.scale.set(s, s, 1);
    sprite.position.set((Math.random() - 0.5) * 1300, (Math.random() - 0.5) * 800, -600 - i * 400);
    sprite.userData.drift = 0.15 + Math.random() * 0.35;
    nebulaMats.push(mat);
    nebulaGroup.add(sprite);
  });
  scene.add(nebulaGroup);

  /* --- Earth --- */
  const home = new THREE.Group();
  const homeSurface = new THREE.Mesh(
    // high segment count: at this radius the limb fills the screen, and a
      // coarser sphere showed visible facets along the horizon
      new THREE.SphereGeometry(900, 192, 128),
    new THREE.MeshStandardMaterial({
      map: landTex, roughness: 0.92, metalness: 0.02,
      transparent: true, opacity: 0
    })
  );
  home.add(homeSurface);

  const homeClouds = new THREE.Mesh(
    new THREE.SphereGeometry(912, 128, 96),
    new THREE.MeshStandardMaterial({
      map: cloudTex, transparent: true, opacity: 0,
      roughness: 1, metalness: 0, depthWrite: false
    })
  );
  home.add(homeClouds);

  home.position.set(0, -1150, -700);
  home.rotation.z = 0.41;          // axial tilt
  scene.add(home);

  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(58, 32, 24),
    new THREE.MeshStandardMaterial({ color: 0x9aa6bd, roughness: 1, metalness: 0, transparent: true, opacity: 0 })
  );
  scene.add(moon);

  /* --- satellites --- */
  const satellites = [];
  function makeSatellite(scale) {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xd7e2f5, roughness: 0.4, metalness: 0.6, transparent: true, opacity: 0 });
    const panelMat = new THREE.MeshStandardMaterial({ color: 0x1e3f8f, roughness: 0.3, metalness: 0.5, transparent: true, opacity: 0 });
    g.add(new THREE.Mesh(new THREE.BoxGeometry(14, 14, 20), bodyMat));
    [-1, 1].forEach(s => {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(30, 0.8, 13), panelMat);
      panel.position.x = s * 23;
      g.add(panel);
    });
    const dish = new THREE.Mesh(new THREE.SphereGeometry(6, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), bodyMat);
    dish.position.y = 9; dish.rotation.x = -0.5;
    g.add(dish);
    g.scale.setScalar(scale);
    scene.add(g);
    satellites.push(g);
  }
  makeSatellite(0.5); makeSatellite(0.34); makeSatellite(0.62);

  /* ---------------------------------------------------------
     The launch vehicle. A lathed ogive hull with a painted skin,
     an interstage, grid fins, landing legs and a nozzle cluster —
     rather than a cone stuck on a tube.
     --------------------------------------------------------- */
  function hullTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 1024;
    const ctx = c.getContext('2d');

    // base coat with cross-barrel shading so the cylinder never looks flat
    const g = ctx.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0.00, '#8f9aab');
    g.addColorStop(0.28, '#f4f7fb');
    g.addColorStop(0.55, '#ffffff');
    g.addColorStop(0.82, '#c9d2df');
    g.addColorStop(1.00, '#79828f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 1024);

    // v runs bottom(0) -> top(1); canvas y is inverted
    const band = (v0, v1, fill) => {
      ctx.fillStyle = fill;
      ctx.fillRect(0, (1 - v1) * 1024, 256, (v1 - v0) * 1024);
    };

    band(0.000, 0.055, '#1c222c');   // scorched engine skirt
    band(0.055, 0.062, '#6f7886');   // separation ring
    band(0.435, 0.492, '#1c222c');   // interstage
    band(0.492, 0.498, '#6f7886');
    band(0.905, 0.912, '#2f6fe0');   // slim accent stripe below the fairing

    // fine panel seams — low contrast, just enough to read as hardware
    ctx.strokeStyle = 'rgba(110,124,145,0.30)';
    ctx.lineWidth = 1;
    for (let x = 16; x < 256; x += 32) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 1024); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(110,124,145,0.16)';
    for (let y = 0; y < 1024; y += 58) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
    }

    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  }

  const rocket = new THREE.Group();

  /* Hull: one lathed profile from the boat-tail up through an ogive nose,
     so the silhouette is a single continuous curve rather than a cone
     balanced on a tube. */
  const R = 6.0;
  const profile = [
    new THREE.Vector2(0.01, -48),
    new THREE.Vector2(R * 0.80, -47.4),
    new THREE.Vector2(R * 0.96, -45),
    new THREE.Vector2(R, -42),
    new THREE.Vector2(R, 24)
  ];
  // ogive nose — the radius falls away on a curve, not a straight taper
  for (let i = 1; i <= 16; i++) {
    const t = i / 16;
    profile.push(new THREE.Vector2(R * Math.pow(Math.cos(t * Math.PI * 0.5), 0.55), 24 + t * 32));
  }
  profile.push(new THREE.Vector2(0.01, 57));

  const hull = new THREE.Mesh(
    new THREE.LatheGeometry(profile, 96),
    new THREE.MeshStandardMaterial({ map: hullTexture(), roughness: 0.34, metalness: 0.42 })
  );
  rocket.add(hull);

  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1b212b, roughness: 0.42, metalness: 0.8 });
  const finMat    = new THREE.MeshStandardMaterial({ color: 0xe8edf5, roughness: 0.38, metalness: 0.45 });

  /* Four swept fins from a real tapered silhouette. The previous version
     used box slabs, which read as rectangles bolted onto the side. */
  const finShape = new THREE.Shape();
  finShape.moveTo(R - 0.6, -26);
  finShape.lineTo(R - 0.6, -46);
  finShape.lineTo(R + 9.5, -49);
  finShape.lineTo(R + 9.5, -40);
  finShape.lineTo(R - 0.6, -30);
  finShape.closePath();

  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.9, bevelEnabled: false });
  finGeo.translate(0, 0, -0.45);          // centre the thickness on the radius

  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(finGeo, finMat);
    fin.rotation.y = (i / 4) * Math.PI * 2;
    rocket.add(fin);
  }

  /* One flared engine bell, lathed, instead of a cluster of stubby cylinders. */
  const bellProfile = [
    new THREE.Vector2(1.5, -47.5),
    new THREE.Vector2(1.9, -49.5),
    new THREE.Vector2(2.7, -51.5),
    new THREE.Vector2(3.8, -53.5),
    new THREE.Vector2(5.1, -55.4),
    new THREE.Vector2(5.6, -56.2)
  ];
  rocket.add(new THREE.Mesh(
    new THREE.LatheGeometry(bellProfile, 48),
    new THREE.MeshStandardMaterial({ color: 0x2a3140, roughness: 0.3, metalness: 0.95, side: THREE.DoubleSide })
  ));

  // a collar where the bell meets the boat-tail
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 1.6, 2.2, 32), darkMetal);
  collar.position.y = -47;
  rocket.add(collar);

  /* flame: a hot white core, an orange envelope, and a long faint plume */
  const flameMats = [];
  function makeFlame(radius, length, color, opacity) {
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false
    });
    const m = new THREE.Mesh(new THREE.ConeGeometry(radius, length, 32, 1, true), mat);
    m.rotation.x = Math.PI;
    m.position.y = -57 - length / 2;
    rocket.add(m);
    flameMats.push({ mesh: m, mat, base: opacity, length });
    return m;
  }
  makeFlame(6.2, 92, 0xff7a2a, 0.26);   // outer plume
  makeFlame(4.0, 46, 0xffb04d, 0.70);   // envelope
  makeFlame(2.0, 24, 0xdff0ff, 0.95);   // core

  scene.add(rocket);

  /* --- exhaust plume: a recycled pool of additive puffs --- */
  const puffs = [];
  for (let i = 0; i < 22; i++) {
    const mat = new THREE.SpriteMaterial({
      map: disc, color: 0xffcfa0, transparent: true, opacity: 0,
      depthWrite: false, blending: THREE.AdditiveBlending
    });
    const sprite = new THREE.Sprite(mat);
    scene.add(sprite);
    puffs.push({ sprite, mat, life: 0, vy: 0, vx: 0, size: 20 });
  }
  let puffCursor = 0, puffTimer = 0;

  function emitPuff(x, y, z) {
    const p = puffs[puffCursor];
    puffCursor = (puffCursor + 1) % puffs.length;
    p.sprite.position.set(x + (Math.random() - 0.5) * 12, y, z + (Math.random() - 0.5) * 12);
    p.size = 15 + Math.random() * 13;
    p.vy = -1.8 - Math.random() * 1.5;
    p.vx = (Math.random() - 0.5) * 1.6;
    p.life = 1;
  }

  /* --- outer planets --- */
  const planets = [];
  function addPlanet({ radius, color, x, y, dist, appear, ring, ringColor, spin }) {
    const group = new THREE.Group();
    group.position.set(x, y, 0);   // z is set each frame, relative to the camera
    const surface = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 48, 32),
      new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.1, transparent: true, opacity: 0 })
    );
    group.add(surface);
    const wire = new THREE.Mesh(
      new THREE.IcosahedronGeometry(radius * 1.02, 3),
      new THREE.MeshBasicMaterial({ color: 0xbcd8ff, wireframe: true, transparent: true, opacity: 0 })
    );
    group.add(wire);
    let ringMesh = null;
    if (ring) {
      ringMesh = new THREE.Mesh(
        new THREE.RingGeometry(radius * 1.45, radius * 2.1, 96),
        new THREE.MeshBasicMaterial({ color: ringColor, side: THREE.DoubleSide, transparent: true, opacity: 0, wireframe: true })
      );
      ringMesh.rotation.set(1.15, 0.2, 0);
      group.add(ringMesh);
    }
    scene.add(group);
    planets.push({ group, surface, wire, ringMesh, appear, dist, spin: spin || 0.0009 });
  }

  /* `dist` is held constant ahead of the camera. The camera flies ~1800
     units forward over the page, so a planet parked at a fixed z would be
     approached and end up filling half the screen. */
  /* Pushed out toward the edges and kept dim: they used to sit right behind
     the constellation's star labels and the readout line. */
  addPlanet({ radius: 150, color: 0x2b4a86, x: 1620, y: -300, dist: 2700, appear: 0.50,
              ring: true, ringColor: 0xb39dff, spin: 0.0011 });
  addPlanet({ radius: 70,  color: 0x7a4a5e, x: -1480, y:  460, dist: 2500, appear: 0.60, spin: 0.0016 });
  addPlanet({ radius: 240, color: 0x1d3358, x: -1900, y: -620, dist: 3400, appear: 0.68, spin: 0.0006 });
  addPlanet({ radius: 52,  color: 0x4a6f8a, x: 1560, y:  560, dist: 2200, appear: 0.76, spin: 0.0022 });
  addPlanet({ radius: 100, color: 0x6b4a2e, x: -1320, y: -460, dist: 1900, appear: 0.84, spin: 0.0019 });

  /* ---------------------------------------------------------
     Project worlds.

     Each project is a real lit sphere, drawn in its own orthographic
     scene where one unit is one CSS pixel. Every frame we read the
     project card's slot rect and move the sphere to match, so the
     geometry tracks the DOM exactly — layout stays CSS's job, the
     shading stays WebGL's.
     --------------------------------------------------------- */
  const projScene = new THREE.Scene();
  let projCamera = new THREE.OrthographicCamera(
    -window.innerWidth / 2, window.innerWidth / 2,
    window.innerHeight / 2, -window.innerHeight / 2, -4000, 4000);

  projScene.add(new THREE.AmbientLight(0x9fb6d8, 0.55));
  const projKey = new THREE.DirectionalLight(0xfff4e8, 3.1);
  projKey.position.set(-0.55, 0.62, 0.9);
  projScene.add(projKey);
  const projRim = new THREE.DirectionalLight(0x6fa8ff, 1.35);
  projRim.position.set(0.85, -0.35, -0.5);
  projScene.add(projRim);

  /* --- procedural surfaces, drawn on a canvas that wraps in u --- */
  function worldTexture(spec) {
    const W = 1024, H = 512;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d');

    // latitude base: poles darker, equator lit
    const g = x.createLinearGradient(0, 0, 0, H);
    spec.base.forEach((col, i) => g.addColorStop(i / (spec.base.length - 1), col));
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);

    // anything drawn near an edge is repeated on the far side so the
    // texture wraps seamlessly around the sphere
    const wrapped = (fn) => { fn(0); fn(-W); fn(W); };

    // soft mottling — irregular, low contrast
    for (let i = 0; i < spec.mottle; i++) {
      const mx = Math.random() * W, my = Math.random() * H;
      const rx = 40 + Math.random() * 190, ry = 16 + Math.random() * 70;
      const tint = spec.mottleColors[(Math.random() * spec.mottleColors.length) | 0];
      wrapped(off => {
        const rg = x.createRadialGradient(mx + off, my, 0, mx + off, my, rx);
        rg.addColorStop(0, tint);
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        x.save();
        x.globalAlpha = 0.10 + Math.random() * 0.22;
        x.translate(mx + off, my);
        x.scale(1, ry / rx);
        x.translate(-(mx + off), -my);
        x.fillStyle = rg;
        x.fillRect(mx + off - rx, my - rx, rx * 2, rx * 2);
        x.restore();
      });
    }

    // latitude belts for the gas giants
    if (spec.bands) {
      for (let i = 0; i < spec.bands.count; i++) {
        const y = Math.random() * H;
        const th = 6 + Math.random() * 26;
        x.globalAlpha = 0.06 + Math.random() * 0.16;
        x.fillStyle = spec.bands.colors[(Math.random() * spec.bands.colors.length) | 0];
        x.beginPath();
        x.ellipse(W / 2, y, W, th, 0, 0, Math.PI * 2);
        x.fill();
      }
      x.globalAlpha = 1;
    }

    // impact craters: dark bowl, lit rim on the sun side
    for (let i = 0; i < spec.craters; i++) {
      const cx = Math.random() * W;
      // keep them off the poles, where the mapping pinches
      const cy = H * (0.18 + Math.random() * 0.64);
      const r = 6 + Math.random() * 26;
      wrapped(off => {
        x.save();
        x.globalAlpha = 0.55;
        x.fillStyle = 'rgba(0,0,0,0.85)';
        x.beginPath(); x.ellipse(cx + off, cy, r, r * 0.72, 0, 0, Math.PI * 2); x.fill();
        x.globalAlpha = 0.5;
        x.strokeStyle = spec.rim;
        x.lineWidth = Math.max(1, r * 0.16);
        x.beginPath(); x.ellipse(cx + off, cy - r * 0.08, r, r * 0.72, 0, Math.PI * 1.05, Math.PI * 2.0); x.stroke();
        x.restore();
      });
    }

    // a named storm, if this world has one
    if (spec.storm) {
      const sx = W * spec.storm.x, sy = H * spec.storm.y;
      wrapped(off => {
        const rg = x.createRadialGradient(sx + off, sy, 0, sx + off, sy, spec.storm.r);
        rg.addColorStop(0, spec.storm.hot);
        rg.addColorStop(0.55, spec.storm.cool);
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        x.save();
        x.translate(sx + off, sy); x.scale(1, 0.45); x.translate(-(sx + off), -sy);
        x.fillStyle = rg;
        x.fillRect(sx + off - spec.storm.r, sy - spec.storm.r, spec.storm.r * 2, spec.storm.r * 2);
        x.restore();
      });
    }

    // polar caps
    if (spec.caps) {
      [[0, 1], [H, -1]].forEach(([edge, dir]) => {
        const cg = x.createLinearGradient(0, edge, 0, edge + dir * H * 0.16);
        cg.addColorStop(0, spec.caps);
        cg.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = cg;
        x.fillRect(0, Math.min(edge, edge + dir * H * 0.16), W, H * 0.16);
      });
    }

    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  }

  function ringTexture(color) {
    const W = 512, c = document.createElement('canvas');
    c.width = W; c.height = 8;
    const x = c.getContext('2d');
    for (let i = 0; i < W; i++) {
      const t = i / W;
      // a few darker gaps, like real ring divisions
      const gap = Math.abs(Math.sin(t * 9.1)) < 0.16 || Math.abs(t - 0.63) < 0.02;
      x.globalAlpha = gap ? 0.05 : 0.30 + 0.45 * Math.abs(Math.sin(t * 23.0));
      x.fillStyle = color;
      x.fillRect(i, 0, 1, 8);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  /* Surfaces are keyed to each project's own site palette. */
  const WORLD_SPECS = {
    // Streamlit app: white UI with coral accents -> pale, rusted, cratered, gold moon
    cup: {
      base: ['#e9e2d6', '#d8c3ab', '#b9866a', '#8d5a44', '#c7ab94'],
      mottleColors: ['rgba(238,98,70,0.55)', 'rgba(120,60,40,0.5)', 'rgba(255,236,214,0.4)'],
      mottle: 26, craters: 30, rim: 'rgba(255,240,225,0.8)',
      caps: 'rgba(255,253,250,0.92)', tilt: 0.22,
      moon: { color: '#eab308', size: 0.2, dist: 1.8 }
    },
    // Wordle: near-black board, grey tiles, green and gold hits -> charcoal
    // world flecked green and gold, a green moon
    wordle: {
      base: ['#4a4a4d', '#333335', '#232325', '#18181a', '#3a3a3c'],
      mottleColors: ['rgba(106,170,100,0.6)', 'rgba(201,180,88,0.55)', 'rgba(129,131,132,0.45)'],
      mottle: 30, craters: 28, rim: 'rgba(215,218,220,0.7)', tilt: -0.16,
      moon: { color: '#6aaa64', size: 0.22, dist: 1.75 }
    },
    // Drum kit: crimson drum shells, hot pink letters, ice-white drum heads
    // -> crimson giant with silver belts, a pink storm, an ice moon
    drum: {
      base: ['#de4a64', '#b8143f', '#930f33', '#740c29', '#c42a4e'],
      mottleColors: ['rgba(218,4,99,0.45)', 'rgba(219,237,243,0.35)', 'rgba(60,8,20,0.5)'],
      mottle: 22, craters: 6, rim: 'rgba(219,237,243,0.6)',
      bands: { count: 18, colors: ['rgba(219,237,243,0.4)', 'rgba(200,200,206,0.35)', 'rgba(90,10,30,0.4)'] },
      storm: { x: 0.34, y: 0.46, r: 110, hot: 'rgba(255,200,225,0.9)', cool: 'rgba(218,4,99,0.75)' },
      tilt: 0.3,
      moon: { color: '#dbedf3', size: 0.18, dist: 1.85 }
    },
    // Weather app: navy with bright blue -> ice giant, belts, a cyclone
    weather: {
      base: ['#7fb4e8', '#3f7fc6', '#1b4f96', '#123a72', '#5a92cf'],
      mottleColors: ['rgba(220,240,255,0.45)', 'rgba(20,60,120,0.55)', 'rgba(120,190,255,0.4)'],
      mottle: 26, craters: 0, rim: 'rgba(255,255,255,0.5)',
      bands: { count: 26, colors: ['rgba(200,230,255,0.4)', 'rgba(16,48,104,0.5)'] },
      storm: { x: 0.36, y: 0.42, r: 105, hot: 'rgba(245,252,255,0.95)', cool: 'rgba(110,180,255,0.6)' },
      tilt: -0.24
    },
    // QR generator: dark maroon card on black, cream inputs -> blood-red
    // rocky world, black scars, cream ring
    qr: {
      base: ['#a03a3a', '#7a1c1c', '#5e0e0e', '#3e0909', '#8a2a2a'],
      mottleColors: ['rgba(20,4,4,0.6)', 'rgba(170,60,60,0.5)', 'rgba(255,247,247,0.22)'],
      mottle: 24, craters: 26, rim: 'rgba(255,220,220,0.6)', tilt: -0.3
    },
    // Shift scheduler: cream grid with teal and blue -> banded, ordered rows
    shift: {
      base: ['#f3efe3', '#cfe9df', '#1a9f78', '#14775b', '#9fd6c3'],
      mottleColors: ['rgba(42,120,214,0.42)', 'rgba(251,250,246,0.5)', 'rgba(20,60,50,0.45)'],
      mottle: 18, craters: 4, rim: 'rgba(255,255,250,0.7)',
      bands: { count: 20, colors: ['rgba(251,250,246,0.38)', 'rgba(42,120,214,0.3)'] },
      tilt: 0.12
    }
  };

  const worlds = [];

  function buildWorlds() {
    document.querySelectorAll('.planet-slot').forEach(slot => {
      const key = (slot.dataset.world || '').replace('p-', '');
      const spec = WORLD_SPECS[key];
      if (!spec) return;

      const group = new THREE.Group();
      group.rotation.z = spec.tilt || 0;

      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(1, 72, 48),
        new THREE.MeshStandardMaterial({ map: worldTexture(spec), roughness: 0.88, metalness: 0.04 })
      );
      group.add(sphere);

      const card = slot.closest('.planet-card');
      const ringColor = card && getComputedStyle(card).getPropertyValue('--ring').trim();
      if (ringColor) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(1.42, 2.15, 128, 1),
          new THREE.MeshBasicMaterial({
            map: ringTexture(ringColor), color: 0xffffff, side: THREE.DoubleSide,
            transparent: true, opacity: 0.75, depthWrite: false
          })
        );
        // map the strip across the ring's radius so the divisions read
        const uv = ring.geometry.attributes.uv, pos = ring.geometry.attributes.position;
        for (let i = 0; i < uv.count; i++) {
          const r = Math.hypot(pos.getX(i), pos.getY(i));
          uv.setXY(i, (r - 1.42) / 0.73, 0.5);
        }
        uv.needsUpdate = true;
        ring.rotation.x = Math.PI / 2 - 0.34;
        group.add(ring);
      }

      let orbit = null;
      if (spec.moon) {
        orbit = new THREE.Group();
        orbit.rotation.set(0.42, Math.random() * Math.PI * 2, -0.25);
        const moon = new THREE.Mesh(
          new THREE.SphereGeometry(spec.moon.size, 32, 24),
          new THREE.MeshStandardMaterial({
            map: worldTexture({
              base: [spec.moon.color, spec.moon.color],
              mottleColors: ['rgba(0,0,0,0.35)', 'rgba(255,255,255,0.35)'],
              mottle: 12, craters: 16, rim: 'rgba(255,255,255,0.6)'
            }),
            roughness: 0.95, metalness: 0
          })
        );
        moon.position.x = spec.moon.dist;
        orbit.add(moon);
        group.add(orbit);
      }

      projScene.add(group);

      const w = { slot, group, sphere, orbit, spin: 0.0016 + Math.random() * 0.0014, hover: 0, hoverT: 0 };
      if (card) {
        card.addEventListener('pointerenter', () => { w.hoverT = 1; });
        card.addEventListener('pointerleave', () => { w.hoverT = 0; });
        card.addEventListener('focusin', () => { w.hoverT = 1; });
        card.addEventListener('focusout', () => { w.hoverT = 0; });
      }
      worlds.push(w);
    });
  }

  let worldsVisible = false;

  function syncWorlds() {
    const vw = window.innerWidth, vh = window.innerHeight;
    worldsVisible = false;
    for (const w of worlds) {
      const r = w.slot.getBoundingClientRect();
      if (r.width === 0 || r.bottom < -240 || r.top > vh + 240) {
        w.group.visible = false;
        continue;
      }
      w.group.visible = true;
      worldsVisible = true;

      w.hover += (w.hoverT - w.hover) * 0.12;
      const rad = (r.width / 2) * (1 + w.hover * 0.09);
      // ortho space: origin at centre, +y up, one unit per CSS pixel
      w.group.position.set(r.left + r.width / 2 - vw / 2, vh / 2 - (r.top + r.height / 2), 0);
      w.group.scale.setScalar(rad);
      w.sphere.rotation.y += w.spin;
      if (w.orbit) w.orbit.rotation.y += 0.006;
    }
  }

  /* --- meteors --- */
  const meteors = [];
  for (let i = 0; i < 4; i++) {
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(1, 0, 0)]);
    const mat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 });
    const line = new THREE.Line(geo, mat);
    scene.add(line);
    meteors.push({ line, mat, life: 0, wait: 60 + Math.random() * 500, vx: 0, vy: 0 });
  }

  function launchMeteor(m) {
    const len = 90 + Math.random() * 130;
    m.line.geometry.setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(-len, -len * 0.55, 0)]);
    m.line.position.set((Math.random() - 0.5) * 900, 150 + Math.random() * 350, -300 - Math.random() * 700);
    m.vx = -5 - Math.random() * 4;
    m.vy = m.vx * 0.55;
    m.life = 1;
  }

  const NEAR_TOP = new THREE.Color('#04060e'), NEAR_BOT = new THREE.Color('#101c3d');
  const FAR_TOP  = new THREE.Color('#020309'), FAR_BOT  = new THREE.Color('#070a18');

  let camX = 0, camY = 0, time = 0, visible = true;

  /* ---------------------------------------------------------
     Post-processing. This is what separates a three.js scene from a
     finished image: lights that actually bloom, a fine grain over the
     whole frame so gradients never band, a vignette and a cool grade.

     It costs real GPU time, so it's off on small screens and whenever
     the visitor has asked for reduced motion — the scene renders
     straight to the canvas in that case.
     --------------------------------------------------------- */
  const usePost = !reduce && window.innerWidth >= 900;

  const GradeShader = {
    uniforms: {
      tDiffuse: { value: null },
      uTime:    { value: 0 },
      uGrain:   { value: 0.032 },
      uVignette:{ value: 0.9 }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float uTime; uniform float uGrain; uniform float uVignette;
      varying vec2 vUv;

      /* Hash-without-sine. The usual fract(sin(dot(...))) version loses
         precision at screen-sized coordinates and lays down diagonal
         streaks instead of noise, which is exactly what grain must not do. */
      float hash(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      void main() {
        vec3 col = texture2D(tDiffuse, vUv).rgb;

        // cool the shadows, keep the highlights neutral — a subtle grade
        float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(col * vec3(0.94, 0.98, 1.10), col, smoothstep(0.0, 0.55, l));

        // gentle S-curve for contrast
        col = clamp((col - 0.5) * 1.06 + 0.5, 0.0, 1.0);

        // vignette
        vec2 d = vUv - 0.5;
        col *= 1.0 - uVignette * 0.55 * dot(d, d);

        // animated grain, scaled down in the highlights so it reads as film
        // pixel-locked so grain size is constant regardless of resolution
        float g = hash(gl_FragCoord.xy + fract(uTime) * 311.7) - 0.5;
        col += g * uGrain * (1.0 - 0.6 * l);

        gl_FragColor = vec4(col, 1.0);
      }
    `
  };

  let composer = null, gradePass = null, bloomPass = null;

  if (usePost) {
    composer = new EffectComposer(renderer);

    const bgPass = new RenderPass(bgScene, bgCamera);
    composer.addPass(bgPass);

    // the main scene draws on top of the sky, keeping its colour buffer
    const mainPass = new RenderPass(scene, camera);
    mainPass.clear = false;
    mainPass.clearDepth = true;
    composer.addPass(mainPass);

    // the project worlds sit in front of the starfield but behind the grade
    const projPass = new RenderPass(projScene, projCamera);
    projPass.clear = false;
    projPass.clearDepth = true;
    composer.addPass(projPass);

    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.62,   // strength — enough to glow, not enough to smear
      0.62,   // radius
      0.72    // threshold: only genuinely bright things bloom
    );
    composer.addPass(bloomPass);

    gradePass = new ShaderPass(GradeShader);
    composer.addPass(gradePass);
    composer.addPass(new OutputPass());
  }

  function resize() {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    projCamera.left = -window.innerWidth / 2;
    projCamera.right = window.innerWidth / 2;
    projCamera.top = window.innerHeight / 2;
    projCamera.bottom = -window.innerHeight / 2;
    projCamera.updateProjectionMatrix();
    if (composer) {
      composer.setSize(window.innerWidth, window.innerHeight);
      bloomPass.resolution.set(window.innerWidth, window.innerHeight);
    }
  }
  window.addEventListener('resize', resize, { passive: true });
  document.addEventListener('visibilitychange', () => { visible = !document.hidden; });

  const sat = (v, a, b) => Math.min(1, Math.max(0, (v - a) / (b - a)));

  window.__skyUpdate = function (state) {
    if (!visible) return;
    const p = state.progress;
    const L = state.launchT;
    const clutter = state.clutter === undefined ? 1 : state.clutter;
    time += 0.016;

    const far = sat(p, 0.05, 0.45);
    skyUniforms.uTop.value.copy(NEAR_TOP).lerp(FAR_TOP, far);
    skyUniforms.uBot.value.copy(NEAR_BOT).lerp(FAR_BOT, far);
    skyUniforms.uGround.value = L < 0 ? 1 : Math.max(0, 1 - L * 2.6);

    const flyZ = reduce ? 0 : -p * (FIELD_DEPTH * 0.6);

    starMat.opacity = 0.35 + 0.65 * sat(L < 0 ? 0 : L, 0.1, 0.7);
    dustMat.opacity = 0.5 * sat(p, 0.1, 0.4);
    // travel with the camera, or we'd fly straight past it and leave it behind
    dust.position.z = flyZ;

    const neb = sat(p, 0.25, 0.6);
    // halved since bloom went in — additive sprites pick up a lot of glow
    // and at the old values they washed the whole section purple
    nebulaMats.forEach((m, i) => { m.opacity = neb * (0.022 + i * 0.007) * clutter; });
    nebulaGroup.children.forEach((s, i) => {
      s.position.x += Math.sin(time * 0.12 + i) * s.userData.drift * 0.5;
      s.position.y += Math.cos(time * 0.09 + i) * s.userData.drift * 0.3;
    });

    /* ---- Earth ---- */
    const homeIn = (L < 0 ? 0 : sat(L, 0.35, 0.9)) * (1 - sat(p, 0.06, 0.34));
    homeSurface.material.opacity = homeIn;
    homeClouds.material.opacity = homeIn * 0.85;
    home.visible = homeIn > 0.01;
    home.rotation.y += 0.00035;
    homeClouds.rotation.y += 0.00012;      // clouds drift relative to the ground
    home.position.set(0, -1150 - p * 900, -700 + flyZ * 0.35);

    const ma = time * 0.06;
    moon.position.set(
      home.position.x + Math.cos(ma) * 1500,
      home.position.y + 700 + Math.sin(ma) * 220,
      home.position.z + Math.sin(ma) * 900
    );
    moon.material.opacity = homeIn;
    moon.visible = homeIn > 0.01;

    /* ---- satellites ---- */
    const satIn = (L < 0 ? 0 : sat(L, 0.5, 1)) * (1 - sat(p, 0.10, 0.24));
    satellites.forEach((s, i) => {
      const t = time * (0.05 + i * 0.02) + i * 2.2;
      s.position.set(
        Math.sin(t) * (360 + i * 170),
        Math.cos(t * 0.8) * (170 + i * 80) + 60,
        -620 - i * 300 + flyZ * 0.5
      );
      s.rotation.y = t * 0.6;
      s.rotation.x = Math.sin(t * 0.4) * 0.3;
      s.visible = satIn > 0.02;
      s.traverse(o => { if (o.material) o.material.opacity = satIn; });
    });

    /* ---- outer planets ---- */
    for (const pl of planets) {
      const inView = sat(p, pl.appear, pl.appear + 0.12) * clutter;
      pl.surface.material.opacity = inView * 0.5;
      pl.wire.material.opacity = inView * 0.05;
      if (pl.ringMesh) pl.ringMesh.material.opacity = inView * 0.22;
      pl.group.position.z = flyZ - pl.dist;   // hold station ahead of the camera
      pl.group.rotation.y += pl.spin;
      pl.group.visible = inView > 0.01;
    }

    /* ---- the rocket ---- */
    let thrust, stretch;
    // x in world units would run off the side of a narrow phone, so place it
    // as a fraction of what's actually visible at the rocket's depth
    const halfW = Math.tan(THREE.MathUtils.degToRad(31)) * 290 * camera.aspect;

    if (reduce) {
      rocket.visible = false; thrust = 0; stretch = 1;
    } else if (L < 0) {
      // sitting on the pad through the countdown, offset to the side so it
      // doesn't sit behind the countdown readout
      rocket.position.set(halfW * 0.60, -80, -250);
      rocket.rotation.z = 0;
      rocket.visible = true;
      thrust = 0.16; stretch = 0.9;
    } else if (L < 1) {
      rocket.position.set(halfW * 0.60, -80 + Math.pow(L, 1.8) * 900, -250);
      rocket.rotation.z = -L * 0.22;
      rocket.visible = true;
      thrust = 1; stretch = 1 + L * 0.9;
    } else {
      rocket.visible = false; thrust = 0; stretch = 1;
    }

    const flick = 0.86 + Math.sin(time * 41) * 0.14;
    for (const f of flameMats) {
      f.mesh.scale.set(thrust * flick, thrust * stretch * flick, thrust * flick);
      f.mat.opacity = thrust * f.base * flick;
    }

    if (rocket.visible && thrust > 0.3 && --puffTimer <= 0) {
      puffTimer = 2;
      emitPuff(rocket.position.x, rocket.position.y - 60, rocket.position.z);
    }
    for (const q of puffs) {
      if (q.life <= 0) { q.mat.opacity = 0; continue; }
      q.life -= 0.016;
      q.sprite.position.y += q.vy;
      q.sprite.position.x += q.vx;
      const grow = q.size * (1 + (1 - q.life) * 1.6);
      q.sprite.scale.set(grow, grow, 1);
      // additive puffs stack fast; anything higher blooms to solid white
      q.mat.opacity = Math.max(0, q.life * q.life * 0.20);
    }

    /* ---- camera ---- */
    camX = camX + (state.mouseX * 42 - camX) * 0.045;
    camY = camY + (-state.mouseY * 28 - camY) * 0.045;
    const shake = (L >= 0 && L < 1) ? sat(L, 0, 0.06) * (1 - sat(L, 0.1, 0.4)) * 4.5 : 0;
    const sx = shake ? (Math.random() - 0.5) * shake : 0;
    const sy = shake ? (Math.random() - 0.5) * shake : 0;
    camera.position.set(camX + sx, camY + sy, flyZ + 40);
    camera.lookAt(camX * 0.3, camY * 0.3, flyZ - 400);

    /* ---- meteors ---- */
    if (p > 0.3 && !reduce) {
      for (const m of meteors) {
        if (m.life > 0) {
          m.line.position.x += m.vx;
          m.line.position.y += m.vy;
          m.life -= 0.014;
          m.mat.opacity = Math.max(0, Math.sin(m.life * Math.PI)) * 0.85;
        } else if (--m.wait <= 0) {
          m.wait = 200 + Math.random() * 900;
          launchMeteor(m);
        }
      }
    }

    syncWorlds();

    if (composer) {
      gradePass.uniforms.uTime.value = time;
      composer.render();
    } else {
      renderer.clear();
      renderer.render(bgScene, bgCamera);
      renderer.clearDepth();
      renderer.render(scene, camera);
      if (worldsVisible) {
        renderer.clearDepth();
        renderer.render(projScene, projCamera);
      }
    }
  };

  buildWorlds();
  window.__skyUpdate({ progress: 0, launchT: -1, clutter: 1, mouseX: 0, mouseY: 0 });
  window.dispatchEvent(new Event('sky-ready'));
  