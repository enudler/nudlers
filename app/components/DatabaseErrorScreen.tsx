
import React from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import StorageIcon from '@mui/icons-material/Storage';
import RefreshIcon from '@mui/icons-material/Refresh';
import { styled } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';

const Container = styled(Box)({
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    height: '100vh',
    background: 'var(--n-grad-155)',
    color: 'var(--n-ink-30)',
    padding: '2rem',
    textAlign: 'center',
});

const IconWrapper = styled(Box)({
    marginBottom: '2rem',
    padding: '2rem',
    borderRadius: '50%',
    backgroundColor: 'var(--n-fill-11)',
    animation: 'pulse 2s infinite',
    '@keyframes pulse': {
        '0%': { transform: 'scale(1)', boxShadow: 'var(--n-shadow-156)' },
        '70%': { transform: 'scale(1.05)', boxShadow: 'var(--n-shadow-157)' },
        '100%': { transform: 'scale(1)', boxShadow: 'var(--n-shadow-158)' },
    },
});

const StyledButton = styled(Button)({
    marginTop: '2rem',
    padding: '12px 32px',
    borderRadius: '12px',
    background: 'var(--n-grad-159)',
    color: 'var(--n-ink-30)',
    textTransform: 'none',
    fontSize: '1rem',
    fontWeight: 600,
    '&:hover': {
        background: 'var(--n-grad-95)',
        boxShadow: 'var(--n-shadow-160)',
    },
});

interface DatabaseErrorScreenProps {
    onRetry: () => void;
    isRetrying?: boolean;
}

const DatabaseErrorScreen: React.FC<DatabaseErrorScreenProps> = ({ onRetry, isRetrying }) => {
    const { t } = useTranslation(['misc', 'common']);
    return (
        <Container>
            <IconWrapper>
                <StorageIcon sx={{ fontSize: '64px', color: 'var(--n-error)' }} />
            </IconWrapper>
            <Typography variant="h3" sx={{ fontWeight: 700, mb: 2, background: 'var(--n-cliptext-161)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                {t('misc:databaseError.title')}
            </Typography>
            <Typography variant="h6" sx={{ color: 'var(--n-ink-87)', maxWidth: '600px', mb: 4, fontWeight: 400, lineHeight: 1.6 }}>
                {t('misc:databaseError.description')}
            </Typography>
            <StyledButton
                onClick={onRetry}
                disabled={isRetrying}
                startIcon={<RefreshIcon className={isRetrying ? 'spin' : ''} />}
                sx={{
                    '& .spin': { animation: 'spin 1s linear infinite' },
                    '@keyframes spin': { '100%': { transform: 'rotate(360deg)' } }
                }}
            >
                {isRetrying ? t('misc:databaseError.retrying') : t('misc:databaseError.retryButton')}
            </StyledButton>
        </Container>
    );
};

export default DatabaseErrorScreen;
