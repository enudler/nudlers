/** The text an audit row shows when it is expanded. */
export function scrapeEventDetails(event: {
    vendor: string;
    status: string;
    message: string | null;
    report_json?: { body?: string; [key: string]: unknown } | null;
}): string | null {
    const { vendor, status, message, report_json: report } = event;
    if (vendor === 'whatsapp_summary') {
        if (report?.body) return report.body;
    } else if (status !== 'success' && message) {
        // A sync writes its report only on success. Until then the report holds
        // just the credentialId, which must not hide the error.
        return message;
    }
    return report ? JSON.stringify(report, null, 2) : message;
}
