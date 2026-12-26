import React, { useState, createContext, useContext, useEffect } from "react";
import dynamic from "next/dynamic";
import { DateSelectionProvider } from "../context/DateSelectionContext";
import ResponsiveAppBar from "./menu";
import { NotificationProvider } from "./NotificationContext";
import DatabaseErrorScreen from "./DatabaseErrorScreen";
import ErrorBoundary from "./ErrorBoundary";
import Footer from "./Footer";
import { useLayoutParts } from "./layouts/registry";
import { Box, useMediaQuery, useTheme } from "@mui/material";
import { useStatus } from "../context/StatusContext";
import { AIProvider, useAI } from "../context/AIContext";
import GlobalEasterEggManager from "./NumberEasterEgg";

// Duplicated from AIAssistant to avoid importing the full module eagerly
const DRAWER_WIDTH = 400;

// Lazy load view components - only loaded when the user navigates to them
const MonthlySummary = dynamic(() => import("./MonthlySummary"), { ssr: false });
const BudgetDashboard = dynamic(() => import("./BudgetDashboard"), { ssr: false });
const AIAssistant = dynamic(() => import("./AIAssistant"), { ssr: false });
const ScrapeAuditView = dynamic(() => import("./ScrapeAuditView"), { ssr: false });
const RecurringPaymentsView = dynamic(() => import("./RecurringPaymentsView"), { ssr: false });
const ChatView = dynamic(() => import("./ChatView"), { ssr: false });
const BreakdownView = dynamic(() => import("./BreakdownView"), { ssr: false });
const ProjectionView = dynamic(() => import("./ProjectionView"), { ssr: false });
const AccountsView = dynamic(() => import("./AccountsView"), { ssr: false });
const VaultLockScreen = dynamic(() => import("./VaultLockScreen"), { ssr: false });
const InsightsView = dynamic(() => import("./InsightsView"), { ssr: false });

type ViewType = 'dashboard' | 'summary' | 'budget' | 'chat' | 'audit' | 'recurring' | 'design' | 'breakdown' | 'projection' | 'accounts' | 'insights';

// Screen context for AI Assistant
interface ScreenContext {
  view: string;
  dateRange?: {
    startDate: string;
    endDate: string;
    mode: string;
  };
  summary?: {
    totalIncome: number;
    totalExpenses: number;
    creditCardExpenses: number;
    categories: Array<{ name: string; value: number }>;
  };
  transactions?: Array<{
    name: string;
    amount: number;
    category: string;
    date: string;
  }>;
}

interface ViewContextType {
  currentView: ViewType;
  setCurrentView: (view: ViewType) => void;
  screenContext: ScreenContext;
  setScreenContext: (context: ScreenContext) => void;
  syncDrawerOpen: boolean;
  setSyncDrawerOpen: (open: boolean) => void;
  syncDrawerWidth: number;
  setSyncDrawerWidth: (width: number) => void;
}

const ViewContext = createContext<ViewContextType>({
  currentView: 'summary',
  setCurrentView: () => { },
  screenContext: { view: 'summary' },
  setScreenContext: () => { },
  syncDrawerOpen: false,
  setSyncDrawerOpen: () => { },
  syncDrawerWidth: 600,
  setSyncDrawerWidth: () => { },
});

export const useView = () => useContext(ViewContext);
export const useScreenContext = () => {
  const context = useContext(ViewContext);
  return { screenContext: context.screenContext, setScreenContext: context.setScreenContext };
};

interface LayoutProps {
  children: React.ReactNode;
  defaultView?: ViewType;
}

