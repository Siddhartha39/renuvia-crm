import React, { useEffect } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';
import { ThemeProvider } from '../context/ThemeContext';
import { AppRouter } from './router';
import { Toaster } from 'sonner';
import { initializeAnalytics } from '../lib/firebase';

export function App() {
  useEffect(() => {
    // Non-blocking Firebase Analytics initialization
    initializeAnalytics().catch((e) => console.warn('Analytics unavailable:', e));
  }, []);

  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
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
