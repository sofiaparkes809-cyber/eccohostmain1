import React, { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

const VerifyEmail: React.FC = () => {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();

    useEffect(() => {
        const mode    = searchParams.get('mode');
        const oobCode = searchParams.get('oobCode');
        const apiKey  = searchParams.get('apiKey');

        if (mode === 'resetPassword' && oobCode) {
            // Redirect Firebase's default action URL to our branded reset page
            const params = new URLSearchParams();
            params.set('oobCode', oobCode);
            if (apiKey) params.set('apiKey', apiKey);
            navigate(`/reset-password?${params.toString()}`, { replace: true });
        } else if (mode === 'verifyEmail') {
            navigate('/client-area?notice=use-code', { replace: true });
        } else {
            navigate('/client-area', { replace: true });
        }
    }, [searchParams, navigate]);

    return null;
};

export default VerifyEmail;
