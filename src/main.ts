import '@fontsource/chakra-petch/latin-400.css';
import '@fontsource/chakra-petch/latin-500.css';
import '@fontsource/chakra-petch/latin-600.css';
import '@fontsource/chakra-petch/latin-700.css';
import '@fontsource/noto-sans-jp/400.css';
import '@fontsource/noto-sans-jp/700.css';
import './styles/app.css';
import { App } from './app';

const root = document.getElementById('app');
if (root) {
  const app = new App(root);
  // Handle for debugging in the dev server only.
  if (import.meta.env.DEV) (window as unknown as { __app: App }).__app = app;
}
