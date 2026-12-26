import React, { useState, useRef, useEffect, useCallback } from 'react';
import { logger } from '../utils/client-logger';
import IconButton from '@mui/material/IconButton';
import TextField from '@mui/material/TextField';
import CircularProgress from '@mui/material/CircularProgress';
import Box from '@mui/material/Box';
import Drawer from '@mui/material/Drawer';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import ListItemIcon from '@mui/material/ListItemIcon';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import SendIcon from '@mui/icons-material/Send';
import SmartToyIcon from '@mui/icons-material/SmartToy';
import PersonIcon from '@mui/icons-material/Person';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import StorageIcon from '@mui/icons-material/Storage';
import CloseIcon from '@mui/icons-material/Close';
import HistoryIcon from '@mui/icons-material/History';
import AddIcon from '@mui/icons-material/Add';
import ChatIcon from '@mui/icons-material/Chat';
import { useAI } from '../context/AIContext';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../context/LocaleContext';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  status?: 'thinking' | 'fetching' | 'streaming' | 'complete' | 'error';
}

interface ChatSession {
  id: number;
  title: string | null;
  created_at: string;
  updated_at: string;
}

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

interface AIAssistantProps {
  screenContext?: ScreenContext;
}

export const DRAWER_WIDTH = 400;

const AIAssistant: React.FC<AIAssistantProps> = ({ screenContext }) => {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const { isOpen, closeAI, initialPrompt, setInitialPrompt } = useAI();
  const { t } = useTranslation('views');
  const { locale } = useLocale();
  const dateLocale = locale === 'he' ? 'he-IL' : 'en-US';

  const QUICK_PROMPTS = [
    { label: t('chat.examples.categoryBreakdown'), prompt: t('chat.examples.categoryBreakdownPrompt') },
    { label: t('chat.examples.topExpenses'), prompt: t('chat.examples.topExpensesPrompt') },
    { label: t('chat.examples.monthlyComparison'), prompt: t('chat.examples.monthlyComparisonPrompt') },
    { label: t('chat.examples.recurringCosts'), prompt: t('chat.examples.recurringCostsPrompt') },
  ];

  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [currentStatus, setCurrentStatus] = useState<string>('');
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<number | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  useEffect(() => {
    if (isOpen && !isMobile && inputRef.current) {
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [isOpen, isMobile]);

  // Load sessions when drawer opens
  useEffect(() => {
    if (isOpen) {
      fetchSessions();
    }
  }, [isOpen]);

  // Handle initial prompt from context (context-aware triggers)
  useEffect(() => {
    if (isOpen && initialPrompt) {
      // If we are already mid-generation, wait? No, just replace or append.
      // Usually triggers start a new context.
      // We will clear existing state if needed or append.
      // Let's verify if we should start a new chat?
      if (!isLoading) {
        // If message list is empty, just send.
        // If not empty, maybe we want to continue conversation?
        // For now, let's just send it.
        sendMessage(initialPrompt);
        setInitialPrompt('');
      }
      // If a request is in flight, keep the prompt queued; isLoading flipping
      // back to false re-runs this effect and sends it then.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sendMessage/setInitialPrompt intentionally excluded to avoid send loop
  }, [initialPrompt, isOpen, isLoading]);

  const fetchSessions = async () => {
    try {
      const response = await fetch('/api/chat/history');
      if (response.ok) {
        const data = await response.json();
        setSessions(data);
      }
    } catch (error) {
      logger.error('Failed to fetch sessions', error as Error);
    }
  };

  const fetchMessages = async (sessionId: number) => {
    setIsLoading(true);
    setMessages([]); // Clear current view while loading
    try {
      const response = await fetch(`/api/chat/messages?sessionId=${sessionId}`);
      if (response.ok) {
        const data = await response.json();
        setMessages(data.map((m: { timestamp: string;[key: string]: unknown }) => ({
          ...m,
          timestamp: new Date(m.timestamp),
          status: 'complete'
        })));
        setCurrentSessionId(sessionId);
        setShowHistory(false); // Go back to chat
      }
    } catch (error) {
      logger.error('Failed to fetch messages', error as Error);
    } finally {
      setIsLoading(false);
    }
  };

  const startNewChat = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    setCurrentSessionId(null);
    setMessages([]);
    setInputValue('');
    setShowHistory(false);
    setIsLoading(false);
    setCurrentStatus('');
  };

  const deleteSession = async (e: React.MouseEvent, sessionId: number) => {
    e.stopPropagation();
    try {
      const response = await fetch('/api/chat/history', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: sessionId })
      });
      if (response.ok) {
        setSessions(prev => prev.filter(s => s.id !== sessionId));
        if (currentSessionId === sessionId) {
          startNewChat();
        }
      }
    } catch (error) {
      logger.error('Failed to delete session', error as Error);
    }
  };

  const sendMessage = useCallback(async (messageText: string) => {
    if (!messageText.trim() || isLoading) return;

    // Cancel any previous request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: messageText.trim(),
      timestamp: new Date(),
    };

    const assistantMessageId = (Date.now() + 1).toString();
    const assistantMessage: Message = {
      id: assistantMessageId,
      role: 'assistant',
      content: '',
      timestamp: new Date(),
      status: 'thinking',
    };

    setMessages(prev => [...prev, userMessage, assistantMessage]);
    setInputValue('');
    setIsLoading(true);
    setCurrentStatus(t('chat.thinking'));

    // Set a timeout
    const timeoutId = setTimeout(() => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        setMessages(prev => prev.map(m =>
          m.id === assistantMessageId
            ? { ...m, content: t('chat.errorTimedOut'), status: 'error' }
            : m
        ));
        setIsLoading(false);
        setCurrentStatus('');
      }
    }, 45000);

    try {
      const response = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: messageText,
          context: screenContext,
          sessionId: currentSessionId
        }),
        signal: abortControllerRef.current.signal,
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || t('chat.errorFailedToGet'));
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error(t('chat.errorNoResponseStream'));

      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const data = JSON.parse(line.slice(6));

              // Handle session assignment
              if (data.status === 'session_assigned' && !currentSessionId) {
                setCurrentSessionId(data.sessionId);
                // We don't need to refetch full sessions list immediately visibly,
                // but good to update it in background
                fetchSessions();
              }

              if (data.error) {
                setMessages(prev => prev.map(m =>
                  m.id === assistantMessageId
                    ? { ...m, content: t('chat.errorWithMessage', { message: data.error }), status: 'error' }
                    : m
                ));
                setCurrentStatus('');
              } else if (data.status === 'thinking') {
                setCurrentStatus(t('chat.thinking'));
              } else if (data.status === 'fetching_data') {
                const statusMsg = data.message || t('chat.fetchingDynamic', { what: data.functions?.join(', ') || t('chat.fetchingFallback') });
                setCurrentStatus(statusMsg);
                setMessages(prev => prev.map(m =>
                  m.id === assistantMessageId
                    ? { ...m, status: 'fetching', content: '' }
                    : m
                ));
              } else if (data.status === 'streaming' || data.status === 'complete') {
                setCurrentStatus(data.status === 'streaming' ? t('chat.writing') : '');
                setMessages(prev => prev.map(m =>
                  m.id === assistantMessageId
                    ? {
                      ...m,
                      content: data.text || '',
                      status: data.done ? 'complete' : 'streaming'
                    }
                    : m
                ));
              }
            } catch (e) {
              logger.error('Failed to parse SSE data', e as Error);
            }
          }
        }
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        return;
      }
      setMessages(prev => prev.map(m =>
        m.id === assistantMessageId
          ? { ...m, content: t('chat.errorWithMessage', { message: (err as Error).message }), status: 'error' }
          : m
      ));
    } finally {
      clearTimeout(timeoutId);
      setIsLoading(false);
      setCurrentStatus('');
      // If session was created, ensure title is updated
      fetchSessions();
    }
  }, [isLoading, screenContext, currentSessionId, t]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(inputValue);
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(inputValue);
    }
  };

  // Helper to detect Hebrew text
  const isHebrew = (text: string) => {
    return /[\u0590-\u05FF]/.test(text);
  };

  const getStatusIcon = (status?: string) => {
    if (status === 'fetching') {
      return <StorageIcon sx={{ fontSize: 16, color: 'var(--n-ink-1)' }} />;
    }
    return <SmartToyIcon sx={{ fontSize: 16, color: 'var(--n-ink-1)' }} />;
  };

  // Render content
  return (
    <Drawer
      anchor="right"
      open={isOpen}
      onClose={closeAI}
      variant={isMobile ? 'temporary' : 'persistent'}
      ModalProps={{
        keepMounted: true, // Better open performance
        hideBackdrop: !isMobile, // No backdrop on desktop to allow interaction
      }}
      transitionDuration={300}
      slotProps={{
        paper: {
          sx: {
            width: isMobile ? '100%' : 400,
            background: 'var(--n-fill-2)',
            backdropFilter: 'blur(12px)',
            borderLeft: `1px solid ${theme.palette.divider}`,
            boxShadow: 'var(--n-shadow-3)'
          }
        }
      }}
    >
      {/* Header */}
      <Box
        sx={{
          padding: '16px',
          borderBottom: `1px solid ${theme.palette.divider}`,
          display: 'flex',
          alignItems: 'center',
          gap: 1.5,
          background: 'var(--n-fill-4)',
        }}
      >
        <Box sx={{
          width: 40,
          height: 40,
          borderRadius: '12px',
          background: 'var(--n-grad-5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: 'var(--n-shadow-6)'
        }}>
          <AutoAwesomeIcon sx={{ color: 'var(--n-ink-1)', fontSize: 24 }} />
        </Box>

        <Box sx={{ flex: 1 }}>
          <Typography
            variant="subtitle1"
            sx={{
              fontWeight: 700,
              lineHeight: 1.2
            }}>
            {t('chat.title')}
          </Typography>
          <Typography variant="caption" sx={{
            color: "text.secondary"
          }}>
            {currentSessionId
              ? sessions.find(s => s.id === currentSessionId)?.title || t('chat.currentSession')
              : t('chat.newConversation')}
          </Typography>
        </Box>

        <IconButton onClick={() => setShowHistory(!showHistory)} color={showHistory ? 'primary' : 'default'} title={t('chat.historyTitle')}>
          <HistoryIcon />
        </IconButton>
        <IconButton onClick={closeAI} edge="end" title={t('chat.closeTitle')}>
          <CloseIcon />
        </IconButton>
      </Box>
      {/* Content Area */}
      <Box sx={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>

        {showHistory ? (
          // HISTORY VIEW
          (<Box sx={{ flex: 1, overflowY: 'auto' }}>
            <Box sx={{ p: 2 }}>
              <ListItemButton
                onClick={startNewChat}
                sx={{
                  borderRadius: '12px',
                  border: '1px dashed',
                  borderColor: theme.palette.divider,
                  mb: 2,
                  justifyContent: 'center',
                  py: 1.5,
                  color: theme.palette.primary.main
                }}
              >
                <AddIcon sx={{ mr: 1 }} />
                <Typography sx={{
                  fontWeight: 600
                }}>{t('chat.newChat')}</Typography>
              </ListItemButton>

              <Typography variant="overline" sx={{ px: 1, color: 'text.secondary', fontWeight: 700 }}>
                {t('chat.recentConversations')}
              </Typography>

              <List>
                {sessions.map(session => (
                  <ListItem
                    key={session.id}
                    disablePadding
                    secondaryAction={
                      <IconButton edge="end" size="small" onClick={(e) => deleteSession(e, session.id)}>
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    }
                    sx={{
                      mb: 1,
                      '&:hover .MuiIconButton-root': { opacity: 1 }
                    }}
                  >
                    <ListItemButton
                      onClick={() => fetchMessages(session.id)}
                      selected={currentSessionId === session.id}
                      sx={{ borderRadius: '10px' }}
                    >
                      <ListItemIcon sx={{ minWidth: 36 }}>
                        <ChatIcon fontSize="small" color={currentSessionId === session.id ? 'primary' : 'inherit'} />
                      </ListItemIcon>
                      <ListItemText
                        primary={session.title || t('chat.untitledConversation')}
                        secondary={new Date(session.updated_at).toLocaleDateString(dateLocale)}
                        slotProps={{
                          primary: {
                            noWrap: true,
                            sx: { fontSize: '0.9rem', fontWeight: currentSessionId === session.id ? 600 : 400 }
                          }
                        }}
                      />
                    </ListItemButton>
                  </ListItem>
                ))}
              </List>

              {sessions.length === 0 && (
                <Box sx={{ textAlign: 'center', py: 4, color: 'text.secondary' }}>
                  <Typography variant="body2">{t('chat.noHistoryYet')}</Typography>
                </Box>
              )}
            </Box>
          </Box>)
        ) : (
          // CHAT VIEW
          (<Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {/* Messages */}
            <Box sx={{ flex: 1, overflowY: 'auto', p: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
              {messages.length === 0 && !isLoading ? (
                <Box sx={{ mt: 4, textAlign: 'center' }}>
                  <Typography
                    variant="body2"
                    sx={{
                      color: "text.secondary",
                      mb: 3
                    }}>
                    {t('chat.emptyStateAssistantHint')}<br />{t('chat.tryAsking')}
                  </Typography>
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {QUICK_PROMPTS.map((q, i) => (
                      <Box
                        key={i}
                        onClick={() => sendMessage(q.prompt)}
                        sx={{
                          p: 1.5,
                          borderRadius: '10px',
                          background: 'var(--n-fill-7)',
                          border: `1px solid ${theme.palette.divider}`,
                          cursor: 'pointer',
                          textAlign: 'left',
                          fontSize: 'max(var(--n-font-min, 0px), 0.85rem)',
                          transition: 'all 0.2s',
                          '&:hover': {
                            borderColor: theme.palette.primary.main,
                            background: 'var(--n-fill-8)',
                            color: theme.palette.primary.main
                          }
                        }}
                      >
                        {q.label}
                      </Box>
                    ))}
                  </Box>
                </Box>
              ) : (
                messages.map((message) => (
                  <Box
                    key={message.id}
                    sx={{
                      display: 'flex',
                      gap: 1.5,
                      alignSelf: message.role === 'user' ? 'flex-end' : 'flex-start',
                      maxWidth: '90%',
                      flexDirection: message.role === 'user' ? 'row-reverse' : 'row'
                    }}
                  >
                    <Box
                      sx={{
                        width: 28,
                        height: 28,
                        borderRadius: '8px',
                        background: message.role === 'user'
                          ? 'var(--n-grad-9)'
                          : message.status === 'error'
                            ? 'var(--n-grad-10)'
                            : 'var(--n-grad-5)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        mt: 0.5
                      }}
                    >
                      {message.role === 'user' ? (
                        <PersonIcon sx={{ fontSize: 16, color: 'var(--n-ink-1)' }} />
                      ) : (
                        getStatusIcon(message.status)
                      )}
                    </Box>
                    <Box
                      sx={{
                        padding: '10px 14px',
                        borderRadius: message.role === 'user' ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                        background: message.role === 'user'
                          ? 'var(--n-grad-9)'
                          : message.status === 'error'
                            ? 'var(--n-fill-11)'
                            : ('var(--n-fill-12)'),
                        color: message.role === 'user'
                          ? 'var(--n-ink-1)'
                          : message.status === 'error'
                            ? theme.palette.error.main
                            : theme.palette.text.primary,
                        fontSize: '0.9rem',
                        lineHeight: 1.5,
                      }}
                    >
                      {message.content ? (
                        <Box sx={{
                          '& p': { m: 0, mb: 1, '&:last-child': { mb: 0 } },
                          '& ul, & ol': { m: 0, pl: 2, mb: 1 },
                          '& li': { mb: 0.5 },
                          direction: isHebrew(message.content) ? 'rtl' : 'ltr',
                          textAlign: isHebrew(message.content) ? 'right' : 'left',
                        }}>
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>
                            {message.content}
                          </ReactMarkdown>
                        </Box>
                      ) : (
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: theme.palette.text.secondary, fontSize: 'max(var(--n-font-min, 0px), 0.8rem)' }}>
                          <CircularProgress size={12} color="inherit" />
                          {currentStatus || t('chat.thinking')}
                        </span>
                      )}
                    </Box>
                  </Box>
                ))
              )}
              <div ref={messagesEndRef} />
            </Box>
            {/* Input */}
            <Box sx={{ p: 2, borderTop: `1px solid ${theme.palette.divider}`, background: theme.palette.background.paper }}>
              <form onSubmit={handleSubmit} style={{ display: 'flex', gap: 10 }}>
                <TextField
                  inputRef={inputRef}
                  fullWidth
                  multiline
                  maxRows={4}
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  onKeyPress={handleKeyPress}
                  placeholder={t('chat.placeholderShort')}
                  disabled={isLoading}
                  variant="outlined"
                  size="small"
                  sx={{
                    '& .MuiOutlinedInput-root': {
                      borderRadius: '12px',
                      backgroundColor: 'var(--n-fill-13)'
                    }
                  }}
                />
                <IconButton
                  type="submit"
                  disabled={!inputValue.trim() || isLoading}
                  sx={{
                    width: 40,
                    height: 40,
                    borderRadius: '12px',
                    flexShrink: 0,
                    background: inputValue.trim() && !isLoading
                      ? 'var(--n-grad-5)'
                      : theme.palette.action.disabledBackground,
                    color: 'var(--n-ink-1)',
                    '&:hover': {
                      background: 'var(--n-grad-14)',
                    }
                  }}
                >
                  <SendIcon sx={{ fontSize: 18 }} />
                </IconButton>
              </form>
            </Box>
          </Box>)
        )}

      </Box>
    </Drawer>
  );
};

export default AIAssistant;
