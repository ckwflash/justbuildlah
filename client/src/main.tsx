import { createRoot } from 'react-dom/client';
import { App } from './app';
import './styles.css';
import './mission-layout.css';

const container = document.getElementById('root');
if (!container) throw new Error('missing #root element');
createRoot(container).render(<App />);
