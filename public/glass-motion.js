// What makes the glass feel liquid (styles/17-glass.css draws it, this file moves it):
//   light   a highlight runs along the rim: after the pointer, or with the scroll on a phone
//   pull    the whole bar stretches with the scroll and shrinks on the way down, as on an iPhone, and the strip
//           under it is dragged along a moment later
//   press   the bar gives under a finger, then wobbles back
//   drop    a drop of clear glass runs between the menu links and stretches while it moves; it can also be held and
//           dragged from page to page, and the page under it opens when it is let go
// One frame loop serves all of them, and it stops as soon as everything is at rest.
const calm = matchMedia('(prefers-reduced-motion: reduce)'),
  wide = matchMedia('(min-width: 1141px)');
const spring = (stiffness, damping) => ({ x: 0, v: 0, to: 0, stiffness, damping });
const light = { x: spring(90, 19), glow: spring(60, 15) },
  // Below zero the page is being pulled down, above zero it runs up.
  stretch = spring(190, 12),
  tail = spring(120, 10),
  small = spring(170, 19),
  squash = spring(300, 12),
  // The edge in front is quick and the one behind is lazy: that is what stretches the drop.
  // The links stand in a row on a wide screen and in a column on a phone, so the drop has a start and an end.
  drop = { start: spring(420, 34), end: spring(420, 34), lift: spring(320, 17), element: null, shown: false };
const springs = [light.x, light.glow, stretch, tail, small, squash, drop.start, drop.end, drop.lift];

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
    const size = Math.max(drop.end.x - drop.start.x, 8),
      speed = Math.min(Math.abs(drop.start.v + drop.end.v) / 2400, 1),
      lift = 1 + drop.lift.x * 0.2,
      across = lift * (1 - speed * 0.26),
      row = wide.matches,
      style = drop.element.style;
    style.width = row ? `${size.toFixed(1)}px` : '';
    style.height = row ? '' : `${size.toFixed(1)}px`;
    // A lifted drop is a lens a little larger than its link; along a column it only grows a touch.
    style.transform = row
      ? `translateX(${drop.start.x.toFixed(1)}px) scale(${(1 + drop.lift.x * 0.1).toFixed(3)}, ${across.toFixed(3)})`
      : `translateY(${drop.start.x.toFixed(1)}px) scale(${(1 + drop.lift.x * 0.03 - speed * 0.08).toFixed(3)}, ${(1 + drop.lift.x * 0.1).toFixed(3)})`;
  }
  frame = still ? 0 : requestAnimationFrame(draw);
}
function wake() {
  if (frame || calm.matches) return;
  before = performance.now();
  frame = requestAnimationFrame(draw);
}

const edges = (link) =>
  wide.matches
    ? [link.offsetLeft, link.offsetLeft + link.offsetWidth]
    : [link.offsetTop, link.offsetTop + link.offsetHeight];
function sendDrop(start, end, quick, lazy) {
  const forward = start + end > drop.start.x + drop.end.x;
  [drop.start, drop.end].forEach((part, i) => {
    [part.stiffness, part.damping] = forward === Boolean(i) ? quick : lazy;
    part.to = i ? end : start;
    if (!drop.shown) {
      part.x = part.to;
      part.v = 0;
    }
  });
  drop.shown = true;
  wake();
}
function moveDrop(link) {
  if (!drop.element || hold?.moving) return;
  const target = link || nav.querySelector('[aria-current="page"]');
  // With nowhere to go home to, it dries up where it is.
  drop.element.classList.toggle('on', Boolean(target));
  if (target) sendDrop(...edges(target), [460, 32], [190, 21]);
  else drop.shown = false;
}

// Holding the drop, as on the tab bar of an iPhone: press, drag along the pages, let go on the one to open.
let hold = null,
  letGoAt = -Infinity;
function dragStart(event) {
  if (hold || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  if (!event.target.closest('a')) return;
  hold = { id: event.pointerId, x: event.clientX, y: event.clientY, moving: false, link: null };
}
function dragMove(event) {
  if (event.pointerId !== hold?.id) return;
  const row = wide.matches,
    along = row ? event.clientX - hold.x : event.clientY - hold.y;
  if (!hold.moving) {
    // A hand that shakes a little is still a click.
    if (Math.abs(along) < 7) return;
    hold.moving = true;
    hold.links = [...nav.querySelectorAll('a')].map((link) => ({ link, edges: edges(link) }));
    nav.setPointerCapture(event.pointerId);
    nav.classList.add('is-held');
    drop.element.classList.add('on');
    drop.lift.to = 1;
  }
  const box = nav.getBoundingClientRect(),
    // The bar may be shrunk at this moment, so the finger is measured in the menu's own pixels.
    at = row
      ? ((event.clientX - box.left) * nav.offsetWidth) / box.width
      : ((event.clientY - box.top) * nav.offsetHeight) / box.height,
    middle = ({ edges: [start, end] }) => (start + end) / 2,
    near = hold.links.reduce((best, item) =>
      Math.abs(middle(item) - at) < Math.abs(middle(best) - at) ? item : best,
    ),
    middles = hold.links.map(middle),
    first = Math.min(...middles),
    last = Math.max(...middles),
    inside = Math.max(first, Math.min(last, at)),
    // Past the last page it follows less and less, like a rubber band.
    past = at - inside,
    centre = inside + past / (1 + Math.abs(past) / 26),
    half = (near.edges[1] - near.edges[0]) / 2;
  if (hold.link !== near.link) {
    hold.link?.classList.remove('under');
    near.link.classList.add('under');
    hold.link = near.link;
  }
  sendDrop(centre - half, centre + half, [900, 48], [330, 29]);
}
function dragEnd(event) {
  if (event.pointerId !== hold?.id) return;
  const { moving, link } = hold;
  hold = null;
  if (!moving) return;
  letGoAt = event.timeStamp;
  drop.lift.to = 0;
  link.classList.remove('under');
  const stays = event.type === 'pointercancel' || link.getAttribute('aria-current') === 'page';
  if (stays) {
    nav.classList.remove('is-held');
    moveDrop();
    return;
  }
  // The menu keeps its held look until the new page replaces it, so the old page is not marked again on the way.
  moveDrop(link);
  link.click();
}
// The browser may add a click of its own after a drag; only the page under the drop should open.
function dragClick(event) {
  if (!event.isTrusted || event.timeStamp - letGoAt > 80) return;
  event.preventDefault();
  event.stopPropagation();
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
  hold = null;
  drop.lift.to = 0;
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
    current.onpointerdown = dragStart;
    current.onpointermove = dragMove;
    current.onpointerup = dragEnd;
    current.onpointercancel = dragEnd;
    current.ondragstart = () => false;
    current.addEventListener('click', dragClick, true);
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
    // From a row to a column there is nothing to run along: it starts fresh.
    wide.addEventListener('change', () => (drop.shown = false));
    document.fonts?.ready.then(() => nav && moveDrop(nav.querySelector('a:hover')));
  }
  wake();
}