const Layout: React.FC<LayoutProps> = ({ children, defaultView = 'summary' }) => {
  const [currentView, setCurrentView] = useState<ViewType>(defaultView);
  const [screenContext, setScreenContext] = useState<ScreenContext>({ view: 'summary' });
  const [syncDrawerOpen, setSyncDrawerOpen] = useState(false);
  const [syncDrawerWidth, setSyncDrawerWidth] = useState(() => {
    if (typeof window === 'undefined') return 600;
    const saved = localStorage.getItem('syncStatusDrawerWidth');
    return saved ? parseInt(saved, 10) : 600;
  });
  const { dbError, checkDb } = useStatus();
  const [isRetrying, setIsRetrying] = useState(false);
  const [initialCheckDone, setInitialCheckDone] = useState(false);

  const handleRetry = async () => {
    setIsRetrying(true);
    await checkDb();
    setIsRetrying(false);
  };

  useEffect(() => {
    // We consider it "done" once we have a status, but for simplicity
    // we just wait 500ms or until dbError is determined.
    // Actually, we can just use the context's state.
    const timer = setTimeout(() => setInitialCheckDone(true), 500);
    return () => clearTimeout(timer);
  }, []);

  // Update screen context when view changes
  const handleViewChange = React.useCallback((view: ViewType) => {
    setCurrentView(view);
    setScreenContext(prev => ({ ...prev, view }));
  }, []);


  const contextValue = React.useMemo(() => ({
    currentView,
    setCurrentView: handleViewChange,
    screenContext,
    setScreenContext,
    syncDrawerOpen,
    setSyncDrawerOpen,
    syncDrawerWidth,
    setSyncDrawerWidth
  }), [currentView, screenContext, syncDrawerOpen, syncDrawerWidth, handleViewChange]);

  const renderView = () => {
    switch (currentView) {
      case 'summary':
        return <MonthlySummary />;
      case 'budget':
        return <BudgetDashboard />;
      case 'chat':
        return <ChatView />;
      case 'audit':
        return <ScrapeAuditView />;
      case 'recurring':
        return <RecurringPaymentsView />;
      case 'breakdown':
        return <BreakdownView />;
      case 'projection':
        return <ProjectionView />;
      case 'accounts':
        return <AccountsView />;
      case 'insights':
        return <InsightsView />;
      default:
        return children;
    }
  };

  // If DB check failed, block UI
  // We wait for initial check to avoid flashing error screen on first load before ping returns.
  if (dbError && initialCheckDone) {
    return <DatabaseErrorScreen onRetry={handleRetry} isRetrying={isRetrying} />;
  }

  // Show nothing or a loader until we know the DB status to prevent children from crashing
  if (!initialCheckDone) {
    return null; // Or a centralized loading spinner
  }


  return (
    <AIProvider>
      <DateSelectionProvider>
        <VaultLockScreen />
        <LayoutContent
          contextValue={contextValue}
          currentView={currentView}
          handleViewChange={handleViewChange}
          renderView={renderView}
          screenContext={screenContext}
        />
      </DateSelectionProvider>
    </AIProvider>
  );
};

// Extracted inner component to use the AI context 
const LayoutContent: React.FC<{
  contextValue: ViewContextType;
  currentView: ViewType;
  handleViewChange: (view: ViewType) => void;
  renderView: () => React.ReactNode;
  screenContext: ScreenContext;
}> = ({ contextValue, currentView, handleViewChange, renderView, screenContext }) => {
  const { isOpen } = useAI();
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'));
  const { PhoneNav } = useLayoutParts();
  const [moreRequest, setMoreRequest] = useState(0);

  return (
    <NotificationProvider>
      <ViewContext.Provider value={contextValue}>
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            minHeight: '100vh',
            position: 'relative',
            overflow: 'hidden',
            // room for the bottom menu, below the footer too
            paddingBottom: PhoneNav ? { xs: 'calc(64px + env(safe-area-inset-bottom))', md: 0 } : 0,
            backgroundColor: 'var(--n-bg-main)',
            transition: 'margin-right 0.3s ease',
            marginRight: isDesktop ? `${(isOpen ? DRAWER_WIDTH : 0) + (contextValue.syncDrawerOpen ? contextValue.syncDrawerWidth : 0)}px` : 0,
          }}
        >
          {/* Ambient Background Glows */}
          <Box
            className="n-glow"
            sx={{
              position: 'fixed',
              top: '-10%',
              left: '-10%',
              width: '40%',
              height: '40%',
              background: 'var(--n-grad-187)',
              zIndex: 0,
              pointerEvents: 'none',
              filter: 'blur(40px)',
            }}
          />
          <Box
            className="n-glow"
            sx={{
              position: 'fixed',
              bottom: '-10%',
              right: '-10%',
              width: '40%',
              height: '40%',
              background: 'var(--n-grad-188)',
              zIndex: 0,
              pointerEvents: 'none',
              filter: 'blur(40px)',
            }}
          />

          <ResponsiveAppBar
            currentView={currentView}
            onViewChange={handleViewChange}
            moreRequest={moreRequest}
          />
          <Box
            component="main"
            sx={{
              marginTop: { xs: '56px', md: '48px' },
              flex: 1,
              zIndex: 1,
              position: 'relative',
            }}
            className="main-content"
          >
            <ErrorBoundary>
              {renderView()}
            </ErrorBoundary>
          </Box>
          {currentView !== 'chat' && <Footer />}
          {PhoneNav && <PhoneNav currentView={currentView} onViewChange={handleViewChange} onMore={() => setMoreRequest((n) => n + 1)} />}
          <AIAssistant screenContext={screenContext} />
          <GlobalEasterEggManager />
        </Box>
      </ViewContext.Provider>
    </NotificationProvider>
  );
};

export default Layout;
