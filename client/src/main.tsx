import { createRoot } from 'react-dom/client';
import { AppShell } from './app';

const container = document.getElementById('root');
if (!container) throw new Error('missing #root element');
createRoot(container).render(<AppShell />);
