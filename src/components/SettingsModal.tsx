import { useEffect, useState } from 'react';
import {
  Check,
  Image as ImageIcon,
  LoaderCircle,
  MessageSquare,
  PlugZap,
  X,
} from 'lucide-react';
import { fetchImageModels, fetchLlmModels } from '../lib/api';
import type { AppSettings, ImageProvider, LlmProvider } from '../types';

interface Props {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  onClose: () => void;
}

type TestStatus = { state: 'idle' | 'loading' | 'success' | 'error'; message?: string };

export default function SettingsModal({ settings, onChange, onClose }: Props) {
  const [tab, setTab] = useState<'chat' | 'image'>('chat');
  const [tests, setTests] = useState<Record<string, TestStatus>>({});

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  const testConnection = async (kind: 'llm' | 'image', provider: LlmProvider | ImageProvider, url: string) => {
    setTests((current) => ({ ...current, [provider]: { state: 'loading' } }));
    try {
      const models = kind === 'llm'
        ? await fetchLlmModels(provider as LlmProvider, url)
        : await fetchImageModels(provider as ImageProvider, url);
      setTests((current) => ({
        ...current,
        [provider]: { state: 'success', message: `连接成功，发现 ${models.length} 个模型` },
      }));
    } catch (error) {
      setTests((current) => ({
        ...current,
        [provider]: { state: 'error', message: error instanceof Error ? error.message : '连接失败' },
      }));
    }
  };

  const renderTest = (key: string) => {
    const test = tests[key];
    if (!test || test.state === 'idle') return null;
    return (
      <div className={`test-result ${test.state}`}>
        {test.state === 'loading' && <><LoaderCircle size={14} className="spin" /> 正在连接服务...</>}
        {test.state === 'success' && <><Check size={14} /> {test.message}</>}
        {test.state === 'error' && <><X size={14} /> {test.message}</>}
      </div>
    );
  };

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="settings-modal" role="dialog" aria-modal="true" aria-label="连接与设置">
        <header className="modal-header">
          <div>
            <span className="eyebrow">PREFERENCES</span>
            <h2>连接与设置</h2>
            <p>连接你的本地推理服务，模型和参数完全由你决定。</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="关闭"><X size={20} /></button>
        </header>

        <div className="settings-tabs">
          <button className={tab === 'chat' ? 'active' : ''} onClick={() => setTab('chat')}>
            <MessageSquare size={17} /> 语言模型
          </button>
          <button className={tab === 'image' ? 'active' : ''} onClick={() => setTab('image')}>
            <ImageIcon size={17} /> 绘画与视频
          </button>
        </div>

        <div className="settings-content">
          {tab === 'chat' ? (
            <>
              <div className="connection-card">
                <div className="connection-heading">
                  <div className="provider-logo ollama">O</div>
                  <div><h3>Ollama</h3><p>默认端口 11434 · 支持本地开源模型</p></div>
                </div>
                <label className="field-label">服务地址</label>
                <div className="endpoint-row">
                  <input
                    value={settings.llm.ollamaUrl}
                    onChange={(event) => onChange({ llm: { ...settings.llm, ollamaUrl: event.target.value } })}
                    placeholder="http://127.0.0.1:11434"
                    spellCheck={false}
                  />
                  <button
                    className="secondary-button"
                    disabled={tests.ollama?.state === 'loading'}
                    onClick={() => testConnection('llm', 'ollama', settings.llm.ollamaUrl)}
                  ><PlugZap size={15} /> 检查连接</button>
                </div>
                {renderTest('ollama')}
                <p className="field-hint">如果尚未启动服务，请在终端运行 <code>ollama serve</code>。</p>
              </div>

              <div className="connection-card">
                <div className="connection-heading">
                  <div className="provider-logo lm">LM</div>
                  <div><h3>LM Studio</h3><p>兼容 OpenAI API · 默认端口 1234</p></div>
                </div>
                <label className="field-label">服务地址</label>
                <div className="endpoint-row">
                  <input
                    value={settings.llm.lmStudioUrl}
                    onChange={(event) => onChange({ llm: { ...settings.llm, lmStudioUrl: event.target.value } })}
                    placeholder="http://127.0.0.1:1234"
                    spellCheck={false}
                  />
                  <button
                    className="secondary-button"
                    disabled={tests.lmstudio?.state === 'loading'}
                    onClick={() => testConnection('llm', 'lmstudio', settings.llm.lmStudioUrl)}
                  ><PlugZap size={15} /> 检查连接</button>
                </div>
                {renderTest('lmstudio')}
                <p className="field-hint">请先在 LM Studio 的 Developer 页面启动 Local Server。</p>
              </div>

              <div className="preference-row">
                <div><strong>对话温度</strong><p>较低更严谨，较高更有创造性</p></div>
                <div className="range-with-value">
                  <input
                    type="range" min="0" max="2" step="0.1"
                    value={settings.llm.temperature}
                    onChange={(event) => onChange({ llm: { ...settings.llm, temperature: Number(event.target.value) } })}
                  />
                  <output>{settings.llm.temperature.toFixed(1)}</output>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="connection-card">
                <div className="connection-heading">
                  <div className="provider-logo comfy">C</div>
                  <div><h3>ComfyUI</h3><p>默认端口 8188 · 绘画与视频共用此服务</p></div>
                </div>
                <label className="field-label">服务地址</label>
                <div className="endpoint-row">
                  <input
                    value={settings.image.comfyUrl}
                    onChange={(event) => onChange({ image: { ...settings.image, comfyUrl: event.target.value } })}
                    placeholder="http://127.0.0.1:8188"
                    spellCheck={false}
                  />
                  <button
                    className="secondary-button"
                    disabled={tests.comfyui?.state === 'loading'}
                    onClick={() => testConnection('image', 'comfyui', settings.image.comfyUrl)}
                  ><PlugZap size={15} /> 检查连接</button>
                </div>
                {renderTest('comfyui')}
                <p className="field-hint">绘画模型放入 models/checkpoints；视频模型和节点由导入的 API 工作流决定。</p>
              </div>

              <div className="connection-card">
                <div className="connection-heading">
                  <div className="provider-logo sd">SD</div>
                  <div><h3>Stable Diffusion WebUI</h3><p>AUTOMATIC1111 / Forge · 默认端口 7860</p></div>
                </div>
                <label className="field-label">服务地址</label>
                <div className="endpoint-row">
                  <input
                    value={settings.image.webUiUrl}
                    onChange={(event) => onChange({ image: { ...settings.image, webUiUrl: event.target.value } })}
                    placeholder="http://127.0.0.1:7860"
                    spellCheck={false}
                  />
                  <button
                    className="secondary-button"
                    disabled={tests.webui?.state === 'loading'}
                    onClick={() => testConnection('image', 'webui', settings.image.webUiUrl)}
                  ><PlugZap size={15} /> 检查连接</button>
                </div>
                {renderTest('webui')}
                <p className="field-hint">启动 WebUI 时需要添加 <code>--api</code> 参数。</p>
              </div>
            </>
          )}
        </div>

        <footer className="modal-footer">
          <span>所有设置会自动保存在此浏览器中</span>
          <button className="primary-button compact" onClick={onClose}>完成</button>
        </footer>
      </section>
    </div>
  );
}
