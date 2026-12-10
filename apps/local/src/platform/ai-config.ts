import { invoke } from '@tauri-apps/api/core';

export interface AiConfigView {
  configured: boolean;
  baseUrl: string;
  model: string;
  maskedKey: string | null;
  lastTestedAt: string | null;
  mode: 'real' | 'mock';
}

export interface AiConfigInput {
  baseUrl: string;
  model: string;
  apiKey?: string;
}

export interface AiTestResult {
  message: string;
  config: AiConfigView;
}

function args(input: AiConfigInput): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    baseUrl: input.baseUrl,
    model: input.model,
  };
  if (input.apiKey) payload.apiKey = input.apiKey;
  return payload;
}

export function getAiConfig(): Promise<AiConfigView> {
  return invoke<AiConfigView>('ai_config_get');
}

export function saveAiConfig(input: AiConfigInput): Promise<AiConfigView> {
  return invoke<AiConfigView>('ai_config_save', args(input));
}

export function clearAiConfig(): Promise<AiConfigView> {
  return invoke<AiConfigView>('ai_config_clear');
}

export function testAiConnection(input: AiConfigInput): Promise<AiTestResult> {
  return invoke<AiTestResult>('ai_test', args(input));
}
