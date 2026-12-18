import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Dices,
  Download,
  Expand,
  Image as ImageIcon,
  Images,
  LoaderCircle,
  RefreshCw,
  Settings2,
  Sparkles,
} from 'lucide-react';
import { generateImage, fetchImageModels } from '../lib/api';
import { listImages, saveImage } from '../lib/db';
import { createId } from '../lib/id';
import type { AppSettings, GeneratedImage, ImageProvider, ModelInfo } from '../types';
import ImageLightbox from './ImageLightbox';

interface Props {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  onOpenSettings: () => void;
  onOpenGallery: () => void;
}

const ratios = [
  { label: '1:1', width: 1024, height: 1024 },
  { label: '4:3', width: 1024, height: 768 },
  { label: '3:4', width: 768, height: 1024 },
  { label: '16:9', width: 1024, height: 576 },
];

const comfySamplers = ['euler', 'euler_ancestral', 'dpmpp_2m', 'dpmpp_2m_sde', 'dpmpp_sde', 'ddim', 'uni_pc'];
const webUiSamplers = ['Euler a', 'Euler', 'DPM++ 2M', 'DPM++ 2M Karras', 'DPM++ SDE Karras', 'DDIM', 'UniPC'];

export default function ImageStudio({ settings, onChange, onOpenSettings, onOpenGallery }: Props) {
  const [prompt, setPrompt] = useState(() => localStorage.getItem('loom.image.prompt') || '');
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [connection, setConnection] = useState<'loading' | 'connected' | 'error'>('loading');
  const [connectionError, setConnectionError] = useState('');
  const [refreshIndex, setRefreshIndex] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [results, setResults] = useState<GeneratedImage[]>([]);
  const [recent, setRecent] = useState<GeneratedImage[]>([]);
  const [selected, setSelected] = useState<GeneratedImage | null>(null);
  const [error, setError] = useState('');

  const image = settings.image;
  const provider = image.provider;
  const baseUrl = provider === 'comfyui' ? image.comfyUrl : image.webUiUrl;
  const modelKey = provider === 'comfyui' ? 'comfyModel' : 'webUiModel';
  const samplerKey = provider === 'comfyui' ? 'comfySampler' : 'webUiSampler';
  const model = image[modelKey];
  const sampler = image[samplerKey];
  const samplers = provider === 'comfyui' ? comfySamplers : webUiSamplers;

  const updateImage = (patch: Partial<AppSettings['image']>) => {
    onChange({ image: { ...settings.image, ...patch } });
  };

  useEffect(() => localStorage.setItem('loom.image.prompt', prompt), [prompt]);
  useEffect(() => { listImages().then(setRecent).catch(() => undefined); }, []);

  useEffect(() => {
    let cancelled = false;
    setConnection('loading');
    setConnectionError('');
    fetchImageModels(provider, baseUrl)
      .then((items) => {
        if (cancelled) return;
        setModels(items);
        setConnection('connected');
        if (!model && items[0]) updateImage({ [modelKey]: items[0].id });
      })
      .catch((reason) => {
        if (cancelled) return;
        setModels([]);
        setConnection('error');
        setConnectionError(reason instanceof Error ? reason.message : '无法连接绘画服务');
      });
    return () => { cancelled = true; };
  }, [provider, baseUrl, refreshIndex]);

  useEffect(() => {
    if (!generating) return;
    setElapsed(0);
    const startedAt = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [generating]);

  const create = async () => {
    if (!prompt.trim() || generating) return;
    if (!model.trim()) {
      setError('请先选择或输入一个 Checkpoint 模型');
      return;
    }
    setGenerating(true);
    setError('');
    const actualSeed = image.seed < 0 ? Math.floor(Math.random() * 4294967295) : Math.round(image.seed);
    try {
      const result = await generateImage({
        provider,
        baseUrl,
        model,
        prompt: prompt.trim(),
        negativePrompt: image.negativePrompt,
        width: image.width,
        height: image.height,
        steps: image.steps,
        cfg: image.cfg,
        seed: actualSeed,
        sampler,
      });
      const created = result.images.map((dataUrl, index): GeneratedImage => ({
        id: createId(),
        dataUrl,
        prompt: prompt.trim(),
        negativePrompt: image.negativePrompt,
        provider,
        model,
        width: image.width,
        height: image.height,
        steps: image.steps,
        cfg: image.cfg,
        seed: result.seed,
        sampler,
        createdAt: Date.now() + index,
      }));
      setResults(created);
      try {
        await Promise.all(created.map(saveImage));
        setRecent(await listImages());
      } catch {
        setError('图片已生成，但无法写入本地图库。请下载图片，并检查浏览器存储权限。');
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '图片生成失败');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="image-studio">
      <header className="workspace-header studio-header">
        <div className="workspace-title">
          <span className="eyebrow">IMAGE GENERATION</span>
          <h1>绘画工作台</h1>
          <p>把想象交给本地模型，让灵感成为画面。</p>
        </div>
        <button className="secondary-button gallery-link" onClick={onOpenGallery}><Images size={17} /> 我的图库 <ArrowRight size={15} /></button>
      </header>

      <div className="studio-workspace">
        <aside className="image-controls">
          <div className="control-section provider-section">
            <div className="control-section-title"><span>模型服务</span><div className={`connection-pill ${connection}`}><i />{connection === 'loading' ? '连接中' : connection === 'connected' ? '已连接' : '未连接'}</div></div>
            <div className="provider-segmented">
              <button className={provider === 'comfyui' ? 'active' : ''} onClick={() => updateImage({ provider: 'comfyui' as ImageProvider })}>ComfyUI</button>
              <button className={provider === 'webui' ? 'active' : ''} onClick={() => updateImage({ provider: 'webui' as ImageProvider })}>SD WebUI</button>
            </div>
            <label className="field-label">Checkpoint 模型</label>
            <div className="model-select-row">
              <input
                list="image-model-list"
                value={model}
                onChange={(event) => updateImage({ [modelKey]: event.target.value })}
                placeholder="选择或输入模型文件名"
                spellCheck={false}
              />
              <datalist id="image-model-list">{models.map((item) => <option key={item.id} value={item.id} />)}</datalist>
              <button className="icon-button" onClick={() => setRefreshIndex((value) => value + 1)} aria-label="刷新绘画模型"><RefreshCw size={16} className={connection === 'loading' ? 'spin' : ''} /></button>
            </div>
            {connection === 'error' && <button className="connection-text-button" onClick={onOpenSettings}>{connectionError} · 检查设置</button>}
          </div>

          <div className="control-section prompt-section">
            <div className="control-section-title"><label htmlFor="image-prompt">正向提示词</label><span>{prompt.length} 字</span></div>
            <textarea
              id="image-prompt"
              className="prompt-input"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              placeholder="描述你想看到的画面、主体、环境、光线与风格…"
              rows={5}
            />
            <div className="control-section-title negative-title"><label htmlFor="negative-prompt">反向提示词</label><span>可选</span></div>
            <textarea
              id="negative-prompt"
              className="negative-input"
              value={image.negativePrompt}
              onChange={(event) => updateImage({ negativePrompt: event.target.value })}
              placeholder="不希望画面中出现的内容"
              rows={2}
            />
          </div>

          <div className="control-section generation-settings">
            <div className="control-section-title"><span><Settings2 size={15} /> 生成参数</span></div>
            <label className="field-label">画面比例</label>
            <div className="ratio-grid">
              {ratios.map((ratio) => (
                <button
                  key={ratio.label}
                  className={image.width === ratio.width && image.height === ratio.height ? 'active' : ''}
                  onClick={() => updateImage({ width: ratio.width, height: ratio.height })}
                >
                  <i style={{ aspectRatio: `${ratio.width}/${ratio.height}` }} />{ratio.label}
                </button>
              ))}
            </div>
            <div className="dimension-inputs">
              <label>宽度 <input type="number" min="64" max="2048" step="8" value={image.width} onChange={(event) => updateImage({ width: Number(event.target.value) })} /></label>
              <span>×</span>
              <label>高度 <input type="number" min="64" max="2048" step="8" value={image.height} onChange={(event) => updateImage({ height: Number(event.target.value) })} /></label>
            </div>
            <label className="field-label">采样器</label>
            <select className="full-select" value={sampler} onChange={(event) => updateImage({ [samplerKey]: event.target.value })}>
              {samplers.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            <div className="slider-field">
              <div><label htmlFor="steps">采样步数</label><output>{image.steps}</output></div>
              <input id="steps" type="range" min="1" max="100" value={image.steps} onChange={(event) => updateImage({ steps: Number(event.target.value) })} />
              <div className="range-labels"><span>更快</span><span>更精细</span></div>
            </div>
            <div className="slider-field">
              <div><label htmlFor="cfg">提示词相关性（CFG）</label><output>{image.cfg}</output></div>
              <input id="cfg" type="range" min="1" max="20" step="0.5" value={image.cfg} onChange={(event) => updateImage({ cfg: Number(event.target.value) })} />
            </div>
            <label className="field-label" htmlFor="seed">随机种子 <span className="label-hint">-1 表示随机</span></label>
            <div className="seed-row">
              <input id="seed" type="number" min="-1" max="4294967295" value={image.seed} onChange={(event) => updateImage({ seed: Number(event.target.value) })} />
              <button className="icon-button" onClick={() => updateImage({ seed: Math.floor(Math.random() * 4294967295) })} aria-label="随机种子"><Dices size={17} /></button>
            </div>
          </div>

          <div className="generate-area">
            {error && <div className="inline-error">{error}</div>}
            <button className="generate-button" disabled={!prompt.trim() || generating} onClick={create}>
              {generating ? <LoaderCircle size={18} className="spin" /> : <Sparkles size={18} />}
              {generating ? '正在生成…' : '开始生成'}
            </button>
            <p>生成时间取决于模型与本地硬件性能</p>
          </div>
        </aside>

        <section className="canvas-area">
          <div className="canvas-toolbar">
            <span><i className="canvas-dot" /> 创作画布</span>
            {results.length > 0 && <span className="canvas-meta">{results[0].width} × {results[0].height} · SEED {results[0].seed}</span>}
          </div>
          <div className="canvas-content">
            {generating ? (
              <div className="generation-placeholder">
                <div className="generation-visual"><Sparkles size={30} /><i /><i /></div>
                <h2>模型正在绘制</h2>
                <p>正在将提示词转化为像素，请保持此页面打开。</p>
                <div className="generation-progress"><i /></div>
                <span>已用时 {elapsed} 秒</span>
              </div>
            ) : results.length > 0 ? (
              <div className="result-view">
                <div className="result-heading"><div><span className="eyebrow">LATEST CREATION</span><h2>本次生成</h2></div><span>{results.length} 张作品</span></div>
                <div className="result-grid">
                  {results.map((result) => (
                    <div className="result-card" key={result.id}>
                      <img src={result.dataUrl} alt={result.prompt} />
                      <div className="result-overlay">
                        <a href={result.dataUrl} download={`loom-${result.seed}.png`} className="icon-button" aria-label="下载"><Download size={18} /></a>
                        <button className="icon-button" onClick={() => setSelected(result)} aria-label="查看大图"><Expand size={18} /></button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="result-prompt"><span>提示词</span><p>{results[0].prompt}</p></div>
              </div>
            ) : (
              <div className="canvas-empty">
                <div className="empty-frame"><ImageIcon size={34} strokeWidth={1.3} /><span>YOUR CANVAS</span></div>
                <h2>下一张作品，从这里诞生</h2>
                <p>在左侧选择模型并描述你的画面。<br />生成结果会自动保存到本地图库。</p>
                <div className="empty-tip"><Sparkles size={14} /> 试试描述光线、材质和镜头语言，让画面更具体</div>
              </div>
            )}
          </div>
          {recent.length > 0 && (
            <div className="recent-creations">
              <div className="recent-heading"><span>最近创作</span><button onClick={onOpenGallery}>查看全部 <ArrowRight size={13} /></button></div>
              <div className="recent-list">
                {recent.slice(0, 6).map((item) => (
                  <button key={item.id} onClick={() => setSelected(item)}><img src={item.dataUrl} alt={item.prompt} /></button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
      {selected && <ImageLightbox image={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
