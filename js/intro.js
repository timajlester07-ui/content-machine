/*
 * The original intro, carried over from the classic world (js/scene.js): a two-armed vortex of particles
 * pulls into a spiky orb, a hole opens in its middle and the greeting types out. Enter bursts the ring and
 * fades into the Studio. It draws on its own canvas over the room and lets go of it when it's done.
 *
 * CM.intro.play({ canvas, wrap, onGreet, onLeave, onDone }) → false when the browser can't draw (nothing shown).
 * CM.intro.enter() leaves with the burst; CM.intro.skip() leaves at once; CM.intro.active() while it shows.
 */
(function () {
  'use strict';
  const CM = (window.CM = window.CM || {});
  const reduced = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const ease = (k) => k * k * (3 - 2 * k);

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

  let st = null;

  function build(T) {
    const randDir = () => {
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      return new T.Vector3(s * Math.cos(a), u, s * Math.sin(a));
    };
    const N = reduced ? 22000 : 60000;
    const pos = new Float32Array(N * 3);
    const seed = new Float32Array(N * 4);
    const spikes = [];
    for (let i = 0; i < 420; i++) spikes.push({ d: randDir(), len: 0.3 + Math.random() * 0.62 });
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < 4; j++) seed[i * 4 + j] = Math.random();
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
      pos.set([d.x * len, d.y * len, d.z * len], i * 3);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new T.BufferAttribute(seed, 4));
    const mat = new T.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uMorph: { value: reduced ? 1 : 0 }, uHole: { value: 0 }, uFade: { value: 0 }, uPx: { value: 1 } },
      vertexShader: INTRO_VERT,
      fragmentShader: DOT_FRAG,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    });
    const pts = new T.Points(geo, mat);
    pts.frustumCulled = false;
    return pts;
  }

  function resize() {
    if (!st) return;
    const W = innerWidth;
    const H = innerHeight;
    const px = Math.min(devicePixelRatio || 1, 2);
    st.renderer.setPixelRatio(px);
    st.renderer.setSize(W, H, false);
    st.pts.material.uniforms.uPx.value = px;
    const a = W / H;
    st.cam.aspect = a;
    st.cam.position.z = 9 / Math.min(1, a * 1.25);
    st.cam.updateProjectionMatrix();
  }

  function frame(now) {
    if (!st) return;
    const dt = Math.min(0.05, (now - st.last) / 1000);
    st.last = now;
    st.t += dt;
    const u = st.pts.material.uniforms;
    u.uTime.value = st.t;
    if (st.mode === 'intro') {
      u.uFade.value = clamp(st.t / 1.2);
      u.uMorph.value = reduced ? 1 : ease(clamp((st.t - 3.0) / 3.2));
      u.uHole.value = 0.78 * ease(clamp((st.t - (reduced ? 0.3 : 6.0)) / 3.5));
      if (!st.greeted && st.t > (reduced ? 0.4 : 5.6)) {
        st.greeted = true;
        if (st.hooks.onGreet) st.hooks.onGreet();
      }
      if (st.t > 28) enter();
    } else {
      const k = st.t - st.exitT;
      u.uMorph.value = Math.max(u.uMorph.value, ease(clamp(k / 0.8)));
      u.uHole.value = Math.max(u.uHole.value, 0.78) + dt * 2.2 * ease(clamp(k / 0.6));
      u.uFade.value = Math.min(u.uFade.value, 1 - clamp((k - 0.4) / 1.2));
      if (k > 0.45) st.wrap.classList.add('is-leaving');
      if (k > 1.8) return finish();
    }
    st.renderer.render(st.scene, st.cam);
    st.raf = requestAnimationFrame(frame);
  }

  function finish() {
    if (!st) return;
    const s = st;
    st = null;
    cancelAnimationFrame(s.raf);
    removeEventListener('resize', resize);
    s.canvas.removeEventListener('click', enter);
    s.pts.geometry.dispose();
    s.pts.material.dispose();
    s.renderer.dispose();
    if (s.renderer.forceContextLoss) s.renderer.forceContextLoss();
    s.wrap.hidden = true;
    s.wrap.classList.remove('is-leaving');
    if (s.hooks.onDone) s.hooks.onDone();
  }

  function play(o) {
    const T = window.THREE;
    if (st || !T) return false;
    let renderer;
    try {
      if (!document.createElement('canvas').getContext('webgl')) return false;
      renderer = new T.WebGLRenderer({ canvas: o.canvas, antialias: false, powerPreference: 'high-performance' });
    } catch (e) {
      return false;
    }
    renderer.setClearColor(0x050506, 1);
    const scene = new T.Scene();
    const cam = new T.PerspectiveCamera(45, 1, 0.1, 100);
    cam.position.set(0, 0, 9);
    const pts = build(T);
    scene.add(pts);
    st = { renderer, scene, cam, pts, canvas: o.canvas, wrap: o.wrap, hooks: o, t: 0, last: performance.now(), mode: 'intro', exitT: 0, greeted: false, raf: 0 };
    o.wrap.hidden = false;
    o.wrap.classList.remove('is-leaving');
    resize();
    addEventListener('resize', resize);
    o.canvas.addEventListener('click', enter);
    st.raf = requestAnimationFrame(frame);
    return true;
  }

  function enter() {
    if (!st || st.mode !== 'intro') return;
    st.mode = 'leaving';
    st.exitT = st.t;
    if (st.hooks.onLeave) st.hooks.onLeave();
  }

  function skip() {
    if (!st) return;
    if (st.mode === 'intro' && st.hooks.onLeave) st.hooks.onLeave();
    finish();
  }

  CM.intro = { play, enter, skip, active: () => !!st };
})();
