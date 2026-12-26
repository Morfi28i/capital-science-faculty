// Every public page: its address, and the title and description search engines and shared links show.
// The build writes one HTML file per page from this list; the local server and the sitemap use it too.
export const SITE_URL = 'https://capital-science-faculty.vercel.app';
export const pages = {
  '/': {
    title: 'Capital Science — كلية العلوم',
    description:
      'جروبات المواد وملفات المحاضرات والإرشاد الأكاديمي والروابط الرسمية لطلبة كلية العلوم، في مكان واحد.',
  },
  '/subjects': {
    title: 'جروبات المواد · Capital Science — كلية العلوم',
    description: 'روابط جروبات واتساب وفيسبوك لكل مواد كلية العلوم، بالبحث والتصنيف.',
  },
  '/lectures': {
    title: 'ملفات المحاضرات · Capital Science — كلية العلوم',
    description:
      'مكتبة محاضرات كلية العلوم من Google Drive: ملفات PDF وسلايدز وملخصات وفيديوهات، بتتحدث لوحدها.',
  },
  '/slides': {
    title: 'لخصها تجيب عرقها · Capital Science — كلية العلوم',
    description: 'ارفع المحاضرة وخد سلايدز ملخصة جاهزة للتحميل، مجانًا لطلبة كلية العلوم.',
  },
  '/advising': {
    title: 'الإرشاد الأكاديمي · Capital Science — كلية العلوم',
    description: 'جروبات المرشدين الأكاديميين وروابط التواصل لطلبة كلية العلوم.',
  },
  '/official': {
    title: 'الجروبات الرسمية · Capital Science — كلية العلوم',
    description: 'الجروبات والصفحات الرسمية لكلية العلوم وأرقام دعم الطلبة.',
  },
  '/developer': {
    title: 'عن المطور · Capital Science — كلية العلوم',
    description: 'مين عمل موقع Capital Science: Morfi، موشن ديزاينر ومونتير ومطور مواقع.',
  },
  // A student's own page: reachable, but not something to show in search results.
  '/profile': {
    title: 'الملف الشخصي · Capital Science — كلية العلوم',
    description: 'ملفك الطلابي ورسائلك على Capital Science.',
    private: true,
  },
};
const attr = (value) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
// index.html carries <!-- page --> where these tags go. No route means the not-found page.
export function pageHtml(template, route) {
  const page = pages[route],
    title = page?.title || 'الصفحة مش موجودة · Capital Science',
    description = page?.description || pages['/'].description,
    url = SITE_URL + (page ? route : '/');
  const tags = [
    `<title>${attr(title)}</title>`,
    `<meta name="description" content="${attr(description)}" />`,
    !page || page.private
      ? '<meta name="robots" content="noindex" />'
      : `<link rel="canonical" href="${url}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Capital Science" />`,
    `<meta property="og:locale" content="ar_EG" />`,
    `<meta property="og:title" content="${attr(title)}" />`,
    `<meta property="og:description" content="${attr(description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${SITE_URL}/icons/share.png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ];
  return template.replace('<!-- page -->', tags.join('\n    '));
}
export const robotsTxt = `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
export const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.keys(
  pages,
)
  .filter((route) => !pages[route].private)
  .map((route) => `  <url><loc>${SITE_URL}${route}</loc></url>`)
  .join('\n')}\n</urlset>\n`;
