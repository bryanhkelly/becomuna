import '@becomuna/brentwood/styles.css';
import './app.css';
import './styles.css';
import { StrictMode, Suspense } from 'react';
import { BrentwoodProvider, Spinner } from '@becomuna/brentwood';
import { createRoot } from 'react-dom/client';
import { App } from './app.js';
import { AddressRouter } from './components/address-router.js';
import { ApiContextProvider } from './lib/api-context.js';
import { SessionProvider } from './lib/session.js';
import { DeviceAppearanceProvider } from './lib/device-appearance-context.js';

const root = document.getElementById('root');
if (!root) throw new Error('Application root element is missing.');

createRoot(root).render(
  <StrictMode>
    <BrentwoodProvider
      locale={navigator.language}
      timeZone={Intl.DateTimeFormat().resolvedOptions().timeZone}
    >
      <AddressRouter>
        <ApiContextProvider>
          <SessionProvider>
            <DeviceAppearanceProvider>
              <Suspense fallback={<Spinner label="Loading workspace…" />}>
                <App />
              </Suspense>
            </DeviceAppearanceProvider>
          </SessionProvider>
        </ApiContextProvider>
      </AddressRouter>
    </BrentwoodProvider>
  </StrictMode>,
);
