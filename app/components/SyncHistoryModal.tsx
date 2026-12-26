import { useState, useEffect } from 'react';
import { logger } from '../utils/client-logger';
import { useTheme } from '@mui/material/styles';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Button from '@mui/material/Button';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import List from '@mui/material/List';
import ListItemText from '@mui/material/ListItemText';
import ListItemButton from '@mui/material/ListItemButton';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ModalHeader from './ModalHeader';
import dynamic from 'next/dynamic';
import { ScrapeReportTransaction } from './ScrapeReport';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../context/LocaleContext';
const ScrapeReport = dynamic(() => import('./ScrapeReport'), { ssr: false });

interface SyncReport {
    processedTransactions?: ScrapeReportTransaction[];
    [key: string]: unknown;
}

interface SyncHistoryModalProps {
    open: boolean;
    onClose: () => void;
}

interface SyncEvent {
    id: number;
    vendor: string;
    created_at: string;
    status: string;
    message: string;
    triggered_by?: string;
    report_json?: unknown;
    duration_seconds?: number;
}

export default function SyncHistoryModal({ open, onClose }: SyncHistoryModalProps) {
    const theme = useTheme();
    const { t } = useTranslation(['sync', 'common']);
    const { locale } = useLocale();
    const dateLocale = locale === 'he' ? 'he-IL' : 'en-US';
    const [loading, setLoading] = useState(false);
    const [events, setEvents] = useState<SyncEvent[]>([]);
    const [selectedEvent, setSelectedEvent] = useState<SyncEvent | null>(null);
    const [reportLoading, setReportLoading] = useState(false);

    const fetchEvents = async () => {
        setLoading(true);
        try {
            const res = await fetch('/api/scrape-events');
            if (res.ok) {
                const data = await res.json();
                // Filter out non-sync events like whatsapp
                setEvents(data.filter((e: SyncEvent) => e.vendor !== 'whatsapp_summary'));
            }
        } catch (err) {
            logger.error('Failed to fetch sync history', err as Error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (!open) return;
        queueMicrotask(() => {
            fetchEvents();
            setSelectedEvent(null);
        });
    }, [open]);

    const handleSelectEvent = async (event: SyncEvent) => {
        setSelectedEvent(event);

        // Fetch detailed report if missing
        if (!event.report_json || !(event.report_json as SyncReport).processedTransactions) {
            setReportLoading(true);
            try {
                const res = await fetch(`/api/scrape-events/${event.id}/report`);
                if (res.ok) {
                    const reportData = await res.json();
                    setSelectedEvent((prev: SyncEvent | null) => prev && prev.id === event.id ? { ...prev, report_json: reportData } : prev);
                }
            } catch (err) {
                logger.error('Failed to fetch detailed report', err as Error);
            } finally {
                setReportLoading(false);
            }
        }
    };

    const handleBack = () => {
        setSelectedEvent(null);
    };

    const getStatusIcon = (status: string) => {
        if (status === 'success') return <CheckCircleIcon sx={{ color: 'var(--n-ink-101)', fontSize: 20 }} />;
        if (status === 'error') return <ErrorIcon sx={{ color: 'var(--n-error)', fontSize: 20 }} />;
        return <CircularProgress size={20} />;
    };

    return (
        <Dialog
            open={open}
            onClose={onClose}
            maxWidth="md"
            fullWidth
            slotProps={{
                paper: {
                    style: {
                        backgroundColor: 'var(--n-fill-226)',
                        borderRadius: '24px',
                        boxShadow: 'var(--n-shadow-90)',
                        height: '80vh',
                        backgroundImage: 'var(--n-grad-227)',
                    }
                }
            }}
        >
            <ModalHeader
                title={selectedEvent ? t('sync:historyModal.detailsTitle') : t('sync:historyModal.title')}
                onClose={onClose}
                startAction={selectedEvent ? (
                    <Button onClick={handleBack} startIcon={<ArrowBackIcon />} sx={{ mr: 1, minWidth: 'auto' }}>
                        {t('sync:historyModal.back')}
                    </Button>
                ) : undefined}
            />
            <DialogContent style={{ padding: '0 24px 24px', height: '100%', display: 'flex', flexDirection: 'column' }}>
                {selectedEvent ? (
                    <Box sx={{ flex: 1, overflowY: 'auto', mt: 2 }}>
                        <Box sx={{ mb: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <Box>
                                <Typography variant="h6" sx={{ fontWeight: 600 }}>{selectedEvent.vendor}</Typography>
                                <Typography variant="caption" sx={{ color: theme.palette.text.secondary }}>
                                    {new Date(selectedEvent.created_at).toLocaleString(dateLocale)}
                                </Typography>
                            </Box>
                            <Chip
                                label={selectedEvent.status}
                                color={selectedEvent.status === 'success' ? 'success' : 'error'}
                                size="small"
                                variant="outlined"
                            />
                        </Box>

                        {reportLoading ? (
                            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', p: 8, gap: 2 }}>
                                <CircularProgress size={40} />
                                <Typography variant="body2" sx={{ color: 'text.secondary' }}>{t('sync:historyModal.loadingReport')}</Typography>
                            </Box>
                        ) : selectedEvent.report_json ? (
                            <ScrapeReport
                                report={(selectedEvent.report_json as SyncReport).processedTransactions || []}
                                summary={{
                                    ...(selectedEvent.report_json as SyncReport),
                                    duration_seconds: selectedEvent.duration_seconds
                                }}
                            />
                        ) : (
                            <Box sx={{ p: 4, textAlign: 'center', bgcolor: 'var(--n-fill-345)', borderRadius: 2 }}>
                                <Typography variant="body1" sx={{ color: theme.palette.text.primary }}>{t('sync:historyModal.noReport')}</Typography>
                                <Typography variant="caption" sx={{ color: theme.palette.text.secondary, mt: 1, display: 'block' }}>
                                    {selectedEvent.message}
                                </Typography>
                            </Box>
                        )}
                    </Box>
                ) : (
                    <Box sx={{ flex: 1, overflowY: 'auto' }}>
                        {loading ? (
                            <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
                                <CircularProgress />
                            </Box>
                        ) : events.length === 0 ? (
                            <Box sx={{ textAlign: 'center', p: 4 }}>
                                <Typography variant="body2" sx={{ color: 'var(--n-ink-245)' }}>{t('sync:historyModal.empty')}</Typography>
                            </Box>
                        ) : (
                            <List>
                                {events.map((event: SyncEvent) => (
                                    <div key={event.id}>
                                        <ListItemButton
                                            onClick={() => handleSelectEvent(event)}
                                            sx={{
                                                borderRadius: 2,
                                                mb: 1,
                                                border: `1px solid ${theme.palette.divider}`,
                                                '&:hover': {
                                                    bgcolor: 'var(--n-fill-345)',
                                                    borderColor: theme.palette.text.secondary
                                                }
                                            }}
                                        >
                                            <ListItemText
                                                primary={
                                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                                        {getStatusIcon(event.status)}
                                                        <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                                                            {event.vendor}
                                                        </Typography>
                                                        <Typography variant="caption" sx={{ color: 'var(--n-ink-245)' }}>
                                                            {t('sync:historyModal.via', { source: event.triggered_by || t('sync:historyModal.manual') })}
                                                        </Typography>
                                                    </Box>
                                                }
                                                secondary={
                                                    <Box sx={{ mt: 0.5 }}>
                                                        <Typography variant="body2" sx={{ color: theme.palette.text.primary, fontSize: 'max(var(--n-font-min, 0px), 0.85rem)' }} noWrap>
                                                            {event.message}
                                                        </Typography>
                                                        <Typography variant="caption" sx={{ color: theme.palette.text.secondary }}>
                                                            {new Date(event.created_at).toLocaleString()}
                                                        </Typography>
                                                    </Box>
                                                }
                                            />
                                            <PlayArrowIcon sx={{ color: 'var(--n-ink-346)' }} fontSize="small" />
                                        </ListItemButton>
                                    </div>
                                ))}
                            </List>
                        )}
                    </Box>
                )}
            </DialogContent>
            <DialogActions sx={{ p: 2, borderTop: `1px solid ${theme.palette.divider}` }}>
                <Button onClick={onClose} style={{ color: theme.palette.text.secondary }}>
                    Close
                </Button>
            </DialogActions>
        </Dialog>
    );
}
