import { fmt, reduceMotion } from '/site/ui.js';

document.addEventListener('click', (e) => {
  const target = e.target.closest('.button,.quick-card,.group-card,.icon-btn,.filter');
  if (!target) return;
  const r = target.getBoundingClientRect(),
    dot = document.createElement('i');
  dot.className = 'ripple';
  dot.style.left = `${e.clientX - r.left}px`;
  dot.style.top = `${e.clientY - r.top}px`;
  target.append(dot);
  setTimeout(() => dot.remove(), 650);
});
function observe() {
  document.documentElement.classList.toggle('can-animate', document.visibilityState === 'visible');
  const io = new IntersectionObserver(
    (es) =>
      es.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('visible');
          io.unobserve(e.target);
        }
      }),
    { threshold: 0.08 },
  );
  document.querySelectorAll('.reveal').forEach((e) => io.observe(e));
  pauseOffscreen();
  countUp();
  // SVG motion paths ignore CSS media queries, so stop the orbiting electrons explicitly.
  if (reduceMotion()) document.querySelectorAll('.atom svg').forEach((svg) => svg.pauseAnimations?.());
}
// Looping animations keep repainting even when they are scrolled out of sight, which is what made long pages
// stutter on phones. Sections out of view get .anim-off (CSS pauses everything inside) and resume on return.
let offscreenIO;
function pauseOffscreen() {
  // Rebuilt for each render so sections from the previous page are let go.
  offscreenIO?.disconnect();
  offscreenIO = new IntersectionObserver(
    (es) => es.forEach((e) => e.target.classList.toggle('anim-off', !e.isIntersecting)),
    { rootMargin: '200px 0px' },
  );
  document.querySelectorAll('#page section, #page .reveal, .footer').forEach((e) => offscreenIO.observe(e));
}
// Phones and low-end machines draw the background network at half the frame rate and a lower pixel density;
// the drift is time-based, so it moves at the same speed and looks the same.
const lowPower =
  matchMedia('(pointer: coarse)').matches ||
  navigator.hardwareConcurrency <= 4 ||
  navigator.deviceMemory <= 4;
// Lets CSS swap the costliest effects (the blurred top bar over the moving background) on these devices.
document.documentElement.classList.toggle('low-power', lowPower);
// Behind the home hero and the sign-in panel: a drifting network of atoms joined by bonds, drawn on a canvas. It only runs
// while the hero is on screen and the tab is visible, and stays still for reduced-motion visitors.
function moleculeField(hero = document.querySelector('.hero')) {
  if (!hero) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'molecule-field';
  canvas.setAttribute('aria-hidden', 'true');
  hero.prepend(canvas);
  const ctx = canvas.getContext('2d'),
    css = getComputedStyle(hero),
    colors = ['--primary', '--gold', '--mint'].map((v) => css.getPropertyValue(v).trim() || '#7fc8a0');
  let w = 0,
    h = 0,
    running = false,
    raf = 0,
    lastFrame = 0;
  // The sign-in panel is opaque, so the hero network under it is skipped while it is open.
  const covered = () =>
    !canvas.closest('.onboarding') && document.querySelector('body > .onboarding:not(.out)');
  const nodes = Array.from({ length: 46 }, (_, i) => ({
    x: Math.random(),
    y: Math.random(),
    vx: (Math.random() - 0.5) * 0.0006,
    vy: (Math.random() - 0.5) * 0.0006,
    r: 1.5 + Math.random() * 2.5,
    c: colors[i % 3],
  }));
  const size = () => {
    const dpr = Math.min(devicePixelRatio || 1, lowPower ? 1.5 : 2);
    w = hero.clientWidth;
    h = hero.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  const draw = (now = 0) => {
    // The hero is rebuilt on every page change; a canvas left behind stops its loop.
    if (!canvas.isConnected) return (running = false);
    if (now && (covered() || (lowPower && now - lastFrame < 30))) {
      if (running) raf = requestAnimationFrame(draw);
      return;
    }
    // Steps are scaled to the time since the last frame (one step = 1/60 s), capped after a pause.
    const steps = lastFrame && now ? Math.min((now - lastFrame) / 16.7, 4) : 1;
    lastFrame = now;
    ctx.clearRect(0, 0, w, h);
    for (const n of nodes) {
      n.x = (n.x + n.vx * steps + 1) % 1;
      n.y = (n.y + n.vy * steps + 1) % 1;
    }
    ctx.lineWidth = 1;
    for (let i = 0; i < nodes.length; i++)
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i],
          b = nodes[j],
          dx = (a.x - b.x) * w,
          dy = (a.y - b.y) * h;
        if (dx > 130 || dx < -130 || dy > 130 || dy < -130) continue;
        const d = Math.hypot(dx, dy);
        if (d > 130) continue;
        ctx.globalAlpha = (1 - d / 130) * 0.35;
        ctx.strokeStyle = a.c;
        ctx.beginPath();
        ctx.moveTo(a.x * w, a.y * h);
        ctx.lineTo(b.x * w, b.y * h);
        ctx.stroke();
      }
    ctx.globalAlpha = 0.8;
    for (const n of nodes) {
      ctx.fillStyle = n.c;
      ctx.beginPath();
      ctx.arc(n.x * w, n.y * h, n.r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (running) raf = requestAnimationFrame(draw);
  };
  size();
  draw();
  if (reduceMotion()) return;
  const setRunning = (on) => {
    if (on === running) return;
    running = on;
    lastFrame = 0;
    if (on) raf = requestAnimationFrame(draw);
    else cancelAnimationFrame(raf);
  };
  let onScreen = true;
  new IntersectionObserver(([e]) => {
    onScreen = e.isIntersecting;
    setRunning(onScreen && document.visibilityState === 'visible' && canvas.isConnected);
  }).observe(canvas);
  document.addEventListener('visibilitychange', () =>
    setRunning(onScreen && document.visibilityState === 'visible' && canvas.isConnected),
  );
  new ResizeObserver(size).observe(hero);
}
// The home-page numbers count up from zero the first time they come into view.
function countUp() {
  const numbers = [...document.querySelectorAll('[data-count]')];
  if (!numbers.length || reduceMotion()) return;
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      io.unobserve(entry.target);
      const el = entry.target,
        target = Number(el.dataset.count),
        start = performance.now();
      const step = (now) => {
        const p = Math.min(1, (now - start) / 1400);
        el.textContent = fmt(Math.round(target * (1 - (1 - p) ** 3)));
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  });
  numbers.forEach((n) => io.observe(n));
}
function confetti(host) {
  if (!host) return;
  const colors = ['#e6b964', '#8fd1a6', '#5aa37a', '#f2efe4', '#f07fb5', '#86a9f0'],
    layer = document.createElement('div');
  layer.className = 'confetti';
  layer.setAttribute('aria-hidden', 'true');
  layer.innerHTML = Array.from(
    { length: 70 },
    (_, i) =>
      `<i style="--x:${Math.random() * 100}%;--d:${1.8 + Math.random() * 1.6}s;--delay:${Math.random() * 0.5}s;--r:${Math.random() * 720 - 360}deg;--c:${colors[i % colors.length]};--w:${6 + Math.random() * 6}px"></i>`,
  ).join('');
  host.append(layer);
  setTimeout(() => layer.remove(), 4200);
}

export { confetti, moleculeField, observe };
