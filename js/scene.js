/*
 * The 3D side: a particle vortex that collapses into a greeting orb, then a particle
 * landscape with a glowing core where every project stands as a figure in a beam of light.
 */
(function () {
  'use strict';
  const CM = (window.CM = window.CM || {});
  const S = (CM.scene = {});
  if (!window.THREE) {
    S.init = () => false;
    return;
  }
  const T = window.THREE;
  const reduced = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const CORE = new T.Vector3(0, -0.6, -40);
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const ease = (k) => k * k * (3 - 2 * k);
  const lerp = (a, b, k) => a + (b - a) * k;

  let renderer, worldScene, introScene, cam, introCam, clock, canvasEl;
  let introPoints, galaxy;
  const fadeMats = [];
  const sprites = [];
  const nodes = [];
  let mode = 'intro'; // intro | leaving | world | focus
  let paused = false;
  let tIntro = 0;
  let exitT = 0;
  let elapsed = 0;
  let worldAlpha = 0;
  let greeted = false;
  let W = 1;
  let H = 1;
  let px = 1;
  let hooks = {};
  let tween = null;
  let hovered = null;
  let extHover = null; // hover coming from labels or the dock
  let drag = null;
  const orbit = { yaw: 0, tYaw: 0, pitch: 0.16, tPitch: 0.16, r: 46, tR: 46 };
  const center = new T.Vector3(0, 0, -27);
  const look = new T.Vector3().copy(center);
  const tmp = new T.Vector3();
  const tmp2 = new T.Vector3();
  const ray = new T.Raycaster();
  const mouse = new T.Vector2(-10, -10);
  const shared = {
    uTime: { value: 0 },
    uAlpha: { value: 0 },
    uPx: { value: 1 },
    uCore: { value: CORE },
  };

  /* Ground height. Mirrors the GLSL in TERRAIN_VERT so figures stand on the waves. */
  S.heightAt = (x, z, t) =>
    Math.sin(x * 0.12 + t * 0.25) * 0.9 +
    Math.sin(z * 0.18 + x * 0.07 - t * 0.18) * 0.7 +
    Math.sin((x + z) * 0.31 + t * 0.4) * 0.25 -
    2.0;

  const DOT_FRAG = `
    varying vec3 vC; varying float vA;
    void main(){
      vec2 c = gl_PointCoord - 0.5; float d = dot(c, c);
      if (d > 0.25) discard;
      float a = 1.0 - d * 4.0;
      gl_FragColor = vec4(vC, a * a * vA);
    }`;

  const INTRO_VERT = `
    uniform float uTime, uMorph, uHole, uFade, uPx;
    attribute vec4 aSeed;
    varying vec3 vC; varying float vA;
    void main(){
      // Two-armed vortex of fibres.
      float arm = step(0.5, aSeed.x);
      float t = aSeed.y;
      float r = 0.15 + pow(t, 0.75) * 6.2;
      float ang = arm * 3.14159 + t * 3.4 - uTime * (0.75 - t * 0.38);
      float spread = aSeed.z - 0.5;
      float th = spread * (0.35 + t * 1.9);
      vec2 dir = vec2(cos(ang), sin(ang));
      vec2 nr = vec2(-dir.y, dir.x);
      vec3 sw = vec3(dir * r + nr * th, (aSeed.w - 0.5) * 0.4);

      // Spiky orb.
      vec3 o = position;
      float ro = uTime * 0.16;
      o.xz = vec2(cos(ro) * o.x - sin(ro) * o.z, sin(ro) * o.x + cos(ro) * o.z);
      float tl = 0.35;
      o.yz = vec2(cos(tl) * o.y - sin(tl) * o.z, sin(tl) * o.y + cos(tl) * o.z);
      o *= 1.0 + 0.03 * sin(uTime * 1.6 + aSeed.x * 6.283);
      float len = length(position);

      float m = clamp(uMorph * 1.7 - aSeed.y * 0.7, 0.0, 1.0);
      m = m * m * (3.0 - 2.0 * m);
      vec3 p = mix(sw, o, m);

      float edge = pow(abs(spread) * 2.0, 3.0);
      vec3 cSw = mix(vec3(0.96, 0.94, 0.89), vec3(0.55, 0.75, 1.0), edge * 0.6);
      cSw = mix(cSw, vec3(1.0, 0.62, 0.45), step(0.97, aSeed.w) * 0.6);
      float k = clamp((len - 1.0) / 0.9, 0.0, 1.0);
      vec3 cOrb = mix(vec3(1.0, 0.42, 0.18), vec3(1.0, 0.55, 0.72), smoothstep(0.0, 0.22, k));
      cOrb = mix(cOrb, vec3(0.5, 0.72, 1.0), smoothstep(0.2, 0.6, k));
      cOrb = mix(cOrb, vec3(0.86, 0.95, 1.0), smoothstep(0.6, 1.0, k));
      cOrb = mix(cOrb, vec3(0.55, 1.0, 0.72), step(0.93, aSeed.z) * 0.55);
      vC = mix(cSw, cOrb, m);

      float hole = uHole * 1.25;
      float holeMask = mix(1.0, smoothstep(hole, hole + 0.14, length(p.xy)), step(0.001, uHole) * m);
      vA = mix(0.42, 0.62, m) * holeMask * uFade;

      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = uPx * mix(2.0, 2.1, m) * (9.0 / -mv.z);
    }`;

  const TERRAIN_VERT = `
    uniform float uTime, uAlpha, uPx; uniform vec3 uCore;
    attribute float aRand;
    varying vec3 vC; varying float vA;
    float h(vec2 p, float t){
      return sin(p.x * 0.12 + t * 0.25) * 0.9 + sin(p.y * 0.18 + p.x * 0.07 - t * 0.18) * 0.7
           + sin((p.x + p.y) * 0.31 + t * 0.4) * 0.25 - 2.0;
    }
    void main(){
      vec3 p = position; p.y = h(p.xz, uTime);
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float dist = -mv.z;
      float warm = exp(-length(p.xz - uCore.xz) * 0.07);
      float crest = clamp((p.y + 3.8) / 3.8, 0.0, 1.0);
      float tw = 0.5 + 0.5 * sin(uTime * 1.5 + aRand * 60.0);
      vC = mix(vec3(0.62, 0.66, 0.74), vec3(1.0, 0.86, 0.58), warm);
      vA = uAlpha * (0.16 + 0.55 * crest * crest + 1.2 * warm + 0.3 * tw * step(0.86, aRand))
         * smoothstep(125.0, 30.0, dist) * smoothstep(0.5, 3.0, dist);
      gl_PointSize = clamp(uPx * (0.8 + aRand * 1.1) * 26.0 / dist, 0.0, 6.0 * uPx);
    }`;

  const GLOW_VERT = `
    uniform float uTime, uAlpha, uPx;
    attribute vec3 aCol; attribute float aSize; attribute float aRand;
    varying vec3 vC; varying float vA;
    void main(){
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      float tw = 0.65 + 0.35 * sin(uTime * (0.6 + aRand * 2.0) + aRand * 50.0);
      vC = aCol; vA = uAlpha * tw;
      gl_PointSize = clamp(uPx * aSize * (40.0 / -mv.z), uPx * 0.8, uPx * aSize * 3.0);
    }`;

  function pointsMaterial(vert, uniforms) {
    return new T.ShaderMaterial({
      uniforms,
      vertexShader: vert,
      fragmentShader: DOT_FRAG,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    });
  }

  function glowTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,250,235,1)');
    gr.addColorStop(0.12, 'rgba(255,236,190,0.85)');
    gr.addColorStop(0.35, 'rgba(255,205,130,0.3)');
    gr.addColorStop(0.7, 'rgba(255,170,90,0.05)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 256);
    return new T.CanvasTexture(c);
  }

  function randDir() {
    const u = Math.random() * 2 - 1;
    const a = Math.random() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    return new T.Vector3(s * Math.cos(a), u, s * Math.sin(a));
  }

  function buildIntro() {
    const N = reduced ? 22000 : 60000;
    const pos = new Float32Array(N * 3);
    const seed = new Float32Array(N * 4);
    const spikes = [];
    for (let i = 0; i < 420; i++) spikes.push({ d: randDir(), len: 0.3 + Math.random() * 0.62 });
    for (let i = 0; i < N; i++) {
      seed[i * 4] = Math.random();
      seed[i * 4 + 1] = Math.random();
      seed[i * 4 + 2] = Math.random();
      seed[i * 4 + 3] = Math.random();
      let d;
      let len;
      if (Math.random() < 0.4) {
        const s = spikes[(Math.random() * spikes.length) | 0];
        d = s.d.clone();
        d.x += (Math.random() - 0.5) * 0.025;
        d.y += (Math.random() - 0.5) * 0.025;
        d.z += (Math.random() - 0.5) * 0.025;
        d.normalize();
        len = 1 + Math.random() * s.len;
      } else {
        d = randDir();
        len = 1 + Math.pow(Math.random(), 3) * 0.25;
      }
      pos[i * 3] = d.x * len;
      pos[i * 3 + 1] = d.y * len;
      pos[i * 3 + 2] = d.z * len;
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new T.BufferAttribute(seed, 4));
    const mat = pointsMaterial(INTRO_VERT, {
      uTime: { value: 0 },
      uMorph: { value: reduced ? 1 : 0 },
      uHole: { value: 0 },
      uFade: { value: 0 },
      uPx: shared.uPx,
    });
    introPoints = new T.Points(geo, mat);
    introPoints.frustumCulled = false;
    introScene.add(introPoints);
  }

  function buildTerrain() {
    const step = reduced ? 0.8 : 0.55;
    const pos = [];
    const rnd = [];
    for (let x = -75; x <= 75; x += step) {
      for (let z = -95; z <= 16; z += step) {
        pos.push(x + (Math.random() - 0.5) * step * 0.8, 0, z + (Math.random() - 0.5) * step * 0.8);
        rnd.push(Math.random());
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aRand', new T.Float32BufferAttribute(rnd, 1));
    const pts = new T.Points(geo, pointsMaterial(TERRAIN_VERT, shared));
    pts.frustumCulled = false;
    worldScene.add(pts);
  }

  function glowPoints(list) {
    const n = list.length;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const rnd = new Float32Array(n);
    list.forEach((p, i) => {
      pos.set(p.pos, i * 3);
      col.set(p.col, i * 3);
      size[i] = p.size;
      rnd[i] = Math.random();
    });
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('aCol', new T.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new T.BufferAttribute(size, 1));
    geo.setAttribute('aRand', new T.BufferAttribute(rnd, 1));
    const pts = new T.Points(geo, pointsMaterial(GLOW_VERT, shared));
    pts.frustumCulled = false;
    return pts;
  }

  function buildSky() {
    const stars = [];
    for (let i = 0; i < (reduced ? 1200 : 2600); i++) {
      const d = randDir();
      d.y = Math.abs(d.y) * 0.9 + 0.02;
      d.normalize();
      const r = 200 + Math.random() * 40;
      const b = 0.35 + Math.random() * 0.65;
      stars.push({ pos: [d.x * r, d.y * r - 10, d.z * r - 40], col: [b * 0.9, b * 0.93, b], size: 1 + Math.random() * 1.5 });
    }
    worldScene.add(glowPoints(stars));

    const disc = [];
    for (let i = 0; i < (reduced ? 4000 : 9000); i++) {
      const arm = i % 3;
      const r = 1.5 + Math.pow(Math.random(), 1.6) * 30;
      const a = arm * 2.094 + r * 0.22 + (Math.random() - 0.5) * 0.9;
      const warm = Math.exp(-r * 0.09);
      const k = 0.3 + 0.7 * warm;
      disc.push({
        pos: [Math.cos(a) * r, CM.gauss() * 0.18 * (1 + r * 0.02), Math.sin(a) * r],
        col: [lerp(0.7, 1.0, warm) * k, lerp(0.72, 0.88, warm) * k, lerp(0.82, 0.6, warm) * k],
        size: 1 + Math.random() * 1.6,
      });
    }
    galaxy = glowPoints(disc);
    galaxy.position.copy(CORE);
    worldScene.add(galaxy);

    const tex = glowTexture();
    [
      [58, 11, 0.9],
      [16, 2.8, 0.9],
      [4.5, 1.3, 1],
    ].forEach(([sx, sy, op]) => {
      const m = new T.SpriteMaterial({ map: tex, blending: T.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 });
      const s = new T.Sprite(m);
      s.scale.set(sx, sy, 1);
      s.position.set(CORE.x, CORE.y + 0.6, CORE.z);
      s.userData.base = op;
      worldScene.add(s);
      sprites.push(s);
    });
    S._glow = tex;

    // Thin light beams rising out of the ground.
    const bp = [];
    const bc = [];
    for (let i = 0; i < (reduced ? 40 : 84); i++) {
      const x = (Math.random() - 0.5) * 130;
      const z = -95 + Math.random() * 88;
      const top = 16 + Math.random() * 44;
      const I = Math.random() < 0.06 ? 0.5 : 0.06 + Math.random() * 0.2;
      bp.push(x, -2.4, z, x, top, z);
      bc.push(I * 0.9, I * 0.92, I, 0, 0, 0);
    }
    const bg = new T.BufferGeometry();
    bg.setAttribute('position', new T.Float32BufferAttribute(bp, 3));
    bg.setAttribute('color', new T.Float32BufferAttribute(bc, 3));
    const bm = new T.LineBasicMaterial({ vertexColors: true, blending: T.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 });
    fadeMats.push(bm);
    worldScene.add(new T.LineSegments(bg, bm));
  }

  function makeFigure() {
    const g = new T.Group();
    const mat = new T.MeshBasicMaterial({ color: 0x020203 });
    const body = new T.Mesh(new T.CylinderGeometry(0.15, 0.24, 0.95, 10), mat);
    body.position.y = 0.6;
    const head = new T.Mesh(new T.SphereGeometry(0.16, 12, 10), mat);
    head.position.y = 1.26;
    g.add(body, head);
    return g;
  }

  function buildNodes(projects, labelsEl) {
    projects.forEach((p) => {
      const g = new T.Group();
      g.add(makeFigure());
      const col = new T.Color(p.color);
      const bg = new T.BufferGeometry();
      bg.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 0, 62, 0], 3));
      bg.setAttribute('color', new T.Float32BufferAttribute([col.r, col.g, col.b, 0, 0, 0], 3));
      const bm = new T.LineBasicMaterial({ vertexColors: true, blending: T.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 });
      g.add(new T.Line(bg, bm));
      const gm = new T.SpriteMaterial({ map: S._glow, color: col, blending: T.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 });
      const foot = new T.Sprite(gm);
      foot.scale.set(3.4, 1.1, 1);
      foot.position.y = 0.08;
      g.add(foot);
      const hit = new T.Mesh(
        new T.SphereGeometry(1.6, 8, 6),
        new T.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
      );
      hit.position.y = 1;
      hit.userData.id = p.id;
      g.add(hit);
      worldScene.add(g);

      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'node-label';
      label.hidden = true;
      label.style.setProperty('--c', p.color);
      label.innerHTML = `<span class="nl-name">${CM.esc(p.name)}</span><span class="nl-meta"></span>`;
      label.addEventListener('click', () => S.focus(p.id));
      label.addEventListener('pointerenter', () => (extHover = p.id));
      label.addEventListener('pointerleave', () => (extHover = null));
      labelsEl.appendChild(label);
      nodes.push({ p, g, bm, gm, hit, label, meta: label.querySelector('.nl-meta'), k: 0 });
    });
  }

  function orbitPos(out) {
    const cp = Math.cos(orbit.pitch);
    return out.set(
      center.x + Math.sin(orbit.yaw) * orbit.r * cp,
      center.y + Math.sin(orbit.pitch) * orbit.r,
      center.z + Math.cos(orbit.yaw) * orbit.r * cp
    );
  }

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    renderer.setSize(W, H);
    const a = W / H;
    cam.aspect = a;
    cam.fov = a < 0.8 ? 72 : 55;
    cam.updateProjectionMatrix();
    introCam.aspect = a;
    introCam.position.z = 9 / Math.min(1, a * 1.25);
    introCam.updateProjectionMatrix();
    orbit.tR = a < 0.8 ? 52 : 46;
  }

  function pick() {
    if (mode !== 'world') return;
    ray.setFromCamera(mouse, cam);
    const hits = ray.intersectObjects(nodes.map((n) => n.hit), false);
    hovered = hits.length ? hits[0].object.userData.id : extHover;
    canvasEl.style.cursor = hovered ? 'pointer' : drag ? 'grabbing' : 'grab';
  }

  function bindInput(cv) {
    const setMouse = (e) => {
      mouse.x = (e.clientX / W) * 2 - 1;
      mouse.y = -(e.clientY / H) * 2 + 1;
    };
    cv.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY, moved: 0 };
      try {
        cv.setPointerCapture(e.pointerId);
      } catch (err) {
        /* ignore */
      }
    });
    cv.addEventListener('pointermove', (e) => {
      setMouse(e);
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (mode === 'world') {
        orbit.tYaw = clamp(orbit.tYaw - dx * 0.0035, -0.9, 0.9);
        orbit.tPitch = clamp(orbit.tPitch + dy * 0.0018, 0.05, 0.5);
      }
    });
    const end = (e) => {
      const click = drag && drag.moved < 6;
      drag = null;
      if (!click) return;
      if (mode === 'intro') return S.enter();
      if (mode === 'world') {
        setMouse(e);
        pick();
        if (hovered) S.focus(hovered);
      }
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', () => (drag = null));
    cv.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        orbit.tR = clamp(orbit.tR + e.deltaY * 0.03, 24, 62);
      },
      { passive: false }
    );
  }

  function startTween(toPos, toLook, dur, done) {
    tween = { fromPos: cam.position.clone(), fromLook: look.clone(), toPos, toLook, t: 0, dur: Math.max(0.01, dur), done };
  }

  function stepIntro(dt) {
    tIntro += dt;
    const u = introPoints.material.uniforms;
    u.uTime.value = tIntro;
    if (mode === 'intro') {
      u.uFade.value = clamp(tIntro / 1.2);
      u.uMorph.value = reduced ? 1 : ease(clamp((tIntro - 3.0) / 3.2));
      const holeStart = reduced ? 0.3 : 6.0;
      u.uHole.value = 0.78 * ease(clamp((tIntro - holeStart) / 3.5));
      if (!greeted && tIntro > (reduced ? 0.4 : 5.6)) {
        greeted = true;
        if (hooks.onGreet) hooks.onGreet();
      }
      if (tIntro > 28) S.enter();
    } else {
      const k = elapsed - exitT;
      u.uMorph.value = Math.max(u.uMorph.value, ease(clamp(k / 0.8)));
      u.uHole.value = Math.max(u.uHole.value, 0.78) + dt * 2.2 * ease(clamp(k / 0.6));
      u.uFade.value = Math.min(u.uFade.value, 1 - clamp((k - 0.4) / 1.2));
      if (k > 1.8) introPoints.visible = false;
    }
  }

  function stepWorld(dt) {
    if (mode === 'leaving') {
      const k = elapsed - exitT;
      worldAlpha = ease(clamp((k - 0.6) / 2.6));
      const c = ease(clamp((k - 0.4) / 3.0));
      orbitPos(tmp);
      cam.position.set(lerp(0, tmp.x, c), lerp(34, tmp.y, c), lerp(-8, tmp.z, c));
      look.set(lerp(CORE.x, center.x, c), lerp(CORE.y, center.y, c), lerp(CORE.z, center.z, c));
      cam.lookAt(look);
      if (k > 3.5) {
        mode = 'world';
        worldAlpha = 1;
        if (hooks.onWorld) hooks.onWorld();
      }
    } else if (mode === 'world') {
      const drift = reduced ? 0 : Math.sin(elapsed * 0.05) * 0.07;
      const s = Math.min(1, dt * 3);
      orbit.yaw += (orbit.tYaw + drift - orbit.yaw) * s;
      orbit.pitch += (orbit.tPitch - orbit.pitch) * s;
      orbit.r += (orbit.tR - orbit.r) * s;
      orbitPos(tmp);
      cam.position.lerp(tmp, Math.min(1, dt * 4));
      look.lerp(center, Math.min(1, dt * 4));
      cam.lookAt(look);
      pick();
    } else if (mode === 'focus' && tween) {
      tween.t += dt;
      const k = ease(clamp(tween.t / tween.dur));
      cam.position.lerpVectors(tween.fromPos, tween.toPos, k);
      look.lerpVectors(tween.fromLook, tween.toLook, k);
      cam.lookAt(look);
      if (tween.t >= tween.dur) {
        const done = tween.done;
        tween = null;
        if (done) done();
      }
    }

    shared.uTime.value = elapsed;
    shared.uAlpha.value = worldAlpha;
    for (const m of fadeMats) m.opacity = worldAlpha;
    for (const s of sprites) {
      s.material.opacity = worldAlpha * s.userData.base * (0.92 + 0.08 * Math.sin(elapsed * 0.8));
    }
    galaxy.rotation.y += dt * 0.02;

    const showLabels = worldAlpha > 0.05 && mode !== 'intro';
    for (const n of nodes) {
      const [x, z] = n.p.pos;
      const y = S.heightAt(x, z, elapsed);
      n.g.position.set(x, y, z);
      n.k += ((hovered === n.p.id ? 1 : 0) - n.k) * Math.min(1, dt * 8);
      n.bm.opacity = worldAlpha * (0.5 + 0.5 * n.k);
      n.gm.opacity = worldAlpha * (0.5 + 0.5 * n.k);
      tmp2.set(x, y + 2.05, z).project(cam);
      const vis = showLabels && tmp2.z < 1 && Math.abs(tmp2.x) < 1.2;
      if (vis) {
        n.label.style.transform = `translate3d(${((tmp2.x * 0.5 + 0.5) * W).toFixed(1)}px,${((-tmp2.y * 0.5 + 0.5) * H).toFixed(1)}px,0) translate(-50%,-100%)`;
        n.label.style.opacity = worldAlpha.toFixed(3);
      }
      if (n.label.hidden === vis) n.label.hidden = !vis;
      n.label.classList.toggle('is-hover', hovered === n.p.id);
    }
  }

  function frame() {
    const dt = Math.min(clock.getDelta(), 0.05);
    if (paused) return;
    elapsed += dt;
    if (introPoints.visible) stepIntro(dt);
    stepWorld(dt);
    renderer.clear();
    if (worldAlpha > 0.002) renderer.render(worldScene, cam);
    if (introPoints.visible) {
      renderer.clearDepth();
      renderer.render(introScene, introCam);
    }
  }

  /* ---------- public API ---------- */

  S.init = (opts) => {
    hooks = opts;
    canvasEl = opts.canvas;
    try {
      renderer = new T.WebGLRenderer({ canvas: canvasEl, antialias: false, powerPreference: 'high-performance' });
    } catch (e) {
      return false;
    }
    px = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(px);
    renderer.setClearColor(0x050506, 1);
    renderer.autoClear = false;
    shared.uPx.value = px;
    worldScene = new T.Scene();
    introScene = new T.Scene();
    cam = new T.PerspectiveCamera(55, 1, 0.1, 600);
    cam.position.set(0, 34, -8);
    introCam = new T.PerspectiveCamera(45, 1, 0.1, 100);
    introCam.position.set(0, 0, 9);
    buildIntro();
    buildTerrain();
    buildSky();
    buildNodes(opts.projects, opts.labelsEl);
    resize();
    orbit.r = orbit.tR;
    window.addEventListener('resize', resize);
    bindInput(canvasEl);
    clock = new T.Clock();
    renderer.setAnimationLoop(frame);
    return true;
  };

  S.mode = () => mode;

  S.enter = () => {
    if (mode !== 'intro') return;
    mode = 'leaving';
    exitT = elapsed;
    if (hooks.onLeave) hooks.onLeave();
  };

  S.skipIntro = () => {
    if (mode !== 'intro' && mode !== 'leaving') return;
    introPoints.visible = false;
    mode = 'world';
    worldAlpha = 1;
    orbitPos(cam.position);
    look.copy(center);
    cam.lookAt(look);
    if (hooks.onWorld) hooks.onWorld();
  };

  S.focus = (id) => {
    const n = nodes.find((x) => x.p.id === id);
    if (!n) return;
    if (mode === 'intro' || mode === 'leaving') S.skipIntro();
    if (mode === 'focus') return;
    mode = 'focus';
    hovered = id;
    const P = n.g.position.clone();
    const dir = new T.Vector3(cam.position.x - P.x, 0, cam.position.z - P.z).normalize();
    const toPos = P.clone().addScaledVector(dir, 7.5).add(new T.Vector3(0, 2.6, 0));
    startTween(toPos, P.clone().add(new T.Vector3(0, 1.1, 0)), reduced ? 0.01 : 1.1, () => {
      if (hooks.onPick) hooks.onPick(id);
    });
  };

  S.unfocus = () => {
    paused = false;
    if (mode !== 'focus') return;
    hovered = null;
    extHover = null;
    startTween(orbitPos(new T.Vector3()), center.clone(), reduced ? 0.01 : 1.2, () => {
      mode = 'world';
    });
  };

  S.setPaused = (p) => {
    paused = p;
    if (!p && clock) clock.getDelta();
  };

  S.setHover = (id) => {
    extHover = id;
  };

  S.setMeta = (id, text) => {
    const n = nodes.find((x) => x.p.id === id);
    if (n && n.meta.textContent !== text) n.meta.textContent = text;
  };
})();
