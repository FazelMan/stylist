import localFont from 'next/font/local';

// Self-hosted from the vazirmatn npm package (CLAUDE.md: no Google Fonts, no CDN).
export const vazirmatn = localFont({
  src: '../node_modules/vazirmatn/fonts/webfonts/Vazirmatn[wght].woff2',
  variable: '--font-vazirmatn',
  weight: '100 900',
  display: 'swap',
});
