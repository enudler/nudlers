import React from 'react';
import { Box, ButtonBase, IconButton } from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import AddIcon from '@mui/icons-material/Add';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../context/LocaleContext';
import { BudgetBar, BudgetMark } from '../BudgetState';

export interface BudgetLineProps {
    category: string;
    spent: number;
    limit: number;
    onEdit: () => void;
    onView: () => void;
}

/** Name and state on the first line, figures on the second, so nothing overlaps on a phone. */
const BudgetLine: React.FC<BudgetLineProps> = ({ category, spent, limit, onEdit, onView }) => {
    const { t } = useTranslation('views');
    const { locale } = useLocale();
    const figure = (n: number) => `₪${Math.round(n).toLocaleString(locale === 'he' ? 'he-IL' : 'en-US')}`;
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, borderBottom: '1px solid', borderColor: 'divider', flexShrink: 0 }}>
            <ButtonBase onClick={onView} sx={{ flex: 1, minWidth: 0, display: 'block', textAlign: 'start', font: 'inherit', paddingBlock: '8px' }}>
                <Box component="span" sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 1 }}>
                    <span>{category}</span>
                    <BudgetMark spent={spent} limit={limit} />
                </Box>
                <Box component="span" className="n-figure" sx={{ display: 'block', fontSize: '24px' }}>
                    <bdi dir="ltr">{figure(spent)}{limit > 0 && ` / ${figure(limit)}`}</bdi>
                    {limit <= 0 && <Box component="span" sx={{ fontSize: '14px', fontStretch: 'normal', fontWeight: 400, marginInlineStart: '6px' }}>{t('budget.spentLabel')}</Box>}
                </Box>
                {limit > 0 && <Box component="span" sx={{ display: 'block' }}><BudgetBar spent={spent} limit={limit} /></Box>}
            </ButtonBase>
            <IconButton aria-label={limit > 0 ? t('budget.editBudget') : t('budget.addBudget')} onClick={onEdit}>
                {limit > 0 ? <EditIcon fontSize="small" /> : <AddIcon fontSize="small" />}
            </IconButton>
        </Box>
    );
};

export default BudgetLine;
