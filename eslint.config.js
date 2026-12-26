const g = (s) => Object.fromEntries(s.split(' ').map((k) => [k, 'readonly']));
export default [
  { ignores: ['dist/', 'node_modules/', 'outputs/', 'work/', 'uploads/', '.claude/', 'public/vendor/'] },
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2025,
      sourceType: 'module',
      globals: g(
        'addEventListener Node HTMLElement console process Buffer URL URLSearchParams fetch AbortSignal setTimeout setInterval clearTimeout clearInterval TextEncoder TextDecoder structuredClone window document localStorage sessionStorage location navigator matchMedia IntersectionObserver ResizeObserver requestAnimationFrame cancelAnimationFrame getComputedStyle BroadcastChannel history performance Image FileReader Blob File FormData devicePixelRatio MutationObserver CSS crypto Notification self Event CustomEvent XMLHttpRequest DOMParser FontFace ReadableStream Response WebSocket Path2D createImageBitmap OffscreenCanvas btoa atob alert confirm scrollTo innerWidth innerHeight',
      ),
    },
    rules: {
      'no-undef': 'error',
      'no-unused-vars': ['error', { ignoreRestSiblings: true, caughtErrors: 'none' }],
      'no-const-assign': 'error',
      'no-import-assign': 'error',
      'no-dupe-keys': 'error',
      'no-unreachable': 'error',
      'no-redeclare': 'error',
    },
  },
];
