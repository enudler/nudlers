import { useEffect } from 'react';
import type { AppProps } from 'next/app';
// Fonts are served by the app. A browser downloads a face only when text on screen uses it.
import '@fontsource/assistant/400.css';
import '@fontsource/assistant/500.css';
import '@fontsource/assistant/600.css';
import '@fontsource/assistant/700.css';
import '@fontsource/outfit/300.css';
import '@fontsource/outfit/400.css';
import '@fontsource/outfit/500.css';
import '@fontsource/outfit/600.css';
import '@fontsource/outfit/700.css';
import '@fontsource/outfit/800.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource-variable/noto-sans-hebrew/wdth.css';
import '../styles/globals.css';
import { LocaleProvider } from '../context/LocaleContext';
import { AppThemeProvider } from '../context/ThemeContext';
import { StatusProvider } from '../context/StatusContext';

function MyApp({ Component, pageProps }: AppProps) {
  // Handle chunk load errors globally (e.g. after a new deployment)
  useEffect(() => {
    const handleError = (event: ErrorEvent) => {
      const msg = event.message || '';
      if (msg.includes('Loading chunk') || msg.includes('Failed to load chunk') || msg.includes('Loading CSS chunk')) {
        event.preventDefault();
        const reloadKey = 'chunk-error-reload';
        const lastReload = sessionStorage.getItem(reloadKey);
        if (!lastReload || Date.now() - Number(lastReload) > 30000) {
          sessionStorage.setItem(reloadKey, String(Date.now()));
          window.location.reload();
        }
      }
    };

    window.addEventListener('error', handleError);
    return () => window.removeEventListener('error', handleError);
  }, []);

  return (
    <LocaleProvider>
      <AppThemeProvider>
        <StatusProvider>
          <Component {...pageProps} />
        </StatusProvider>
      </AppThemeProvider>
    </LocaleProvider>
  );
}

export default MyApp;
