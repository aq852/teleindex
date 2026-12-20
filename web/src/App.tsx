import { useEffect, useState } from 'react';
import { AdminPage } from './pages/AdminPage';
import { HomePage } from './pages/HomePage';

export function App() {
  const [darkMode, setDarkMode] = useState(true);
  const [route, setRoute] = useState<string>(() => window.location.pathname);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = (path: string) => {
    window.history.pushState({}, '', path);
    setRoute(path);
  };

  if (route === '/admin') {
    return <AdminPage onBack={() => navigate('/')} />;
  }

  return (
    <HomePage
      darkMode={darkMode}
      onToggleDark={() => setDarkMode((d) => !d)}
      onOpenAdmin={() => navigate('/admin')}
    />
  );
}

export default App;
