
import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import Layout from './components/Layout';
import Home from './pages/Home';
import WordPressHosting from './pages/WordPressHosting';
import SharedHosting from './pages/SharedHosting';
import VPSHosting from './pages/VPSHosting';
import CloudHosting from './pages/CloudHosting';
import ResellerHosting from './pages/ResellerHosting';
import Domains from './pages/Domains';
import Support from './pages/Support';
import Contact from './pages/Contact';
import About from './pages/About';
import Terms from './pages/Terms';
import RefundPolicy from './pages/RefundPolicy';
import Admin from './pages/Admin';
import ClientArea from './pages/ClientArea';
import OrderWizard from './pages/OrderWizard';
import VerifyEmail from './pages/VerifyEmail';
import { ContentProvider } from './context/ContentContext';
import { CurrencyProvider } from './context/CurrencyContext';
import { ChatProvider } from './context/ChatContext';
import { LiveChatProvider } from './context/LiveChatContext';

const ScrollToTop = () => {
    const { pathname } = useLocation();
    useEffect(() => {
        window.scrollTo(0, 0);
    }, [pathname]);
    return null;
};

// Main App Component
const App: React.FC = () => {
    return (
        <ContentProvider>
            <CurrencyProvider>
                <ChatProvider>
                    <LiveChatProvider>
                        <BrowserRouter>
                            <ScrollToTop />
                            <Routes>
                                <Route path="/" element={<Layout />}>
                                    <Route index element={<Home />} />
                                    <Route path="wordpress-hosting" element={<WordPressHosting />} />
                                    <Route path="shared-hosting" element={<SharedHosting />} />
                                    <Route path="cloud-hosting" element={<CloudHosting />} />
                                    <Route path="vps-hosting" element={<VPSHosting />} />
                                    <Route path="reseller-hosting" element={<ResellerHosting />} />
                                    <Route path="domains" element={<Domains />} />
                                    <Route path="support" element={<Support />} />
                                    <Route path="contact" element={<Contact />} />
                                    <Route path="about" element={<About />} />
                                    <Route path="terms" element={<Terms />} />
                                    <Route path="refund-policy" element={<RefundPolicy />} />
                                </Route>
                                <Route path="/admin" element={<Admin />} />
                                <Route path="/client-area" element={<ClientArea />} />
                                <Route path="/order" element={<OrderWizard />} />
                                <Route path="/verify-email" element={<VerifyEmail />} />
                            </Routes>
                        </BrowserRouter>
                    </LiveChatProvider>
                </ChatProvider>
            </CurrencyProvider>
        </ContentProvider>
    );
};

export default App;
