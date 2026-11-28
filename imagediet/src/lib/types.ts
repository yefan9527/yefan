import type { ImageFormat, TargetFormat } from './filename';
import type { ResizeOptions } from './resize';
import type { MetadataReport } from './metadata';

export interface Settings {
  format: TargetFormat;
  /** 1–100, used by the JPEG (MozJPEG) and WebP encoders */
  quality: number;
  resize: ResizeOptions;
  /** Automatically use the original file whenever the output is larger */
  keepOriginalIfLarger: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  format: 'original',
  quality: 75,
  resize: { mode: 'none' },
  keepOriginalIfLarger: false,
};

/** Settings as sent to the worker (pure data, structured-clone safe). */
export interface JobSettings {
  format: TargetFormat;
  quality: number;
  resize: ResizeOptions;
}

export type Stage = 'queued' | 'reading' | 'decoding' | 'resizing' | 'encoding' | 'done';

export const STAGE_PROGRESS: Record<Stage, number> = {
  queued: 0,
  reading: 0.1,
  decoding: 0.25,
  resizing: 0.45,
  encoding: 0.6,
  done: 1,
};

export type ErrorCode = 'unsupported' | 'corrupt' | 'too-large' | 'decode' | 'encode' | 'crash';

export interface ProcessResult {
  data: ArrayBuffer;
  format: ImageFormat;
  mime: string;
  inputFormat: ImageFormat;
  inputWidth: number;
  inputHeight: number;
  width: number;
  height: number;
  inputMetadata: MetadataReport;
  outputMetadata: MetadataReport;
  ms: number;
}

export interface JobRequest {
  type: 'process';
  jobId: number;
  file: Blob;
  name: string;
  settings: JobSettings;
}

export type WorkerMessage =
  | { type: 'progress'; jobId: number; stage: Stage }
  | { type: 'result'; jobId: number; result: ProcessResult }
  | { type: 'error'; jobId: number; code: ErrorCode; message: string };
