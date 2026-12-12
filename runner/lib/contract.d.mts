// Types for the website, which checks contracts in the browser with this same parser.
export type ContractError = { file: string; line: number; message: string; fix?: string };
export function loadContract(text: string, file?: string): { contract: Record<string, unknown> | null; errors: ContractError[] };
export function formatErrors(errors: ContractError[]): string;
export const STARTER: string;
export const CONTRACT_VERSION: number;
type Field = [string, boolean, number?, number?];
export const SPEC: { ATTACKS: Record<string, Record<string, Field>>; TOP: Record<string, Field>;
  DEADLINE: Record<string, Field>; UNTRUSTED: Record<string, Field> };
export function attackId(a: Record<string, any>, contract: Record<string, any>): string; // eslint-disable-line @typescript-eslint/no-explicit-any
