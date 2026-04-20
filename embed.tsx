
import React from 'react';
import ReactDOM from 'react-dom/client';
import Chatbot from './components/Chatbot';
import { ContentProvider } from './context/ContentContext';
import { ChatProvider } from './context/ChatContext';
import { LiveChatProvider } from './context/LiveChatContext';
// @ts-ignore
import styles from './index.css?inline';

const WIDGET_ROOT_ID = 'eccohost-widget-root';

declare global {
    interface Window {
        initEccohostWidget: (config?: any) => void;
        EccohostWidgetRoot?: ReactDOM.Root;
    }
}

// Updated version log to verify file refresh
console.log("%c[Eccohost] Widget Script Loaded (v2.0)", "color: #41D067; font-weight: bold;");

const initWidget = (config?: any) => {
    console.log("%c[Eccohost] Initializing Widget...", "color: #41D067;");

    if (config) {
        window.EccohostConfig = {
            ...window.EccohostConfig,
            ...config
        };
        console.log("[Eccohost] Configuration applied:", config);
    }

    try {
        let hostElement = document.getElementById(WIDGET_ROOT_ID);
        
        if (!hostElement) {
            hostElement = document.createElement('div');
            hostElement.id = WIDGET_ROOT_ID;
            Object.assign(hostElement.style, {
                position: 'fixed',
                bottom: '0',
                right: '0',
                width: '0',
                height: '0',
                zIndex: '2147483647',
                overflow: 'visible'
            });
            
            if (document.body) {
                document.body.appendChild(hostElement);
            } else {
                console.error("[Eccohost] document.body not found.");
                return;
            }
        }

        const shadow = hostElement.shadowRoot || hostElement.attachShadow({ mode: 'open' });

        // Clean previous styles to prevent duplication on re-init
        shadow.querySelectorAll('style, link').forEach(el => el.remove());

        // Inject Tailwind Styles
        if (styles) {
            const styleSheet = document.createElement('style');
            styleSheet.textContent = styles;
            shadow.appendChild(styleSheet);
        } else {
            console.error("[Eccohost] CSS styles could not be loaded inline.");
        }

        let mountPoint = shadow.getElementById('widget-mount');
        if (!mountPoint) {
            mountPoint = document.createElement('div');
            mountPoint.id = 'widget-mount';
            shadow.appendChild(mountPoint);
        }

        let root = window.EccohostWidgetRoot;
        
        if (!root) {
            root = ReactDOM.createRoot(mountPoint);
            window.EccohostWidgetRoot = root;
        }
        
        root.render(
            <React.StrictMode>
                <div className="font-sans antialiased text-gray-800" style={{ textAlign: 'left' }}>
                    <ContentProvider>
                        <ChatProvider>
                            <LiveChatProvider>
                                <Chatbot />
                            </LiveChatProvider>
                        </ChatProvider>
                    </ContentProvider>
                </div>
            </React.StrictMode>
        );
        console.log("%c[Eccohost] Widget Rendered", "color: #41D067; font-weight: bold;");

    } catch (err) {
        console.error("[Eccohost] Widget Initialization Error:", err);
    }
};

window.initEccohostWidget = initWidget;

// Self-init if no external init happens quickly, mostly for dev testing
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        if (!window.EccohostConfig) initWidget();
    });
} else {
    setTimeout(() => {
        if (!window.EccohostConfig) initWidget();
    }, 100);
}
