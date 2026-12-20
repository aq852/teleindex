import { useEffect, useState } from 'react';
import { AdminPage } from './pages/AdminPage';
import { FileDetailPage } from './pages/FileDetailPage';
import { HomePage } from './pages/HomePage';
import type { GroupedFileItem } from './utils/titleGroup';

export function App() {
  const [darkMode, setDarkMode] = useState(true);
  const [route, setRoute] = useState<string>(() => window.location.pathname);
  const [selectedGroup, setSelectedGroup] = useState<GroupedFileItem | null>(null);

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
    window.scrollTo(0, 0);
  };

  if (route === '/admin' || route === '/admin/') {
    return <AdminPage onBack={() => navigate('/')} />;
  }

  if (route.startsWith('/file/')) {
    const shortId = route.slice(6).replace(/\/$/, '');
    return (
      <FileDetailPage
        shortId={shortId}
        initialGroup={selectedGroup}
        onBack={() => navigate('/')}
        onOpenFile={(group) => {
          setSelectedGroup(group);
          navigate(`/file/${group.primary.short_id}`);
        }}
      />
    );
  }

  return (
    <HomePage
      darkMode={darkMode}
      onToggleDark={() => setDarkMode((d) => !d)}
      onOpenAdmin={() => navigate('/admin')}
      onOpenFile={(group) => {
        setSelectedGroup(group);
        navigate(`/file/${group.primary.short_id}`);
      }}
    />
  );
}

export default App;
