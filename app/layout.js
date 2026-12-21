import './globals.css';
export const metadata = { title: 'Сімейна медкартка', manifest: '/manifest.json', icons: { icon: '/icon.svg', apple: '/icon.svg' } };
export const viewport = { themeColor: '#0f766e', width: 'device-width', initialScale: 1 };
export default function RootLayout({ children }) { return <html lang="uk"><body>{children}</body></html>; }
