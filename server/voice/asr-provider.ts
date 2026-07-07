export interface TranscribeInput {
  audio: Buffer;
  mimeType: string;
  language: string;
}

export interface TranscribeResult {
  text: string;
}

export interface ASRProvider {
  transcribe(input: TranscribeInput): Promise<TranscribeResult>;
}

