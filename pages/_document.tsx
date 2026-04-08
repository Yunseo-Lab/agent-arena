import { Head, Html, Main, NextScript } from "next/document";

// Custom server + App Router dev mode can still request a pages/_document fallback.
export default function Document() {
  return (
    <Html lang="ko">
      <Head />
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
