import React from 'react';
import { styled, useTheme } from '@mui/material/styles';
import Tooltip from '@mui/material/Tooltip';
import StorageIcon from '@mui/icons-material/Storage';
// import CircularProgress from '@mui/material/CircularProgress';
import { useStatus } from '../context/StatusContext';
import { useTranslation } from 'react-i18next';

const Indicator = styled('div')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  padding: '4px 10px',
  borderRadius: '20px',
  backgroundColor: 'var(--n-fill-162)',
  border: `1px solid ${'var(--n-line-163)'}`,
  transition: 'all 0.2s ease-in-out',
  '&:hover': {
    backgroundColor: 'var(--n-fill-164)',
    transform: 'translateY(-1px)',
  },
}));

const StatusDot = styled('div')<{ connected: boolean }>(({ connected }) => ({
  width: '8px',
  height: '8px',
  borderRadius: '50%',
  backgroundColor: connected ? 'var(--n-fill-165)' : 'var(--n-fill-166)',
  position: 'relative',
  '&::after': {
    content: '""',
    position: 'absolute',
    top: -2,
    left: -2,
    right: -2,
    bottom: -2,
    borderRadius: '50%',
    backgroundColor: connected ? 'var(--n-fill-165)' : 'var(--n-fill-166)',
    opacity: 0.4,
    animation: connected ? 'pulse 2s infinite' : 'none',
  },
  '@keyframes pulse': {
    '0%': { transform: 'scale(1)', opacity: 0.4 },
    '70%': { transform: 'scale(2.5)', opacity: 0 },
    '100%': { transform: 'scale(1)', opacity: 0 },
  },
}));

const DatabaseIndicator: React.FC = () => {
  const { isDbConnected } = useStatus();
  const theme = useTheme();
  const { t } = useTranslation(['misc', 'common']);

  return (
    <Tooltip title={isDbConnected ? t('misc:databaseIndicator.connected') : t('misc:databaseIndicator.disconnected')}>
      <Indicator>
        <StorageIcon
          sx={{
            fontSize: '16px',
            color: 'var(--n-ink-167)'
          }}
        />
        <StatusDot connected={isDbConnected} />
      </Indicator>
    </Tooltip>
  );
};

export default DatabaseIndicator;
