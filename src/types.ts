export type LlmProvider = 'ollama' | 'lmstudio';
export type ImageProvider = 'comfyui' | 'webui';
export type View = 'chat' | 'image' | 'gallery';

export interface ModelInfo {
  id: string;
  name: string;
  size?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface AppSettings {
  llm: {
    provider: LlmProvider;
    ollamaUrl: string;
    lmStudioUrl: string;
    ollamaModel: string;
    lmStudioModel: string;
    temperature: number;
  };
  image: {
    provider: ImageProvider;
    comfyUrl: string;
    webUiUrl: string;
    comfyModel: string;
    webUiModel: string;
    negativePrompt: string;
    width: number;
    height: number;
    steps: number;
    cfg: number;
    seed: number;
    comfySampler: string;
    webUiSampler: string;
  };
}

export interface GeneratedImage {
  id: string;
  dataUrl: string;
  prompt: string;
  negativePrompt: string;
  provider: ImageProvider;
  model: string;
  width: number;
  height: number;
  steps: number;
  cfg: number;
  seed: number;
  sampler: string;
  createdAt: number;
}

export interface ImageGenerationResult {
  images: string[];
  seed: number;
}
