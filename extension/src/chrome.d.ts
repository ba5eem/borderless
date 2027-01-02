// The few parts of the extension API used here, as Chrome gives them (Manifest V3). Written out by
// hand because the project takes no package for them.

interface ChromeTab { id?: number; index: number; url?: string }
interface ChromeSender { tab?: ChromeTab; url?: string; frameId?: number }
interface ChromeManifest { version: string; content_scripts?: { matches?: string[]; js?: string[] }[] }
declare const chrome: {
  runtime: {
    id?: string;
    getManifest(): ChromeManifest;
    sendMessage(message: unknown): Promise<unknown>;
    onMessage: { addListener(fn: (message: unknown, sender: ChromeSender, respond: (answer: unknown) => void) => boolean | void): void };
  };
  tabs: {
    /** Without a permission for it the tab's address is not there, and it is not asked for. */
    query(options: { active: boolean; currentWindow: boolean }): Promise<ChromeTab[]>;
    create(options: { url: string; openerTabId?: number; index?: number }): Promise<ChromeTab>;
    remove(tabId: number): Promise<void>;
    sendMessage(tabId: number, message: unknown): Promise<unknown>;
    onRemoved: { addListener(fn: (tabId: number) => void): void };
  };
  storage: { session: { get(key: string): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void>; remove(key: string): Promise<void> } };
};
