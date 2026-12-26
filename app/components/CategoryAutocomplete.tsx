import React from 'react';
import {
    Autocomplete,
    TextField,
    Box,
    Tooltip,
    FormControlLabel,
    Checkbox,
    Typography
} from '@mui/material';
import { useTranslation } from 'react-i18next';

interface CategoryAutocompleteProps {
    value: string;
    onChange: (newValue: string) => void;
    options: string[];
    applyToAll?: boolean;
    onApplyToAllChange?: (checked: boolean) => void;
    showApplyToAll?: boolean;
    placeholder?: string;
    autoFocus?: boolean;
}

const CategoryAutocomplete: React.FC<CategoryAutocompleteProps> = ({
    value,
    onChange,
    options,
    applyToAll,
    onApplyToAllChange,
    showApplyToAll = false,
    placeholder,
    autoFocus = false
}) => {
    const { t } = useTranslation('tx');
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <Autocomplete
                value={value}
                onChange={(event, newValue) => onChange(newValue || '')}
                onInputChange={(event, newInputValue) => {
                    // Only update if it's a typed change, to avoid clearing on blur if not intended,
                    // though typically onInputChange handles both.
                    // For freeSolo, we want to capture the text input.
                    if (newInputValue !== undefined) {
                        onChange(newInputValue);
                    }
                }}
                freeSolo
                options={options}
                size="small"
                autoHighlight
                sx={{
                    minWidth: 150,
                    '& .MuiOutlinedInput-root': {
                        '& fieldset': {
                            borderColor: 'var(--n-line-86)',
                        },
                        '&:hover fieldset': {
                            borderColor: 'var(--n-info)',
                        },
                        '&.Mui-focused fieldset': {
                            borderColor: 'var(--n-info)',
                        },
                    },
                }}
                renderInput={(params) => (
                    <TextField
                        {...params}
                        placeholder={placeholder ?? t('table.columnCategory')}
                        autoFocus={autoFocus}
                        sx={{
                            '& .MuiInputBase-input': {
                                fontSize: '14px',
                                padding: '8px 12px',
                            },
                        }}
                    />
                )}
            />
            {showApplyToAll && onApplyToAllChange && (
                <Tooltip title={t('actions.applyToAll')}>
                    <FormControlLabel
                        control={
                            <Checkbox
                                checked={applyToAll}
                                onChange={(e) => onApplyToAllChange(e.target.checked)}
                                size="small"
                                sx={{
                                    color: 'var(--n-ink-87)',
                                    '&.Mui-checked': {
                                        color: 'var(--n-info)',
                                    },
                                    padding: '2px',
                                }}
                            />
                        }
                        label={
                            <Typography sx={{ fontSize: 'max(var(--n-font-min, 0px), 11px)', color: 'var(--n-ink-88)', whiteSpace: 'nowrap' }}>
                                {t('actions.applyToAll')}
                            </Typography>
                        }
                        sx={{ margin: 0 }}
                    />
                </Tooltip>
            )}
        </Box>
    );
};

export default CategoryAutocomplete;
