// What a first visit starts with, and whether it is offered the setup (setup.ts): needed before the setup itself is.

/** Employers offered as examples. Never saved unless you choose them. */
export const SAMPLE_EMPLOYERS = ['gitlab', 'automattic', 'zapier'];

/**
 * The watchlist to start with when this browser has no saved one. Before #148 the samples were
 * watched for everyone and only written once something else changed, so a returning visitor
 * (one with a last visit or a finished tour) keeps them as real saves; a new one starts empty.
 */
export const startingWatch = ({ returning }: { returning: boolean }) => (returning ? [...SAMPLE_EMPLOYERS] : []);

/** Whether to offer the setup: never after it was done or skipped, or after the old tour. */
export const offerSetup = ({ setup, tourSeen, params = '', hash = '' }: { setup?: unknown; tourSeen?: unknown; params?: string; hash?: string }) => !setup && !tourSeen && !/(^|[?&])tour\b/.test(params) && hash !== '#owner';
