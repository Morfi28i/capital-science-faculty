// The liquid glass of the floating layer (styles/17-glass.css). This file decides how much of it a device gets:
//   .glass-lite  weak devices: the same shape and light, without the live blur
//   --lens       Chromium on a computer: the edges also bend what passes behind them, like thick glass
const apple = /iPhone|iPad|Macintosh/.test(navigator.userAgent),
  weak = !apple && (navigator.hardwareConcurrency <= 4 || navigator.deviceMemory <= 4);
document.documentElement.classList.toggle('glass-lite', weak);
// Other browsers accept url() in backdrop-filter but then draw nothing, so this asks for the engine by name.
const bends =
  !weak &&
  matchMedia('(pointer: fine)').matches &&
  navigator.userAgentData?.brands?.some((brand) => brand.brand === 'Chromium');

const svgNs = 'http://www.w3.org/2000/svg',
  edge = 18; // how far the thick rim reaches inward, in pixels
let defs, sizes;
// Red moves the picture sideways and green up or down; the middle grey leaves it still. Only the rim is coloured.
function lensMap(width, height, radius) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d'),
    image = context.createImageData(width, height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const px = x + 0.5 - width / 2,
        py = y + 0.5 - height / 2,
        qx = Math.abs(px) - width / 2 + radius,
        qy = Math.abs(py) - height / 2 + radius,
        corner = qx > 0 && qy > 0,
        inside = radius - (corner ? Math.hypot(qx, qy) : Math.max(qx, qy)),
        pull = inside < edge ? (1 - Math.max(inside, 0) / edge) ** 2 : 0,
        length = Math.hypot(qx, qy) || 1,
        nx = corner ? qx / length : qx > qy ? 1 : 0,
        ny = corner ? qy / length : qx > qy ? 0 : 1,
        i = (y * width + x) * 4;
      image.data[i] = 128 - 127 * pull * nx * Math.sign(px);
      image.data[i + 1] = 128 - 127 * pull * ny * Math.sign(py);
      image.data[i + 2] = 128;
      image.data[i + 3] = 255;
    }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}
const node = (name, attributes) => {
  const element = document.createElementNS(svgNs, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
};
function fitLens(element) {
  const width = element.offsetWidth,
    height = element.offsetHeight;
  if (!width || !height) return;
  const id = `lens-${element.dataset.lens}`,
    size = `${width}x${height}`;
  element.style.setProperty('--lens', `url(#${id})`);
  // Pages are rebuilt on every navigation; the bar usually keeps its size, and so its lens.
  if (defs.querySelector(`#${id}`)?.dataset.size === size) return;
  const radius = Math.min(parseFloat(getComputedStyle(element).borderRadius) || 0, height / 2),
    filter = node('filter', {
      id,
      filterUnits: 'userSpaceOnUse',
      x: 0,
      y: 0,
      width,
      height,
      'color-interpolation-filters': 'sRGB',
    });
  filter.dataset.size = size;
  filter.append(
    node('feImage', { href: lensMap(width, height, radius), x: 0, y: 0, width, height, result: 'map' }),
    node('feDisplacementMap', {
      in: 'SourceGraphic',
      in2: 'map',
      scale: 46,
      xChannelSelector: 'R',
      yChannelSelector: 'G',
    }),
  );
  defs.querySelector(`#${id}`)?.remove();
  defs.append(filter);
}
// Called after every page is drawn.
export function refreshGlass() {
  if (!bends) return;
  if (!defs) {
    defs = node('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' });
    document.body.append(defs);
    let frame = 0;
    sizes = new ResizeObserver((entries) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => entries.forEach((entry) => fitLens(entry.target)));
    });
  }
  sizes.disconnect();
  document.querySelectorAll('.topbar, .dhikr').forEach((element) => {
    element.dataset.lens ||= element.classList[0];
    sizes.observe(element);
  });
}
