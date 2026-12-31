// What Borderless passes to the ATS scanner and reads from its report. The report holds much more.
export interface AtsInput { file?: Uint8Array; fileName?: string; text?: string; jobText?: string; jobUrl?: string }
export interface AtsOptions { data: { onet: unknown; linguist: unknown }; effectiveDate: string }
export interface AtsRequirement { applicable?: boolean; inferred?: boolean; labels?: string[]; text: string; status: string; kind: string }
export interface AtsRecommendation { title: string; message: string; recommendation?: string | null }
export interface AtsReport {
  requirements?: AtsRequirement[];
  recommendations?: AtsRecommendation[];
  scores: { readiness: { display?: number | null } };
}
export function analyze(input: AtsInput, options: AtsOptions): Promise<AtsReport>;
