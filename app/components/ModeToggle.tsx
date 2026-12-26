import React from 'react';
import { IconButton } from '@mui/material';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import LightModeIcon from '@mui/icons-material/LightMode';
import { useColorMode } from '../context/ThemeContext';

/** The light/dark switch, the one component that needs to know which version is on. */
const ModeToggle: React.FC = () => {
    const { mode, toggleColorMode } = useColorMode();
    return (
        <IconButton onClick={toggleColorMode} sx={{ color: 'text.primary' }}>
            {mode === 'dark' ? <LightModeIcon /> : <DarkModeIcon />}
        </IconButton>
    );
};

export default ModeToggle;
