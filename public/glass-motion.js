// What makes the glass feel liquid (styles/17-glass.css draws it, this file moves it):
//   light   a highlight runs along the rim: after the pointer, or with the scroll on a phone
//   pull    the whole bar stretches with the scroll and shrinks on the way down, as on an iPhone, and the strip
//           under it is dragged along a moment later
//   press   the bar gives under a finger, then wobbles back
//   drop    a drop of clear glass runs between the menu links and stretches while it moves
// One frame loop serves all of them, and it stops as soon as everything is at rest.
const calm = matchMedia('(prefers-reduced-motion: reduce)'),
  wide = matchMedia('(min-width: 1141px) and (pointer: fine)');
const spring = (stiffness, damping) => ({ x: 0, v: 0, to: 0, stiffness, damping });
const light = { x: spring(90, 19), glow: spring(60, 15) },
  // Below zero the page is being pulled down, above zero it runs up.
  stretch = spring(190, 12),
  tail = spring(120, 10),
  small = spring(170, 19),
  squash = spring(300, 12),
  // The edge in front is quick and the one behind is lazy: that is what stretches the drop.
  drop = { left: spring(420, 34), right: spring(420, 34), element: null, shown: false };
const springs = [light.x, light.glow, stretch, tail, small, squash, drop.left, drop.right];

let surfaces = [],
  nav = null,
  frame = 0,
  before = 0,
  bar = null,
  strip = null,
  scrolled = 0,
  wantsSmall = false,
  finger = null,
  started = false;

function move(part, seconds) {
  part.v += (part.stiffness * (part.to - part.x) - part.damping * part.v) * seconds;
  part.x += part.v * seconds;
}
const resting = (part) => Math.abs(part.v) < 0.02 && Math.abs(part.to - part.x) < 0.005;
const limit = (value, most) => Math.max(-most, Math.min(most, value));

// The open menu and the notifications hang from the bar, so it stays full size under them.
const held = () =>
  document.body.classList.contains('menu-open') || bar?.querySelector('.inbox-pop:not([hidden])');

// A pulled drop: longer along the pull, narrower across it, and it leaves its place a little.
function pullShape(element, height, pull, size, shift, most) {
  const amount = Math.abs(pull),
    long = size * (1 + amount * most - squash.x * 0.1),
    wide = size * (1 - amount * 0.045 + squash.x * 0.012),
    // Running up it stretches upwards, pulled down it stretches downwards.
    lift = pull > 0 ? -height * size * amount * most * 0.7 - pull * 2 : -pull * 5;
  element.style.transform =
    Math.abs(long - 1) + Math.abs(wide - 1) + Math.abs(lift + shift) < 0.002
      ? ''
      : `translateY(${(lift + shift).toFixed(2)}px) scale(${wide.toFixed(4)}, ${long.toFixed(4)})`;
  return height * long + lift + shift - height;
}

function draw(now) {
  // A tab that was away comes back with a huge gap; small fixed steps keep the springs stable.
  const seconds = Math.min((now - before) / 1000, 0.034) / 4;
  before = now;
  small.to = wantsSmall && !held() ? 1 : 0;
  for (let i = 0; i < 4; i++) {
    tail.to = stretch.x;
    for (const part of springs) move(part, seconds);
  }
  stretch.x = limit(stretch.x, 1);
  tail.x = limit(tail.x, 1);
  squash.x = limit(squash.x, 1);
  // The last frame lands exactly on its place.
  const still = springs.every(resting);
  if (still)
    for (const part of springs) {
      part.x = part.to;
      part.v = 0;
    }
  // Read every position first, then write, so a frame never forces a second layout.
  const boxes = surfaces.map((element) => element.getBoundingClientRect()),
    [barHeight, stripHeight] = [bar, strip].map((element) => element?.offsetHeight);
  const x = light.x.x * innerWidth;
  surfaces.forEach((element, i) => {
    if (!boxes[i].width) return;
    const style = element.style;
    style.setProperty('--lx', `${(x - boxes[i].left).toFixed(1)}px`);
    style.setProperty('--glow', limit(light.glow.x, 1).toFixed(3));
  });
  // The strip follows the lower edge of the bar, so the gap between them stays alive but never closes.
  const lower = bar
    ? pullShape(bar, barHeight, stretch.x, 1 - small.x * (wide.matches ? 0.07 : 0.12), 0, 0.17)
    : 0;
  if (strip) pullShape(strip, stripHeight, tail.x, 1 - small.x * 0.04, lower, 0.1);
  if (drop.element) {
    const width = Math.max(drop.right.x - drop.left.x, 8),
      speed = Math.min(Math.abs(drop.left.v + drop.right.v) / 2400, 1);
    drop.element.style.width = `${width.toFixed(1)}px`;
    drop.element.style.transform = `translateX(${drop.left.x.toFixed(1)}px) scaleY(${(1 - speed * 0.26).toFixed(3)})`;
  }
  frame = still ? 0 : requestAnimationFrame(draw);
}
function wake() {
  if (frame || calm.matches) return;
  before = performance.now();
  frame = requestAnimationFrame(draw);
}

