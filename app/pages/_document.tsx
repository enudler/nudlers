import { Html, Head, Main, NextScript } from 'next/document';
import { themeCss, themeScript } from '../styles/themes/toCss';

export default function Document() {
  return (
    <Html>
      <Head>
        {/* Theme tokens and the saved choice, both in place before the first paint */}
        <style id="n-theme-tokens" dangerouslySetInnerHTML={{ __html: themeCss() }} />
        <script dangerouslySetInnerHTML={{ __html: themeScript() }} />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <meta name="description" content="Nudlers" />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
} 