import * as React from "react";


import ModeToggle from './ModeToggle';
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Toolbar from "@mui/material/Toolbar";
import Typography from "@mui/material/Typography";

import Container from "@mui/material/Container";

import IconButton from "@mui/material/IconButton";
import Drawer from "@mui/material/Drawer";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Divider from "@mui/material/Divider";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme, styled } from "@mui/material/styles";

import PersonIcon from '@mui/icons-material/Person';
import SettingsIcon from '@mui/icons-material/Settings';
import HistoryIcon from '@mui/icons-material/History';
import SummarizeIcon from '@mui/icons-material/Summarize';
import ViewListIcon from '@mui/icons-material/ViewList';
import DashboardIcon from '@mui/icons-material/Dashboard';
import CreditCardIcon from '@mui/icons-material/CreditCard';
import BackupIcon from '@mui/icons-material/Backup';
import TimelineIcon from '@mui/icons-material/Timeline';


import dynamic from 'next/dynamic';
import DatabaseIndicator from './DatabaseIndicator';
import SyncStatusIndicator from './SyncStatusIndicator';
import RepeatIcon from '@mui/icons-material/Repeat';
import InsightsIcon from '@mui/icons-material/Insights';
import TuneIcon from '@mui/icons-material/Tune';
import Image from 'next/image';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import { useAI } from '../context/AIContext';
import VersionIndicator from './VersionIndicator';
import LockIcon from '@mui/icons-material/Lock';
import LockOpenIcon from '@mui/icons-material/LockOpen';
import { useStatus } from '../context/StatusContext';
import { useTranslation } from 'react-i18next';

const CategoryManagementModal = dynamic(() => import('./CategoryDashboard/components/CategoryManagementModal'), { ssr: false });
const CardVendorsModal = dynamic(() => import('./CardVendorsModal'), { ssr: false });
const DatabaseBackupModal = dynamic(() => import('./DatabaseBackupModal'), { ssr: false });
const SettingsModal = dynamic(() => import('./SettingsModal'), { ssr: false });
const SyncStatusModal = dynamic(() => import('./SyncStatusModal'), { ssr: false });



interface ResponsiveAppBarProps {
  /** Bumped by the phone menu's "More" to open the drawer. */
  moreRequest?: number;
  currentView?: 'dashboard' | 'summary' | 'budget' | 'chat' | 'audit' | 'recurring' | 'design' | 'breakdown' | 'projection' | 'accounts' | 'insights';
  onViewChange?: (view: 'dashboard' | 'summary' | 'budget' | 'chat' | 'audit' | 'recurring' | 'design' | 'breakdown' | 'projection' | 'accounts' | 'insights') => void;
}



const StyledAppBar = styled(AppBar)(({ }) => ({
  background: 'var(--n-glass-bg)',
  backdropFilter: 'blur(12px)',
  borderBottom: '1px solid var(--n-border)',
  boxShadow: 'none',
  color: 'var(--n-text-primary)',
}));

const Logo = styled(Typography)({
  fontFamily: "Inter, Outfit, sans-serif",
  fontWeight: 700,
  letterSpacing: "-0.04em",
  background: 'var(--n-cliptext-185)',
  WebkitBackgroundClip: 'text',
  WebkitTextFillColor: 'transparent',
  backgroundClip: 'text',
  textDecoration: "none",
  cursor: "pointer",
  fontSize: '1.25rem',
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
  '&:hover': {
    transform: 'translateY(-2px)',
    filter: 'brightness(1.2)',
  },
});



import { useView } from "./Layout";



