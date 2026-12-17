import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { useStore } from './store';
import { Dashboard } from './components/Dashboard';
import { Editor } from './components/Editor';
import { Toaster } from './components/ui';

function App() {
  const loaded = useStore((s) => s.loaded);
  const currentId = useStore((s) => s.currentId);
  const [error, setError] = useState('');
  useEffect(() => {
    useStore.getState().load().catch((e) => setError(String(e)));
  }, []);
  if (error) return <p className="p-8">Could not open saved projects: {error}. Your browser may block storage in private windows.</p>;
  if (!loaded) return null;
  return (
    <>
      {currentId ? <Editor /> : <Dashboard />}
      <Toaster />
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
