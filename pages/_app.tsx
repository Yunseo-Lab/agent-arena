import type { AppProps } from "next/app";

// Fallback pages router shell for custom-server dev error rendering.
export default function App({ Component, pageProps }: AppProps) {
  return <Component {...pageProps} />;
}
