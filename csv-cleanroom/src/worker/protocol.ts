import type { EncodingGuess, EncodingId } from '../core/encoding';
import type { ParseIssue } from '../core/parse';
import type { Totals } from '../core/pipeline';
import type { Delimiter, Step, StepStats } from '../core/types';

export interface LoadRequest {
  type: 'load';
  file: Blob;
  name: string;
  encoding: EncodingId | 'auto';
  delimiter: Delimiter | 'auto';
  hasHeader: boolean;
}

export type WorkerRequest =
  | LoadRequest
  | { type: 'addStep'; step: Step }
  | { type: 'undo' }
  | { type: 'reset' }
  | { type: 'rows'; start: number; count: number }
  | { type: 'export'; delimiter: string; bom: boolean; newline: '\r\n' | '\n'; quoteAll: boolean };

export interface FileInfo {
  name: string;
  bytes: number;
  encoding: EncodingId;
  encodingGuess: EncodingGuess;
  encodingOverridden: boolean;
  delimiter: Delimiter;
  delimiterDetected: boolean;
  hasHeader: boolean;
  replacementChars: number;
  issues: ParseIssue[];
  issueCount: number;
  raggedRows: number;
  timings: { readMs: number; decodeMs: number; parseMs: number };
}

export interface AppliedStep {
  step: Step;
  description: string;
  stats: StepStats;
}

export interface Summary {
  /** Increments whenever the current table changes (used to invalidate row caches). */
  version: number;
  headers: string[];
  rowCount: number;
  original: { rows: number; cols: number; headers: string[] };
  steps: AppliedStep[];
  totals: Totals;
  file: FileInfo;
}

export type Phase = 'read' | 'decode' | 'parse' | 'apply' | 'export';

export type WorkerResponse =
  | { id: number; type: 'progress'; phase: Phase; done: number; total: number }
  | { id: number; type: 'summary'; summary: Summary }
  | { id: number; type: 'rows'; start: number; rows: string[][] }
  | { id: number; type: 'export'; blob: Blob; bytes: number; rows: number }
  | { id: number; type: 'error'; message: string };
