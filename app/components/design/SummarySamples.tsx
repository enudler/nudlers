import React from 'react';
import { Box, Card, CardContent, Typography } from '@mui/material';
import { BoardHead } from '../summary/BoardSummary';
import WentOutList from '../summary/WentOutList';
import TopCategories from '../summary/TopCategories';
import { BOARD, CATEGORIES, SPENT } from './mockData';

export const BoardSample: React.FC = () => (
    <>
        <BoardHead board={BOARD} onOpenView={() => { }} />
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, gap: 3, mt: 3 }}>
            <WentOutList rows={SPENT} />
            <TopCategories categories={CATEGORIES} />
        </Box>
    </>
);

export const ClassicSample: React.FC = () => (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>
        <Card><CardContent><Typography variant="h4" component="div"><span dir="ltr">−3,222</span></Typography><TopCategories categories={CATEGORIES} /></CardContent></Card>
        <Card><CardContent><WentOutList rows={SPENT} /></CardContent></Card>
    </Box>
);
