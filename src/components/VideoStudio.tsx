import { useEffect, useRef, useState } from 'react';
import {
  Braces,
  CheckCircle2,
  Clapperboard,
  Dices,
  Download,
  Film,
  LoaderCircle,
  RefreshCw,
  Settings2,
  Sparkles,
  Upload,
} from 'lucide-react';
import { fetchImageModels, generateVideo } from '../lib/api';
import { listVideos, saveVideo } from '../lib/db';
import { createId } from '../lib/id';
import type { AppSettings, GeneratedVideo } from '../types';

interface Props {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  onOpenSettings: () => void;
}

const WORKFLOW_KEY = 'loom.video.workflow';
const ratios = [
  { label: '16:9', width: 832, height: 480 },
  { label: '9:16', width: 480, height: 832 },
  { label: '1:1', width: 640, height: 640 },
];

function parseWorkflow(text: string) {
  const parsed: unknown = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('工作流必须是由节点组成的 JSON 对象');
  }
  const entries = Object.entries(parsed);
  if (entries.length === 0) throw new Error('工作流不能为空');
  for (const [id, node] of entries) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) {
      throw new Error(`节点 ${id} 的格式无效`);
    }
    const candidate = node as { class_type?: unknown; inputs?: unknown };
    if (typeof candidate.class_type !== 'string' || !candidate.inputs || typeof candidate.inputs !== 'object' || Array.isArray(candidate.inputs)) {
      throw new Error('这不是 API Format 工作流，请在 ComfyUI 中使用“导出（API）”');
    }
  }
  return parsed as Record<string, unknown>;
}

function videoExtension(mime: string) {
  if (mime === 'video/webm') return 'webm';
  if (mime === 'video/quicktime') return 'mov';
  if (mime === 'video/x-matroska') return 'mkv';
  return 'mp4';
}

