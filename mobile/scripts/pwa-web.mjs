// Prepara la versión web de Billo (dist/) para instalarla en el iPhone como app:
// agrega el manifiesto, el ícono de pantalla de inicio y el modo de pantalla completa.
// Uso: npm run build:web  (después de `expo export -p web`).
import { readFileSync, writeFileSync } from 'node:fs';

const ruta = new URL('../dist/index.html', import.meta.url);
let html = readFileSync(ruta, 'utf8');

if (!html.includes('rel="manifest"')) {
  const etiquetas = [
    '<link rel="manifest" href="/manifest.json" />',
    '<link rel="icon" type="image/png" href="/favicon.png" />',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
    '<meta name="apple-mobile-web-app-capable" content="yes" />',
    '<meta name="mobile-web-app-capable" content="yes" />',
    '<meta name="apple-mobile-web-app-title" content="Billo" />',
    '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />',
    '<meta name="theme-color" content="#111114" />',
    // iOS acerca la página al enfocar un campo con letra menor a 16 px; así se evita.
    '<style>input,textarea,select{font-size:16px !important}',
    // En iOS instalada, height:100% deja una franja abajo; fijar el contenedor cubre toda la pantalla.
    'html,body{height:100%;background:#111114}',
    '#root{position:fixed;top:0;left:0;right:0;bottom:0;height:auto}</style>',
  ].join('\n    ');
  html = html
    .replace('<html lang="en">', '<html lang="es">')
    .replace(/<link rel="icon" href="\/favicon\.ico"\s*\/>/, '')
    .replace(
      /<meta name="viewport"[^>]*>/,
      '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover" />'
    )
    .replace('</head>', `    ${etiquetas}\n  </head>`);
  writeFileSync(ruta, html);
}
console.log('OK dist/index.html listo para instalarse como app web');
