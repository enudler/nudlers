import path from 'path';

// Outside public/: Next serves public/ with no auth check.
export const SCREENSHOTS_DIR = path.join(process.cwd(), 'debug', 'screenshots');
