/* ═══════════════════════════════════════════════════════════════════
   CodeAlive — home.js  (premium redesign)

   Libraries (vendored in /static/vendor, loaded as globals before this):
     gsap, ScrollTrigger, Lenis
   Three.js is loaded lazily (only on capable, motion-OK devices).

   Motion rules for the whole page:
     • one easing  → expo.out (entrances) / expo.inOut (transitions)
     • heavy effects only on desktop widths and when the user has not
       asked for reduced motion
═══════════════════════════════════════════════════════════════════ */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
const root = document.documentElement;

/* ── Theme toggle (kept from the original page) ──────────────────── */
const themeToggle = $('#themeToggle');
if (themeToggle) {
  themeToggle.addEventListener('click', async () => {
    const { toggleTheme } = await import('../core/theme.js');
    toggleTheme();
  });
}

/* ── Decorative "copy" buttons in the mock windows ───────────────── */
$$('.share-copy').forEach((btn) => {
  btn.addEventListener('click', () => {
    const original = btn.textContent;
    btn.textContent = 'copied!';
    setTimeout(() => (btn.textContent = original), 1800);
  });
});

/* ── Safety net: if the animation libraries are missing, show it all ─ */
if (!window.gsap || !window.ScrollTrigger) {
  const loader = $('#loader');
  if (loader) loader.style.display = 'none';
  $$('a[href^="#"]').forEach((a) =>
    a.addEventListener('click', (e) => {
      const t = $(a.getAttribute('href'));
      if (t) { e.preventDefault(); t.scrollIntoView({ behavior: 'smooth' }); }
    })
  );
  throw new Error('GSAP not loaded — home page animations skipped');
}

gsap.registerPlugin(ScrollTrigger);
gsap.defaults({ ease: 'expo.out' });

/* ── Smooth scroll, wired into GSAP ──────────────────────────────── */
let lenis = null;
if (!reduce) {
  lenis = new Lenis({ lerp: 0.1, smoothWheel: true });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}

// Pause smooth scroll while the mobile menu is open
const overlay = $('#mobile-nav-overlay');
if (overlay && lenis) {
  new MutationObserver(() => {
    overlay.classList.contains('open') ? lenis.stop() : lenis.start();
  }).observe(overlay, { attributes: true, attributeFilter: ['class'] });
}

