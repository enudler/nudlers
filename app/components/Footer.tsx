import React from 'react';
import Image from 'next/image';
import { Box, Typography, Container } from '@mui/material';
import { styled, useTheme } from '@mui/material/styles';
import packageJson from '../package.json';

const StyledFooter = styled('footer')(({ theme }) => ({
    padding: '12px 0',
    marginTop: 'auto',
    borderTop: `1px solid ${theme.palette.divider}`,
    background: 'var(--n-fill-184)',
    backdropFilter: 'blur(10px)',
    transition: 'all 0.3s ease',
}));

const FooterContainer = styled(Container)({
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: '16px',
    '@media (max-width: 600px)': {
        flexDirection: 'column',
        textAlign: 'center',
        gap: '8px',
    },
});

const LogoSection = styled(Box)({
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
});


const VersionTag = styled(Typography)(({ theme }) => ({
    fontSize: 'max(var(--n-font-min, 0px), 0.7rem)',
    color: theme.palette.text.disabled,
    fontWeight: 500,
    letterSpacing: '0.05em',
}));

const Footer: React.FC = () => {
    const _theme = useTheme();

    return (
        <StyledFooter>
            <FooterContainer maxWidth="xl">
                <LogoSection>
                    <Image
                        src="/nudlers-logo.svg"
                        alt="Nudlers Logo"
                        width={20}
                        height={20}
                        style={{ objectFit: 'contain' }}
                    />
                    <Typography
                        variant="body2"
                        sx={{
                            fontWeight: 700,
                            letterSpacing: '-0.02em',
                            background: 'var(--n-cliptext-185)',
                            WebkitBackgroundClip: 'text',
                            WebkitTextFillColor: 'transparent',
                            fontSize: 'max(var(--n-font-min, 0px), 0.85rem)',
                            fontFamily: 'var(--n-footer-font, Inter, sans-serif)'
                        }}
                    >
                        Nudlers
                    </Typography>
                </LogoSection>


                <VersionTag>
                    v{packageJson.version}
                </VersionTag>
            </FooterContainer>
        </StyledFooter>
    );
};

export default Footer;
