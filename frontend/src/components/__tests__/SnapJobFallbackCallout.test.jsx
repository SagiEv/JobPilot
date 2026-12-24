import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import SnapJobFallbackCallout from '../SnapJobFallbackCallout';
import { SNAPJOB_EXTENSION_URL } from '../../utils/constants';

describe('SnapJobFallbackCallout', () => {
    const originalUA = navigator.userAgent;

    afterEach(() => {
        Object.defineProperty(navigator, 'userAgent', {
            value: originalUA,
            configurable: true,
        });
    });

    it('renders SnapJob recovery callout with Open Job Link and Get SnapJob on desktop browsers', () => {
        Object.defineProperty(navigator, 'userAgent', {
            value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36',
            configurable: true,
        });

        render(<SnapJobFallbackCallout jobUrl="https://boards.greenhouse.io/acme/jobs/123" />);

        expect(screen.getByTestId('snapjob-fallback-callout')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /Open Job Link/i })).toHaveAttribute(
            'href',
            'https://boards.greenhouse.io/acme/jobs/123'
        );
        expect(screen.getByRole('link', { name: /Get SnapJob/i })).toHaveAttribute('href', SNAPJOB_EXTENSION_URL);
    });

    it('does not render on mobile browsers', () => {
        Object.defineProperty(navigator, 'userAgent', {
            value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
            configurable: true,
        });

        const { container } = render(<SnapJobFallbackCallout jobUrl="https://example.com/job/1" />);
        expect(container).toBeEmptyDOMElement();
    });

    it('omits Open Job Link for unsafe non-http(s) URLs while still showing Get SnapJob', () => {
        Object.defineProperty(navigator, 'userAgent', {
            value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0.0.0',
            configurable: true,
        });

        render(<SnapJobFallbackCallout jobUrl="javascript:alert(1)" />);
        expect(screen.queryByRole('link', { name: /Open Job Link/i })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: /Get SnapJob/i })).toBeInTheDocument();
    });
});
