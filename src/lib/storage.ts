import type { AppSettings, Conversation } from '../types';

const SETTINGS_KEY = 'loom.settings.v1';
const CONVERSATIONS_KEY = 'loom.conversations.v1';

export const defaultSettings: AppSettings = {
  llm: {
    provider: 'ollama',
    ollamaUrl: 'http://127.0.0.1:11434',
    lmStudioUrl: 'http://127.0.0.1:1234',
    ollamaModel: '',
    lmStudioModel: '',
    temperature: 0.7,
  },
  image: {
    provider: 'comfyui',
    comfyUrl: 'http://127.0.0.1:8188',
    webUiUrl: 'http://127.0.0.1:7860',
    comfyModel: '',
    webUiModel: '',
    negativePrompt: '低质量，模糊，变形，多余手指，水印，文字',
    width: 1024,
    height: 1024,
    steps: 28,
    cfg: 7,
    seed: -1,
    comfySampler: 'euler',
    webUiSampler: 'Euler a',
  },
  video: {
    negativePrompt: '低质量，模糊，闪烁，变形，水印，文字',
    width: 832,
    height: 480,
    frames: 49,
    fps: 16,
    steps: 30,
    cfg: 6,
    seed: -1,
  },
};

export function loadSettings(): AppSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    if (!saved) return defaultSettings;
    return {
      llm: { ...defaultSettings.llm, ...saved.llm },
      image: { ...defaultSettings.image, ...saved.image },
      video: { ...defaultSettings.video, ...saved.video },
    };
  } catch {
    return defaultSettings;
  }
}

export function saveSettings(settings: AppSettings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function loadConversations(): Conversation[] {
  try {
    const saved = JSON.parse(localStorage.getItem(CONVERSATIONS_KEY) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

export function saveConversations(conversations: Conversation[]) {
  try {
    localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(conversations));
  } catch {
    // 浏览器存储空间不足时保留当前会话，不打断对话。
  }
}
