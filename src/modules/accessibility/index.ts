/**
 * OfferTrust - Accessibility (A11y) & WCAG 2.1 AA Standards
 * ARIA landmarks, keyboard navigation hooks, high-contrast themes, screen-reader utilities.
 */

export const A11Y_CONFIG = {
  minContrastRatio: 4.5,
  keyboardNavigable: true,
  screenReaderOptimized: true,
  wcagLevel: 'AA' as const,
  ariaLiveRegions: ['status-updates', 'verification-alerts', 'fraud-notifications'],
};
