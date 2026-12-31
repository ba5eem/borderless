export interface IngestedFile { status: string; text: string; blockedReason?: { code: string } | null }
export function ingest(input: Uint8Array | string, options?: { fileName?: string | null; pasted?: boolean; pdfjs?: unknown }): Promise<IngestedFile>;