function ResponsiveAppBar({ currentView = 'summary', onViewChange, moreRequest = 0 }: ResponsiveAppBarProps) {
  const theme = useTheme();
  const { t } = useTranslation('nav');
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const [mobileDrawerOpen, setMobileDrawerOpen] = React.useState(false);
  const [desktopDrawerOpen, setDesktopDrawerOpen] = React.useState(true); // Persistent drawer for desktop
  const [isCategoryManagementOpen, setIsCategoryManagementOpen] = React.useState(false);
  const [isCardVendorsOpen, setIsCardVendorsOpen] = React.useState(false);
  const [isBackupOpen, setIsBackupOpen] = React.useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = React.useState(false);

  // Use global sync drawer state
  const { syncDrawerOpen, setSyncDrawerOpen, syncDrawerWidth, setSyncDrawerWidth } = useView();
  const { toggleAI, isOpen: isAIOpen } = useAI();
  const { isVaultLocked, setIsVaultModalOpen, lockVault } = useStatus();

  React.useEffect(() => {
    if (moreRequest) queueMicrotask(() => setMobileDrawerOpen(true));
  }, [moreRequest]);

  const handleDrawerToggle = () => {
    setMobileDrawerOpen(!mobileDrawerOpen);
  };

  const handleDesktopDrawerToggle = () => {
    setDesktopDrawerOpen(!desktopDrawerOpen);
  };

  const handleLogoClick = () => {
    if (isMobile) {
      handleDrawerToggle();
    } else {
      handleDesktopDrawerToggle();
    }
  };

  // Update body class based on drawer state for CSS styling
  React.useEffect(() => {
    if (!isMobile) {
      if (desktopDrawerOpen) {
        document.body.classList.add('drawer-open');
        document.body.classList.remove('drawer-closed');
      } else {
        document.body.classList.add('drawer-closed');
        document.body.classList.remove('drawer-open');
      }
    }
    return () => {
      document.body.classList.remove('drawer-open', 'drawer-closed');
    };
  }, [desktopDrawerOpen, isMobile]);

  // Handle global Escape key to close AI assistant or Sync drawer
  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (syncDrawerOpen) {
          setSyncDrawerOpen(false);
        }
        if (isAIOpen) {
          toggleAI();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [syncDrawerOpen, isAIOpen, setSyncDrawerOpen, toggleAI]);

  const viewMenuItems = [

    { label: t('view.summary'), icon: <SummarizeIcon />, view: 'summary' as const, color: 'var(--n-primary)' },
    { label: t('view.transactions'), icon: <DashboardIcon />, view: 'dashboard' as const, color: 'var(--n-primary)' },
    { label: t('view.breakdown'), icon: <ViewListIcon />, view: 'breakdown' as const, color: 'var(--n-primary)' },
    { label: t('view.insights'), icon: <InsightsIcon />, view: 'insights' as const, color: 'var(--n-primary)' },
    { label: t('view.recurring'), icon: <RepeatIcon />, view: 'recurring' as const, color: 'var(--n-primary)' },
    { label: t('view.projection'), icon: <TimelineIcon />, view: 'projection' as const, color: 'var(--n-primary)' },

    { label: t('view.audit'), icon: <HistoryIcon />, view: 'audit' as const, color: 'var(--n-primary)' },
  ];


  const settingsMenuItems: Array<{ label: string; icon: React.ReactNode; action?: () => void; view?: 'accounts'; color?: string }> = [
    { label: t('view.accounts'), icon: <PersonIcon />, view: 'accounts' as const, color: 'var(--n-primary)' },
    { label: t('menu.categories'), icon: <SettingsIcon />, action: () => setIsCategoryManagementOpen(true) },
    { label: t('menu.cards'), icon: <CreditCardIcon />, action: () => setIsCardVendorsOpen(true) },
    { label: t('menu.backup'), icon: <BackupIcon />, action: () => setIsBackupOpen(true) },
    { label: t('menu.settings'), icon: <TuneIcon />, action: () => setIsSettingsOpen(true) },
  ];



  // Shared drawer content component
  const drawerContent = (isMobile: boolean) => (
    <Box
      sx={{
        width: isMobile ? 250 : 220,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        pb: isMobile ? 8 : 2,
        overflow: 'hidden', // Completely hide scrolling
      }}
      role="presentation"
    >
      {/* Content */}
      <Box sx={{
        flex: 1,
        overflowY: 'auto',
        display: 'flex',
        flexDirection: 'column',
        // Hide scrollbar
        '&::-webkit-scrollbar': { display: 'none' },
        scrollbarWidth: 'none',  /* Firefox */
        msOverflowStyle: 'none',  /* IE and Edge */
      }}>
        {/* Views Section */}
        <Box sx={{ p: 1, pb: 0 }}>
          <Typography sx={{ px: 2, py: 0.5, fontSize: 'max(var(--n-font-min, 0px), 10px)', color: 'text.secondary', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {t('section.views')}
          </Typography>
          <List disablePadding>
            {viewMenuItems.map((item) => (
              <ListItem key={item.label} disablePadding>
                <ListItemButton
                  onClick={() => {
                    onViewChange?.(item.view);
                    if (isMobile) {
                      handleDrawerToggle();
                    }
                  }}
                  className="n-nav-item"
                  aria-current={item.view && currentView === item.view ? 'page' : undefined}
                  sx={{
                    borderRadius: '8px',
                    mx: 1,
                    mb: 0.25,
                    py: 0.5,
                    minHeight: 32,
                    backgroundColor: currentView === item.view ? 'var(--n-fill-82)' : 'transparent',
                    '&:hover': {
                      backgroundColor: theme.palette.action.hover,
                    },
                  }}
                >
                  <ListItemIcon sx={{ color: currentView === item.view ? item.color : 'text.secondary', minWidth: 32, '& .MuiSvgIcon-root': { fontSize: 18 } }}>
                    {item.icon}
                  </ListItemIcon>
                  <ListItemText
                    primary={item.label}
                    sx={{
                      m: 0,
                      '& .MuiTypography-root': {
                        fontSize: 'max(var(--n-font-min, 0px), 0.8125rem)',
                        fontWeight: currentView === item.view ? 600 : 500,
                        color: currentView === item.view ? theme.palette.primary.main : theme.palette.text.secondary,
                      },
                    }}
                  />
                </ListItemButton>
              </ListItem>
            ))}
          </List>
        </Box>

        <Divider sx={{ my: 0.5 }} />

        {/* Settings Section */}
        <Box sx={{ p: 1, pb: 0 }}>
          <Typography sx={{ px: 2, py: 0.5, fontSize: 'max(var(--n-font-min, 0px), 10px)', color: 'text.secondary', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {t('section.settings')}
          </Typography>
          <List disablePadding>
            {settingsMenuItems.map((item) => (
              <ListItem key={item.label} disablePadding>
                <ListItemButton
                  onClick={() => {
                    if (item.view) {
                      onViewChange?.(item.view);
                    } else if (item.action) {
                      item.action();
                    }
                    if (isMobile) {
                      handleDrawerToggle();
                    }
                  }}
                  className="n-nav-item"
                  aria-current={item.view && currentView === item.view ? 'page' : undefined}
                  sx={{
                    borderRadius: '8px',
                    mx: 1,
                    mb: 0.25,
                    py: 0.5,
                    minHeight: 32,
                    backgroundColor: item.view && currentView === item.view ? 'var(--n-fill-82)' : 'transparent',
                    '&:hover': {
                      backgroundColor: theme.palette.action.hover,
                    },
                  }}
                >
                  <ListItemIcon sx={{ color: item.view && currentView === item.view ? (item.color || 'text.secondary') : 'text.secondary', minWidth: 32, '& .MuiSvgIcon-root': { fontSize: 18 } }}>
                    {item.icon}
                  </ListItemIcon>
                  <ListItemText
                    primary={item.label}
                    sx={{
                      m: 0,
                      '& .MuiTypography-root': {
                        fontSize: 'max(var(--n-font-min, 0px), 0.8125rem)',
                        fontWeight: item.view && currentView === item.view ? 600 : 500,
                        color: item.view && currentView === item.view ? theme.palette.primary.main : theme.palette.text.secondary,
                      },
                    }}
                  />
                </ListItemButton>
              </ListItem>
            ))}
          </List>
        </Box>

      </Box>

    </Box>
  );

  // Mobile drawer content
  const mobileDrawer = drawerContent(true);

  return (
    <>
      <StyledAppBar position="fixed">
        <Container maxWidth={false}>
          <Toolbar disableGutters variant="dense" sx={{ minHeight: { xs: '56px', md: '48px' } }}>
            {/* Logo - always visible */}
            <Logo
              variant="h4"
              noWrap
              onClick={handleLogoClick}
              sx={{
                mr: 2,
                display: 'flex',
                fontSize: { xs: '1.2rem', md: '1.5rem' },
              }}
            >
              <Image
                src="/nudlers-logo.svg"
                alt="Nudlers Logo"
                width={32}
                height={32}
                style={{
                  width: 'auto',
                  height: '28px',
                  objectFit: 'contain'
                }}
              />
              Nudlers
            </Logo>

            <Box sx={{ flexGrow: 1 }} />

            {/* Desktop Actions - Only status indicators */}
            <Box sx={{ flexGrow: 0, display: { xs: 'none', md: 'flex' }, alignItems: 'center', gap: '8px' }}>
              <IconButton
                onClick={toggleAI}
                sx={{
                  color: isAIOpen ? 'var(--n-ink-46)' : 'text.primary',
                  background: isAIOpen ? 'var(--n-fill-232)' : 'transparent',
                  transition: 'all 0.2s',
                  '&:hover': {
                    background: 'var(--n-fill-387)',
                    transform: 'scale(1.1)'
                  }
                }}
                title={t('tooltip.aiAssistant')}
              >
                <AutoAwesomeIcon />
              </IconButton>
              <VersionIndicator />
              <SyncStatusIndicator onClick={() => setSyncDrawerOpen(true)} />
              <IconButton
                onClick={() => { if (isVaultLocked) { setIsVaultModalOpen(true); } else { lockVault(); } }}
                sx={{
                  color: isVaultLocked ? 'var(--n-ink-340)' : 'var(--n-ink-388)',
                  background: isVaultLocked ? 'var(--n-fill-389)' : 'var(--n-fill-390)',
                  '&:hover': {
                    background: isVaultLocked ? 'var(--n-fill-391)' : 'var(--n-fill-392)',
                  }
                }}
                title={isVaultLocked ? t('tooltip.vaultLockedClickToUnlock') : t('tooltip.vaultUnlockedClickToLock')}
              >
                {isVaultLocked ? <LockIcon /> : <LockOpenIcon />}
              </IconButton>
              <ModeToggle />
              <DatabaseIndicator />
            </Box>

            {/* Mobile Status Indicators */}
            <Box sx={{ flexGrow: 1, display: { xs: 'flex', md: 'none' }, justifyContent: 'flex-end', alignItems: 'center', gap: 1 }}>
              <IconButton onClick={toggleAI} sx={{ color: isAIOpen ? 'var(--n-ink-46)' : 'text.primary' }}>
                <AutoAwesomeIcon />
              </IconButton>
              <VersionIndicator />
              <SyncStatusIndicator onClick={() => setSyncDrawerOpen(true)} />
              <IconButton
                onClick={() => { if (isVaultLocked) { setIsVaultModalOpen(true); } else { lockVault(); } }}
                sx={{ color: isVaultLocked ? 'var(--n-ink-340)' : 'var(--n-ink-388)' }}
                title={isVaultLocked ? t('tooltip.vaultLocked') : t('tooltip.vaultUnlockedClickToLock')}
              >
                {isVaultLocked ? <LockIcon /> : <LockOpenIcon />}
              </IconButton>
              <ModeToggle />
              <DatabaseIndicator />
            </Box>
          </Toolbar>
        </Container>
      </StyledAppBar>

      {/* Mobile Drawer */}
      <Drawer
        anchor="left"
        open={mobileDrawerOpen}
        onClose={handleDrawerToggle}
        ModalProps={{
          keepMounted: true, // Better open performance on mobile
        }}
        sx={{
          display: { xs: 'block', md: 'none' },
          '& .MuiDrawer-paper': {
            boxSizing: 'border-box',
            width: 250,
            background: 'var(--n-fill-393)',
            backdropFilter: 'blur(12px)',
          },
        }}
      >
        {mobileDrawer}
      </Drawer>

      {/* Desktop Persistent Drawer */}
      <Drawer
        variant="persistent"
        anchor="left"
        open={desktopDrawerOpen}
        sx={{
          display: { xs: 'none', md: 'block' },
          '& .MuiDrawer-paper': {
            boxSizing: 'border-box',
            width: 220,
            background: 'var(--n-fill-184)',
            backdropFilter: 'blur(10px)',
            borderRight: 'none',
            top: '48px', // Height of AppBar
            height: 'calc(100vh - 48px)',
          },
        }}
      >
        {drawerContent(false)}
      </Drawer>
      <CategoryManagementModal
        open={isCategoryManagementOpen}
        onClose={() => setIsCategoryManagementOpen(false)}
        onCategoriesUpdated={() => {
          // Dispatch a custom event to trigger data refresh
          window.dispatchEvent(new CustomEvent('dataRefresh'));
        }}
      />
      <CardVendorsModal
        open={isCardVendorsOpen}
        onClose={() => setIsCardVendorsOpen(false)}
      />
      <DatabaseBackupModal
        open={isBackupOpen}
        onClose={() => setIsBackupOpen(false)}
      />
      <SettingsModal
        open={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
      />
      <SyncStatusModal
        open={syncDrawerOpen}
        onClose={() => setSyncDrawerOpen(false)}
        width={syncDrawerWidth}
        onWidthChange={setSyncDrawerWidth}
        onSyncSuccess={() => {
          window.dispatchEvent(new CustomEvent('dataRefresh'));
        }}
      />
    </>
  );
}

export default ResponsiveAppBar;
