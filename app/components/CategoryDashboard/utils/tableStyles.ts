import { Theme } from '@mui/material/styles';

// Common table header cell styles
export const getTableHeaderCellStyle = (theme: Theme) => ({
  color: theme.palette.text.secondary,
  borderBottom: `2px solid ${theme.palette.divider}`,
  fontWeight: 700,
  fontSize: 'max(var(--n-font-min, 0px), 0.75rem)',
  textTransform: 'uppercase' as const,
  letterSpacing: '0.05em',
  background: 'var(--n-grad-138)',
  padding: '16px'
});

// Common table body cell styles
export const getTableBodyCellStyle = (theme: Theme) => ({
  color: theme.palette.text.primary,
  borderBottom: `1px solid ${theme.palette.divider}`,
  fontWeight: 500,
  fontSize: '0.875rem',
  padding: '16px'
});

// Common table row hover styles
export const TABLE_ROW_HOVER_STYLE = {
  cursor: 'pointer' as const,
  transition: 'all 0.2s ease-in-out'
};

export const getTableRowHoverBackground = (theme: Theme) =>
  'var(--n-grad-139)';

