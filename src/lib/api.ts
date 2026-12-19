import type {
  ChatMessage,
  ImageGenerationResult,
  ImageProvider,
  LlmProvider,
  ModelInfo,
  VideoGenerationResult,
} from '../types';

async function errorFromResponse(response: Response) {
  try {
    const data = await response.json();
    return data.error || `请求失败（${response.status}）`;
  } catch {
    return `请求失败（${response.status}）`;
  }
}

export async function fetchLlmModels(provider: LlmProvider, baseUrl: string) {
  const query = new URLSearchParams({ provider, baseUrl });
  const response = await fetch(`/api/llm/models?${query}`);
  if (!response.ok) throw new Error(await errorFromResponse(response));
  return (await response.json()).models as ModelInfo[];
}

export async function fetchImageModels(provider: ImageProvider, baseUrl: string) {
  const query = new URLSearchParams({ provider, baseUrl });
  const response = await fetch(`/api/image/models?${query}`);
  if (!response.ok) throw new Error(await errorFromResponse(response));
  return (await response.json()).models as ModelInfo[];
}

interface StreamChatOptions {
  provider: LlmProvider;
  baseUrl: string;
  model: string;
  messages: ChatMessage[];
  temperature: number;
  signal: AbortSignal;
  onToken: (token: string) => void;
}

export async function streamChat(options: StreamChatOptions) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: options.signal,
    body: JSON.stringify({
      provider: options.provider,
      baseUrl: options.baseUrl,
      model: options.model,
      temperature: options.temperature,
      messages: options.messages.map(({ role, content }) => ({ role, content })),
    }),
  });

  if (!response.ok) throw new Error(await errorFromResponse(response));
  if (!response.body) throw new Error('浏览器不支持流式响应');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const payload = line.slice(6).trim();
      if (!payload || payload === '[DONE]') continue;
      const data = JSON.parse(payload);
      if (data.error) throw new Error(data.error);
      if (data.content) options.onToken(data.content);
    }
  }
}

export async function generateImage(payload: {
  provider: ImageProvider;
  baseUrl: string;
  model: string;
  prompt: string;
  negativePrompt: string;
  width: number;
  height: number;
  steps: number;
  cfg: number;
  seed: number;
  sampler: string;
}): Promise<ImageGenerationResult> {
  const response = await fetch('/api/image/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await errorFromResponse(response));
  return response.json();
}

export async function generateVideo(payload: {
  baseUrl: string;
  workflow: Record<string, unknown>;
  prompt: string;
  negativePrompt: string;
  width: number;
  height: number;
  frames: number;
  fps: number;
  steps: number;
  cfg: number;
  seed: number;
}): Promise<VideoGenerationResult> {
  const response = await fetch('/api/video/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await errorFromResponse(response));
  return response.json();
}
