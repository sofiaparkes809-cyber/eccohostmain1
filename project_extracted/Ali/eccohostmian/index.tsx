import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

// --- DOMAIN PROTECTION START ---
const allowedHostnames = [
    'eccohost.phonewears.com',
    'eccohost.com',
    'www.eccohost.phonewears.com',
    'www.eccohost.com',
    'localhost',
    '127.0.0.1'
];

const currentHostname = window.location.hostname;
// Assuming Vite/Modern Build Tool: import.meta.env.DEV is available to detect local dev environment.
// Fallback to checking localhost manually if env var not available.
const isDev = (typeof import.meta !== 'undefined' && (import.meta as any).env && (import.meta as any).env.DEV) || currentHostname === 'localhost' || currentHostname === '127.0.0.1';
const isAllowed = isDev || allowedHostnames.includes(currentHostname);

if (!isAllowed) {
    const root = ReactDOM.createRoot(rootElement);
    root.render(
        <div style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center', backgroundColor: '#f3f4f6', color: '#1f2937', fontFamily: 'sans-serif' }}>
            <div style={{ textAlign: 'center', padding: '2rem', backgroundColor: 'white', borderRadius: '1rem', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)', maxWidth: '400px' }}>
                <h1 style={{ fontSize: '1.5rem', fontWeight: 'bold', marginBottom: '0.5rem', color: '#ef4444' }}>Access Denied</h1>
                <p style={{ lineHeight: '1.5' }}>This application is authorized for specific domains only.</p>
            </div>
        </div>
    );
    throw new Error("Unauthorized Domain: " + currentHostname);
}
// --- DOMAIN PROTECTION END ---

interface ErrorBoundaryProps {
  children?: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: any;
}

class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  // Explicitly declare state and props to fix TypeScript errors
  public state: ErrorBoundaryState;
  public props: ErrorBoundaryProps;

  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
    this.props = props;
  }

  static getDerivedStateFromError(error: any): ErrorBoundaryState {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center min-h-screen bg-gray-100 p-8 text-center">
            <div className="bg-white p-8 rounded-2xl shadow-xl max-w-lg w-full">
                <div className="text-red-500 text-5xl mb-4"><i className="fas fa-exclamation-circle"></i></div>
                <h1 className="text-2xl font-bold text-gray-800 mb-2">Something went wrong</h1>
                <p className="text-gray-500 mb-6">The application encountered an unexpected error.</p>
                <div className="bg-gray-100 p-4 rounded-lg text-left overflow-auto max-h-40 mb-6 text-xs text-red-600 font-mono border border-red-200">
                    {this.state.error?.toString()}
                </div>
                <button 
                    onClick={() => {
                        localStorage.clear();
                        window.location.reload();
                    }}
                    className="bg-primary hover:bg-green-600 text-white px-6 py-3 rounded-xl font-bold transition-all shadow-lg w-full"
                >
                    Reset App & Reload
                </button>
            </div>
        </div>
      );
    }

    return this.props.children;
  }
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <ErrorBoundary>
        <App />
    </ErrorBoundary>
  </React.StrictMode>
);