import React, { useEffect } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';
import { ThemeProvider } from '../context/ThemeContext';
import { AppRouter } from './router';
import { Toaster } from 'sonner';
import { initializeAnalytics } from '../lib/firebase';

export function App() {
  const [online, setOnline] = React.useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  useEffect(() => {
    // Non-blocking Firebase Analytics initialization
    initializeAnalytics().catch((e) => console.warn('Analytics unavailable:', e));
  }, []);

  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          {!online && (
            <div role="status" className="fixed inset-x-0 bottom-0 z-[100] bg-amber-100 text-amber-950 text-center p-3 text-sm font-bold">
              Offline · Reconnect to sync changes. Keep this window open.
            </div>
          )}
          <AppRouter />
          <Toaster
            position="top-right"
            toastOptions={{
              style: {
                background: 'var(--background)',
                color: 'var(--foreground)',
                border: 'none',
                boxShadow: 'var(--shadow-neu-flat-sm)',
                borderRadius: '20px',
                fontFamily: "'Plus Jakarta Sans', 'DM Sans', sans-serif",
                fontSize: '0.875rem',
                fontWeight: '600',
              },
            }}
          />
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}

export default App;