export default function VideoStudio({ settings, onChange, onOpenSettings }: Props) {
  const [prompt, setPrompt] = useState(() => localStorage.getItem('loom.video.prompt') || '');
  const [workflowText, setWorkflowText] = useState(() => localStorage.getItem(WORKFLOW_KEY) || '');
  const [workflowOpen, setWorkflowOpen] = useState(() => !localStorage.getItem(WORKFLOW_KEY));
  const [connection, setConnection] = useState<'loading' | 'connected' | 'error'>('loading');
  const [connectionError, setConnectionError] = useState('');
  const [refreshIndex, setRefreshIndex] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [results, setResults] = useState<GeneratedVideo[]>([]);
  const [recent, setRecent] = useState<GeneratedVideo[]>([]);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const video = settings.video;
  const baseUrl = settings.image.comfyUrl;

  const updateVideo = (patch: Partial<AppSettings['video']>) => {
    onChange({ video: { ...settings.video, ...patch } });
  };

  useEffect(() => localStorage.setItem('loom.video.prompt', prompt), [prompt]);
  useEffect(() => localStorage.setItem(WORKFLOW_KEY, workflowText), [workflowText]);
  useEffect(() => { listVideos().then(setRecent).catch(() => undefined); }, []);

  useEffect(() => {
    let cancelled = false;
    setConnection('loading');
    setConnectionError('');
    fetchImageModels('comfyui', baseUrl)
      .then(() => { if (!cancelled) setConnection('connected'); })
      .catch((reason) => {
        if (cancelled) return;
        setConnection('error');
        setConnectionError(reason instanceof Error ? reason.message : '无法连接 ComfyUI');
      });
    return () => { cancelled = true; };
  }, [baseUrl, refreshIndex]);

  useEffect(() => {
    if (!generating) return;
    setElapsed(0);
    const startedAt = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [generating]);

  const importWorkflow = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    try {
      if (!file.name.toLowerCase().endsWith('.json') && file.type !== 'application/json') {
        throw new Error('请选择 JSON 格式的 ComfyUI 工作流');
      }
      if (file.size > 2 * 1024 * 1024) throw new Error('工作流文件不能超过 2 MB');
      const text = await file.text();
      parseWorkflow(text);
      setWorkflowText(JSON.stringify(JSON.parse(text), null, 2));
      setWorkflowOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '工作流导入失败');
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const create = async () => {
    if (!prompt.trim() || !workflowText.trim() || generating) return;
    let workflow: Record<string, unknown>;
    try {
      workflow = parseWorkflow(workflowText);
    } catch (reason) {
      setWorkflowOpen(true);
      setError(reason instanceof Error ? reason.message : '工作流 JSON 无效');
      return;
    }

    setGenerating(true);
    setError('');
    const actualSeed = video.seed < 0 ? Math.floor(Math.random() * 4294967295) : Math.round(video.seed);
    try {
      const result = await generateVideo({
        baseUrl,
        workflow,
        prompt: prompt.trim(),
        negativePrompt: video.negativePrompt,
        width: video.width,
        height: video.height,
        frames: video.frames,
        fps: video.fps,
        steps: video.steps,
        cfg: video.cfg,
        seed: actualSeed,
      });
      const created = result.videos.map((item, index): GeneratedVideo => ({
        id: createId(),
        dataUrl: item.dataUrl,
        mime: item.mime,
        prompt: prompt.trim(),
        negativePrompt: video.negativePrompt,
        width: video.width,
        height: video.height,
        frames: video.frames,
        fps: video.fps,
        steps: video.steps,
        cfg: video.cfg,
        seed: result.seed,
        createdAt: Date.now() + index,
      }));
      setResults(created);
      try {
        await Promise.all(created.map(saveVideo));
        setRecent(await listVideos());
      } catch {
        setError('视频已生成，但无法写入本地历史。请先下载视频，并检查浏览器存储空间。');
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '视频生成失败');
    } finally {
      setGenerating(false);
    }
  };

  let workflowSummary = '尚未导入工作流';
  if (workflowText.trim()) {
    try {
      workflowSummary = `已加载 ${Object.keys(parseWorkflow(workflowText)).length} 个节点`;
    } catch {
      workflowSummary = '工作流格式需要检查';
    }
  }

  return (
    <div className="image-studio video-studio">
      <header className="workspace-header studio-header">
        <div className="workspace-title">
          <span className="eyebrow">VIDEO GENERATION</span>
          <h1>视频工作台</h1>
          <p>连接 ComfyUI 视频工作流，让画面动起来。</p>
        </div>
        <button className="secondary-button gallery-link" onClick={() => fileInput.current?.click()}><Upload size={16} /> 导入 API 工作流</button>
      </header>

      <div className="studio-workspace">
        <aside className="image-controls">
          <div className="control-section provider-section">
            <div className="control-section-title"><span>模型服务</span><div className={`connection-pill ${connection}`}><i />{connection === 'loading' ? '连接中' : connection === 'connected' ? '已连接' : '未连接'}</div></div>
            <div className="video-provider"><div className="provider-logo comfy"><Clapperboard size={17} /></div><div><strong>ComfyUI</strong><p>模型与节点由导入的工作流决定</p></div><button className="icon-button" onClick={() => setRefreshIndex((value) => value + 1)} aria-label="重新连接 ComfyUI"><RefreshCw size={15} className={connection === 'loading' ? 'spin' : ''} /></button></div>
            <div className="video-endpoint">{baseUrl}</div>
            {connection === 'error' && <button className="connection-text-button" onClick={onOpenSettings}>{connectionError} · 检查设置</button>}
          </div>

          <div className="control-section workflow-section">
            <div className="control-section-title"><span><Braces size={14} /> API Format 工作流</span><button className="workflow-edit-button" onClick={() => setWorkflowOpen((open) => !open)}>{workflowOpen ? '收起' : '查看 / 编辑'}</button></div>
            <input ref={fileInput} className="visually-hidden" type="file" accept=".json,application/json" onChange={(event) => importWorkflow(event.target.files?.[0])} />
            <button className="workflow-drop" onClick={() => fileInput.current?.click()}><Upload size={17} /><span>选择 JSON 文件</span></button>
            <div className="workflow-status"><CheckCircle2 size={12} /><span>{workflowSummary}</span></div>
            {workflowOpen && <textarea className="workflow-editor" value={workflowText} onChange={(event) => setWorkflowText(event.target.value)} placeholder={'粘贴 ComfyUI 导出的 API Format JSON…'} spellCheck={false} rows={8} />}
            <p className="field-hint">在 ComfyUI 菜单中选择“导出（API）”。工作流需包含 SaveVideo 或 VHS_VideoCombine 输出节点。</p>
          </div>

          <div className="control-section prompt-section">
            <div className="control-section-title"><label htmlFor="video-prompt">正向提示词</label><span>{prompt.length} 字</span></div>
            <textarea id="video-prompt" className="prompt-input" value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="描述主体、动作、镜头运动、场景与光线…" rows={4} />
            <div className="control-section-title negative-title"><label htmlFor="video-negative-prompt">反向提示词</label><span>可选</span></div>
            <textarea id="video-negative-prompt" className="negative-input" value={video.negativePrompt} onChange={(event) => updateVideo({ negativePrompt: event.target.value })} placeholder="不希望视频中出现的内容" rows={2} />
          </div>

          <div className="control-section generation-settings">
            <div className="control-section-title"><span><Settings2 size={15} /> 视频参数</span></div>
            <label className="field-label">画面比例</label>
            <div className="ratio-grid video-ratio-grid">
              {ratios.map((ratio) => (
                <button key={ratio.label} className={video.width === ratio.width && video.height === ratio.height ? 'active' : ''} onClick={() => updateVideo({ width: ratio.width, height: ratio.height })}>
                  <i style={{ aspectRatio: `${ratio.width}/${ratio.height}` }} />{ratio.label}
                </button>
              ))}
            </div>
            <div className="dimension-inputs">
              <label>宽度 <input type="number" min="64" max="2048" step="8" value={video.width} onChange={(event) => updateVideo({ width: Number(event.target.value) })} /></label>
              <span>×</span>
              <label>高度 <input type="number" min="64" max="2048" step="8" value={video.height} onChange={(event) => updateVideo({ height: Number(event.target.value) })} /></label>
            </div>
            <div className="video-number-grid">
              <label>帧数<input type="number" min="1" max="1024" value={video.frames} onChange={(event) => updateVideo({ frames: Number(event.target.value) })} /></label>
              <label>帧率（FPS）<input type="number" min="1" max="60" value={video.fps} onChange={(event) => updateVideo({ fps: Number(event.target.value) })} /></label>
            </div>
            <div className="slider-field">
              <div><label htmlFor="video-steps">采样步数</label><output>{video.steps}</output></div>
              <input id="video-steps" type="range" min="1" max="100" value={video.steps} onChange={(event) => updateVideo({ steps: Number(event.target.value) })} />
            </div>
            <div className="slider-field">
              <div><label htmlFor="video-cfg">提示词相关性（CFG）</label><output>{video.cfg}</output></div>
              <input id="video-cfg" type="range" min="1" max="20" step="0.5" value={video.cfg} onChange={(event) => updateVideo({ cfg: Number(event.target.value) })} />
            </div>
            <label className="field-label" htmlFor="video-seed">随机种子 <span className="label-hint">-1 表示随机</span></label>
            <div className="seed-row">
              <input id="video-seed" type="number" min="-1" max="4294967295" value={video.seed} onChange={(event) => updateVideo({ seed: Number(event.target.value) })} />
              <button className="icon-button" onClick={() => updateVideo({ seed: Math.floor(Math.random() * 4294967295) })} aria-label="随机种子"><Dices size={17} /></button>
            </div>
          </div>

          <div className="generate-area">
            {error && <div className="inline-error">{error}</div>}
            <button className="generate-button" disabled={!prompt.trim() || !workflowText.trim() || generating} onClick={create}>
              {generating ? <LoaderCircle size={18} className="spin" /> : <Sparkles size={18} />}
              {generating ? '正在生成视频…' : '开始生成视频'}
            </button>
            <p>视频生成耗时较长，请保持此页面打开</p>
          </div>
        </aside>

        <section className="canvas-area">
          <div className="canvas-toolbar">
            <span><i className="canvas-dot" /> 视频预览</span>
            {results.length > 0 && <span className="canvas-meta">{results[0].width} × {results[0].height} · {results[0].frames} 帧 · {results[0].fps} FPS</span>}
          </div>
          <div className="canvas-content">
            {generating ? (
              <div className="generation-placeholder">
                <div className="generation-visual"><Film size={30} /><i /><i /></div>
                <h2>ComfyUI 正在生成视频</h2>
                <p>任务已提交，生成完成后会自动显示在这里。</p>
                <div className="generation-progress"><i /></div>
                <span>已用时 {elapsed} 秒</span>
              </div>
            ) : results.length > 0 ? (
              <div className="result-view video-result-view">
                <div className="result-heading"><div><span className="eyebrow">LATEST VIDEO</span><h2>生成结果</h2></div><span>{results.length} 个视频</span></div>
                <div className="video-result-grid">
                  {results.map((result) => (
                    <div className="video-result-card" key={result.id}>
                      <video src={result.dataUrl} controls playsInline preload="metadata" />
                      <div className="video-result-info"><span>{result.frames} 帧 · {result.fps} FPS · SEED {result.seed}</span><a href={result.dataUrl} download={`loom-video-${result.seed}.${videoExtension(result.mime)}`} className="secondary-button"><Download size={15} /> 下载视频</a></div>
                    </div>
                  ))}
                </div>
                <div className="result-prompt"><span>提示词</span><p>{results[0].prompt}</p></div>
              </div>
            ) : (
              <div className="canvas-empty">
                <div className="empty-frame"><Film size={34} strokeWidth={1.3} /><span>YOUR TIMELINE</span></div>
                <h2>让每一帧，都符合想象</h2>
                <p>导入你的 ComfyUI 视频工作流并描述动态画面。<br />生成结果会自动保存到本地视频历史。</p>
                <div className="empty-tip"><Sparkles size={14} /> 试试加入“镜头缓慢推进”“角色转身”等动作描述</div>
              </div>
            )}
          </div>
          {recent.length > 0 && (
            <div className="recent-creations">
              <div className="recent-heading"><span>最近视频</span><span>{recent.length} 个本地记录</span></div>
              <div className="recent-list video-recent-list">
                {recent.slice(0, 8).map((item) => (
                  <button key={item.id} onClick={() => setResults([item])} title={item.prompt}><video src={item.dataUrl} muted preload="metadata" /><span><Film size={13} /></span></button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