function moveDrop(link) {
  if (!drop.element) return;
  const target = link || nav.querySelector('[aria-current="page"]');
  // With nowhere to go home to, it dries up where it is.
  drop.element.classList.toggle('on', Boolean(target && wide.matches));
  if (!target) {
    drop.shown = false;
    return;
  }
  const left = target.offsetLeft,
    right = left + target.offsetWidth,
    forward = left > drop.left.x;
  [drop.left, drop.right].forEach((part, i) => {
    const front = forward === Boolean(i);
    part.stiffness = front ? 460 : 190;
    part.damping = front ? 32 : 21;
    part.to = i ? right : left;
    if (!drop.shown) {
      part.x = part.to;
      part.v = 0;
    }
  });
  drop.shown = true;
  wake();
}

const onScroll = () => {
  const by = window.scrollY - scrolled;
  scrolled = window.scrollY;
  // A jump to another page or section is not a pull.
  if (Math.abs(by) < innerHeight) stretch.v += limit(by * 0.62, 18);
  // Down the page the bar makes room; the first move up, or the top of the page, brings it back.
  if (window.scrollY < 90 || by < -3) wantsSmall = false;
  else if (by > 3) wantsSmall = true;
  light.x.to = 0.5 + 0.42 * Math.sin(window.scrollY / 260);
  light.glow.to = 0.75;
  wake();
};
const onPointer = (event) => {
  if (event.pointerType !== 'mouse') return;
  light.x.to = event.clientX / innerWidth;
  // Brighter as the pointer comes near the bar.
  light.glow.to = 0.55 + 0.45 * Math.max(0, 1 - event.clientY / 260);
  wake();
};
// At the top of the page there is nothing left to scroll, so the glass itself gives under the finger.
const onTouch = (event) => {
  const y = event.touches[0].clientY;
  if (window.scrollY > 0 || held()) finger = null;
  else finger ??= y;
  const by = finger === null ? 0 : Math.max(0, y - finger);
  stretch.to = -by / (by + 130);
  if (by) wake();
};
const onTouchEnd = () => {
  finger = null;
  stretch.to = 0;
  wake();
};
const onPress = (event) => {
  if (!event.target.closest?.('.topbar, .dhikr')) return;
  squash.v += 13;
  light.x.to = event.clientX / innerWidth;
  light.glow.v += 5;
  wake();
};

// Called after every page is drawn: the header is new each time, the springs carry on from where they were.
export function moveGlass() {
  if (calm.matches) return;
  surfaces = [...document.querySelectorAll('.topbar, .dhikr, .inbox-pop, .float-card')];
  scrolled = window.scrollY;
  bar = document.querySelector('.topbar');
  strip = bar && document.querySelector('.dhikr-wrap > .dhikr');
  if (scrolled < 90) wantsSmall = false;
  nav = document.querySelector('.topbar .nav');
  drop.element = null;
  if (nav) {
    drop.element = nav.querySelector('.nav-drop') || document.createElement('span');
    drop.element.className = 'nav-drop';
    drop.element.setAttribute('aria-hidden', 'true');
    nav.prepend(drop.element);
    nav.classList.add('has-drop');
    // On a phone the links of the open menu follow each other in.
    nav.querySelectorAll('a').forEach((link, i) => link.style.setProperty('--i', i));
    const current = nav;
    current.onpointerover = (event) => moveDrop(event.target.closest('a'));
    current.onpointerleave = () => moveDrop(current.querySelector('a:focus-visible'));
    current.onfocusin = (event) => moveDrop(event.target.closest('a'));
    current.onfocusout = () => moveDrop(current.querySelector('a:hover'));
    moveDrop(nav.querySelector('a:hover'));
  }
  if (!started) {
    started = true;
    light.x.x = light.x.to = 0.5;
    light.glow.to = 0.6;
    addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('pointermove', onPointer, { passive: true });
    document.addEventListener('pointerdown', onPress, { passive: true });
    document.addEventListener('touchmove', onTouch, { passive: true });
    document.addEventListener('touchend', onTouchEnd, { passive: true });
    document.addEventListener('touchcancel', onTouchEnd, { passive: true });
    // Someone who reaches the bar with the keyboard gets it at full size.
    document.addEventListener('focusin', (event) => {
      if (!bar?.contains(event.target)) return;
      wantsSmall = false;
      wake();
    });
    // The links change width with the window and once the font arrives.
    addEventListener('resize', () => nav && moveDrop(), { passive: true });
    document.fonts?.ready.then(() => nav && moveDrop(nav.querySelector('a:hover')));
  }
  wake();
}
