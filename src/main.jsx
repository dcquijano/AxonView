import { StrictMode } from 'react';
import { preload } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import './index.css';
import { loadWorkspace } from './components/RemoteView';

const native = window.veloxDesktop?.isElectron || Capacitor.isNativePlatform();
// Resolve the initial route before the first render to avoid showing a
// Suspense fallback for an extra frame cycle on every cold launch.
const initialView = native ? loadWorkspace() : import('./App.jsx');
if (!native) {
  preload('./images/guides/thumbs/overview.jpg', { as: 'image', fetchPriority: 'high' });
  const font = document.createElement('link');
  font.rel = 'stylesheet';
  font.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap';
  font.media = 'print';
  font.onload = () => { font.media = 'all'; };
  document.head.append(font);
}

const root = createRoot(document.getElementById('root'));
initialView.then(({ default: View }) => {
  root.render(
    <StrictMode>
      {native ? <main className="min-h-screen bg-white text-slate-900"><View /></main> : <View />}
    </StrictMode>
  );
}).catch(() => {
  root.render(<button type="button" className="p-6 underline" onClick={() => location.reload()}>Reload AxonView</button>);
});