// In-page anchors
$$('a[href^="#"]').forEach((link) => {
  link.addEventListener('click', (e) => {
    const target = $(link.getAttribute('href'));
    if (!target) return;
    e.preventDefault();
    if (lenis) lenis.scrollTo(target, { duration: 1.6, easing: (t) => 1 - Math.pow(1 - t, 4) });
    else target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
});

/* ── Navbar: glass on scroll, hide on scroll-down ────────────────── */
const navbar = $('#navbar');
ScrollTrigger.create({
  start: 0,
  end: 'max',
  onUpdate: (self) => {
    const y = self.scroll();
    navbar.classList.toggle('scrolled', y > 40);
    const menuOpen = overlay && overlay.classList.contains('open');
    navbar.classList.toggle('hide', self.direction === 1 && y > 500 && !menuOpen);
  },
});

/* ═══════════════════════════════════════════════════════════════════
   HERO — intro choreography
═══════════════════════════════════════════════════════════════════ */
const words = $$('.hero-title .word');
const heroWin = $('#heroWin');
const heroLines = $$('.win-code .ln', heroWin);
const loader = $('#loader');
const introDone = root.classList.contains('intro-done');

function setHeroInitial() {
  gsap.set(words, { yPercent: 118 });
  gsap.set(['.hero-eyebrow', '.hero-sub', '.hero-actions > *', '.hero-stats > div'], { opacity: 0, y: 24 });
  gsap.set(heroWin, { opacity: 0, y: 70, scale: 0.94, transformPerspective: 1400 });
  gsap.set(['.chip-a', '.chip-b'], { opacity: 0, scale: 0.7 });
  gsap.set(heroLines, { opacity: 0, x: -8 });
  gsap.set('.win-share', { opacity: 0 });
  gsap.set('.scroll-cue', { opacity: 0 });
}

function heroIntro() {
  const tl = gsap.timeline({ defaults: { ease: 'expo.out' } });
  tl.to('.hero-eyebrow', { opacity: 1, y: 0, duration: 1 }, 0)
    .to(words, { yPercent: 0, duration: 1.5, stagger: 0.11 }, 0.05)
    .to('.hero-sub', { opacity: 1, y: 0, duration: 1.1 }, 0.55)
    .to('.hero-actions > *', { opacity: 1, y: 0, duration: 1, stagger: 0.09 }, 0.7)
    .to('.hero-stats > div', { opacity: 1, y: 0, duration: 1, stagger: 0.09 }, 0.85)
    .to(heroWin, { opacity: 1, y: 0, scale: 1, duration: 1.6 }, 0.35)
    .to(heroLines, { opacity: 1, x: 0, duration: 0.7, stagger: 0.11, ease: 'power3.out' }, 0.9)
    .to('.win-share', { opacity: 1, duration: 0.8 }, 2.0)
    .to(['.chip-a', '.chip-b'], { opacity: 1, scale: 1, duration: 1, stagger: 0.18, ease: 'back.out(1.8)' }, 1.5)
    .to('.scroll-cue', { opacity: 1, duration: 1 }, 2.1);
  return tl;
}

function runIntro() {
  if (reduce) {
    if (loader) loader.style.display = 'none';
    try { sessionStorage.setItem('ca-intro', '1'); } catch (e) {}
    return;
  }
  setHeroInitial();
  if (introDone || !loader) {
    if (loader) loader.style.display = 'none';
    heroIntro();
    return;
  }
  const tl = gsap.timeline();
  tl.to('.loader-bar i', { scaleX: 1, duration: 1, ease: 'power2.inOut' }, 0)
    .from('.loader-word span', { yPercent: 110, duration: 1, stagger: 0.12 }, 0)
    .to('.loader', { yPercent: -100, duration: 1, ease: 'expo.inOut' }, 1.15)
    .add(() => { heroIntro(); }, 1.55)
    .set('.loader', { display: 'none' });
  try { sessionStorage.setItem('ca-intro', '1'); } catch (e) {}
}

try { runIntro(); } catch (err) {
  console.error('Intro failed, showing page', err);
  gsap.set('*', { clearProps: 'opacity,transform,visibility' });
  if (loader) loader.style.display = 'none';
}

/* Hero: mouse tilt on the code window */
if (finePointer && !reduce) {
  const rx = gsap.quickTo(heroWin, 'rotationX', { duration: 0.9, ease: 'power3.out' });
  const ry = gsap.quickTo(heroWin, 'rotationY', { duration: 0.9, ease: 'power3.out' });
  $('#hero').addEventListener('pointermove', (e) => {
    const r = $('#hero').getBoundingClientRect();
    rx(((e.clientY - r.top) / r.height - 0.5) * -9);
    ry(((e.clientX - r.left) / r.width - 0.5) * 12);
  });
}

/* Hero: scroll-out parallax */
if (!reduce) {
  gsap.timeline({ scrollTrigger: { trigger: '#hero', start: 'top top', end: 'bottom top', scrub: true } })
    .to('.hero-copy', { yPercent: -14, ease: 'none' }, 0)
    .to('.hero-visual', { yPercent: -10, ease: 'none' }, 0)
    .to('#heroGl', { opacity: 0.15, ease: 'none' }, 0);
}

/* ═══════════════════════════════════════════════════════════════════
   HERO — WebGL particle wave (lazy, desktop + motion-OK only)
═══════════════════════════════════════════════════════════════════ */
async function initHeroGL() {
  const canvas = $('#heroGl');
  if (!canvas || reduce) return;

  let THREE;
  try { THREE = await import('/static/vendor/three/three.module.min.js'); }
  catch (e) { console.warn('Three.js failed to load; hero falls back to plain background'); return; }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'high-performance' });
  } catch (e) { console.warn('WebGL unavailable'); return; }

  const small = innerWidth < 700;
  const dpr = Math.min(devicePixelRatio || 1, small ? 1.5 : 1.75);
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 100);
  camera.position.set(0, 4.4, 10.5);
  camera.lookAt(0, -0.6, 0);

  const COLS = small ? 64 : 150;
  const ROWS = small ? 38 : 88;
  const W = 34, D = 28;
  const count = COLS * ROWS;
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const k = j * COLS + i;
      pos[k * 3] = (i / (COLS - 1) - 0.5) * W;
      pos[k * 3 + 1] = 0;
      pos[k * 3 + 2] = (j / (ROWS - 1) - 0.5) * D;
      seed[k] = Math.random();
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

  const readAccent = () => new THREE.Color(getComputedStyle(root).getPropertyValue('--accent').trim() || '#3fe0a0');
  const isLight = () => root.getAttribute('data-theme') === 'light';

  const uniforms = {
    uTime: { value: 0 },
    uSize: { value: 4.2 * dpr },
    uMouse: { value: new THREE.Vector2(99, 99) },
    uColor: { value: readAccent() },
    uAlpha: { value: 1 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: isLight() ? THREE.NormalBlending : THREE.AdditiveBlending,
    vertexShader: `
      uniform float uTime; uniform float uSize; uniform vec2 uMouse;
      attribute float aSeed; varying float vH; varying float vFog;
      void main() {
        vec3 p = position;
        float w = sin(p.x * 0.55 + uTime * 0.8) * 0.34
                + sin(p.z * 0.70 - uTime * 0.6) * 0.30
                + sin((p.x + p.z) * 0.30 + uTime * 0.4) * 0.26;
        float d = distance(p.xz, uMouse);
        float ripple = exp(-d * 0.45) * sin(d * 3.2 - uTime * 3.2) * 0.7;
        p.y = w + ripple;
        vH = p.y;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vFog = clamp(1.0 - (-mv.z - 6.0) / 22.0, 0.0, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uSize * (0.7 + aSeed * 0.9) * (11.0 / -mv.z) * (1.0 + abs(ripple) * 0.9);
      }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uAlpha; varying float vH; varying float vFog;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r = length(c);
        if (r > 0.5) discard;
        float a = smoothstep(0.5, 0.0, r);
        a *= 0.4 + 0.9 * smoothstep(-0.7, 1.1, vH);
        a *= vFog * uAlpha * 1.5;
        gl_FragColor = vec4(uColor, a);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.position.y = -1.2;
  scene.add(points);

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  new ResizeObserver(resize).observe(canvas);

  // follow the theme
  new MutationObserver(() => {
    uniforms.uColor.value = readAccent();
    mat.blending = isLight() ? THREE.NormalBlending : THREE.AdditiveBlending;
    mat.needsUpdate = true;
  }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });

  // mouse → world position on the wave plane (smoothed)
  const target = new THREE.Vector2(99, 99);
  addEventListener('pointermove', (e) => {
    const nx = (e.clientX / innerWidth) * 2 - 1;
    const ny = (e.clientY / innerHeight) * 2 - 1;
    target.set(nx * 10, ny * 6 + 1.5);
  }, { passive: true });

  let visible = true;
  new IntersectionObserver(([en]) => { visible = en.isIntersecting; }, { threshold: 0 }).observe($('#hero'));

  const clock = new THREE.Clock();
  const frame = () => {
    if (!visible || document.hidden) return;
    uniforms.uTime.value = clock.getElapsedTime();
    uniforms.uMouse.value.lerp(target, 0.08);
    points.rotation.y = Math.sin(uniforms.uTime.value * 0.1) * 0.08 + (scrollY / innerHeight) * 0.25;
    renderer.render(scene, camera);
  };
  gsap.ticker.add(frame);
  gsap.fromTo(canvas, { opacity: 0 }, { opacity: 1, duration: 2.4, ease: 'power2.out', delay: 0.4 });
}

const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 250));
idle(() => initHeroGL());

/* ═══════════════════════════════════════════════════════════════════
   MARQUEE — loops, reacts to scroll velocity
═══════════════════════════════════════════════════════════════════ */
(() => {
  const track = $('.marquee-track');
  if (!track) return;
  track.innerHTML += track.innerHTML;
  if (reduce) return;
  const loop = gsap.to(track, { xPercent: -50, duration: 46, ease: 'none', repeat: -1 });
  let boost = 0, dir = 1, dirSmooth = 1;
  ScrollTrigger.create({
    onUpdate: (self) => {
      boost = Math.min(Math.abs(self.getVelocity()) / 420, 9);
      dir = self.direction === 0 ? dir : self.direction;
    },
  });
  gsap.ticker.add(() => {
    boost *= 0.93;
    dirSmooth += (dir - dirSmooth) * 0.08;
    loop.timeScale(dirSmooth * (1 + boost));
  });
})();

/* ═══════════════════════════════════════════════════════════════════
   HOW IT WORKS — pinned, scroll-scrubbed story (desktop)
═══════════════════════════════════════════════════════════════════ */
const how = $('#how-it-works');
const mm = gsap.matchMedia();

if (reduce) how.classList.add('how-static');

mm.add('(min-width: 1001px) and (prefers-reduced-motion: no-preference)', () => {
  const steps = $$('.how-step');
  const win = $('#howWin');
  const lines = $$('.how-code .ln', win);
  const share = $('.how-share', win);
  const chip = $('.how-chip');

  gsap.set(lines, { opacity: 0, y: 10 });
  gsap.set(share, { opacity: 0, y: 24 });
  gsap.set(chip, { opacity: 0, y: 10 });
  gsap.set('.lang-b', { opacity: 0, y: 6 });

  // The code window plays ONCE, on its own clock, when the section arrives.
  // (Scroll only drives the step list on the left, so nothing here jitters.)
  const tl = gsap.timeline({ paused: true, defaults: { ease: 'power3.out' } });
  tl.to(lines, { opacity: 1, y: 0, duration: 0.45, stagger: 0.1 }, 0)            // code arrives
    .to(win, { '--hl': 1, duration: 0.6, ease: 'power1.inOut' }, 0.55)             // syntax colours in
    .to('.lang-a', { opacity: 0, y: -6, duration: 0.25 }, 0.6)                     // language detected
    .to('.lang-b', { opacity: 1, y: 0, duration: 0.35 }, 0.75)
    .to(share, { opacity: 1, y: 0, duration: 0.5 }, 1.1)                           // link appears
    .to(chip, { opacity: 1, y: 0, duration: 0.45 }, 1.35);

  ScrollTrigger.create({
    trigger: '.how-pin',
    start: 'top 75%',
    once: true,
    onEnter: () => tl.play(),
  });

  ScrollTrigger.create({
    trigger: '.how-pin',
    start: 'top top',
    end: '+=230%',
    pin: true,
    onUpdate: (self) => {
      const i = clamp(Math.floor(self.progress * 3), 0, 2);
      steps.forEach((s, k) => s.classList.toggle('is-active', k === i));
    },
  });

  return () => { // runs when the media query stops matching
    tl.kill();
    gsap.set([lines, share, chip, '.lang-a', '.lang-b', win], { clearProps: 'all' });
  };
});

/* ═══════════════════════════════════════════════════════════════════
   FILES — pinned horizontal scroll (desktop)
═══════════════════════════════════════════════════════════════════ */
mm.add('(min-width: 1001px) and (prefers-reduced-motion: no-preference)', () => {
  const rail = $('.files-rail');
  if (!rail) return;
  const dist = () => Math.max(0, rail.scrollWidth - innerWidth + 40);

  const move = gsap.to(rail, {
    x: () => -dist(),
    ease: 'none',
    scrollTrigger: {
      trigger: '.files-pin',
      start: 'top top',
      end: () => '+=' + dist(),
      pin: true,
      scrub: 1,
      invalidateOnRefresh: true,
    },
  });

  $$('.ftype, .fshare').forEach((c) => {
    gsap.from(c, {
      y: 70, rotate: 3, opacity: 0.35, ease: 'none',
      scrollTrigger: { trigger: c, containerAnimation: move, start: 'left 98%', end: 'left 58%', scrub: true },
    });
  });
});

/* ═══════════════════════════════════════════════════════════════════
   COLLAB — live cursors drifting through the code
═══════════════════════════════════════════════════════════════════ */
(() => {
  const box = $('.collab-code');
  if (!box || reduce) return;
  const a = $('.rc-a', box), b = $('.rc-b', box);
  let tl;

  const build = () => {
    if (tl) tl.kill();
    const code = $('.win-code', box);
    const lineEls = $$('.ln', code);
    if (!lineEls.length) return;
    const lh = lineEls[0].offsetHeight;
    const fs = parseFloat(getComputedStyle(code).fontSize);
    const cw = fs * 0.6;
    const left = 14 + 28 + 12;               // padding + line number + gap
    const top = parseFloat(getComputedStyle(code).paddingTop) || 16;
    const P = (line, col) => ({ x: left + col * cw, y: top + line * lh + lh * 0.15 });

    tl = gsap.timeline({ repeat: -1, defaults: { ease: 'power2.inOut', duration: 1.5 } });
    const pa = [P(1, 24), P(3, 22), P(5, 18), P(4, 28)];
    const pb = [P(2, 14), P(4, 26), P(0, 30), P(3, 6)];
    gsap.set(a, pa[0]); gsap.set(b, pb[0]);
    pa.slice(1).concat(pa[0]).forEach((p, i) => tl.to(a, { ...p }, i * 1.9));
    pb.slice(1).concat(pb[0]).forEach((p, i) => tl.to(b, { ...p }, i * 1.9 + 0.5));
  };

  build();
  ScrollTrigger.addEventListener('refresh', build);
  ScrollTrigger.create({
    trigger: '.collab-visual', start: 'top bottom', end: 'bottom top',
    onToggle: (self) => (tl ? (self.isActive ? tl.play() : tl.pause()) : null),
  });
})();

/* ═══════════════════════════════════════════════════════════════════
   REVEALS — everything else slides up as it enters
═══════════════════════════════════════════════════════════════════ */
if (!reduce) {
  const sels = [
    '.features .eyebrow', '.features .h2', '.feat', '.feat-cta',
    '.fintro > *',
    '.collab .eyebrow', '.collab .h2', '.collab .lead', '.collab .check-list', '.collab .waitlist-row',
    '.usecases .eyebrow', '.usecases .h2', '.uc',
    '.cta-title', '.cta-sub', '.cta-actions > *', '.cta-foot',
    '.footer .f-col',
  ];
  sels.forEach((sel) => {
    const items = $$(sel);
    if (!items.length) return;
    gsap.set(items, { opacity: 0, y: 56 });
    ScrollTrigger.batch(items, {
      start: 'top 92%',
      once: true,
      onEnter: (batch) => gsap.to(batch, { opacity: 1, y: 0, duration: 1.2, stagger: 0.09 }),
    });
  });

  // footer wordmark rises
  gsap.from('.footer-word', {
    yPercent: 30, opacity: 0, duration: 1.6,
    scrollTrigger: { trigger: '.footer-word', start: 'top 105%' },
  });
}

/* ═══════════════════════════════════════════════════════════════════
   MAGNETIC BUTTONS + CURSOR RING (desktop pointers only)
═══════════════════════════════════════════════════════════════════ */
if (finePointer && !reduce) {
  $$('[data-magnetic]').forEach((el) => {
    const qx = gsap.quickTo(el, 'x', { duration: 0.7, ease: 'elastic.out(1, 0.45)' });
    const qy = gsap.quickTo(el, 'y', { duration: 0.7, ease: 'elastic.out(1, 0.45)' });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      qx((e.clientX - r.left - r.width / 2) * 0.28);
      qy((e.clientY - r.top - r.height / 2) * 0.4);
    });
    el.addEventListener('pointerleave', () => { qx(0); qy(0); });
  });

  const ring = $('#cursorRing');
  const rx = gsap.quickTo(ring, 'x', { duration: 0.45, ease: 'power3.out' });
  const ry = gsap.quickTo(ring, 'y', { duration: 0.45, ease: 'power3.out' });
  addEventListener('pointermove', (e) => {
    ring.classList.add('on');
    rx(e.clientX); ry(e.clientY);
  }, { passive: true });
  document.addEventListener('pointerover', (e) => {
    const hot = e.target.closest('a, button, [data-magnetic], .uc, .feat');
    gsap.to(ring, { scale: hot ? 1.9 : 1, duration: 0.5 });
  });
  document.addEventListener('pointerleave', () => ring.classList.remove('on'));
}

/* ── Final layout pass once fonts are in ─────────────────────────── */
if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => ScrollTrigger.refresh());
}
addEventListener('load', () => ScrollTrigger.refresh());
