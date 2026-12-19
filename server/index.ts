import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const app = express();
const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || '127.0.0.1';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

app.use(express.json({ limit: '2mb' }));

function normalizeBaseUrl(value: unknown) {
  const raw = String(value || '').trim();
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
    return raw.replace(/\/+$/, '');
  } catch {
    throw new Error('服务地址无效，请输入完整的 http:// 或 https:// 地址');
  }
}

async function fetchChecked(url: string, init: RequestInit = {}, timeout = 20000) {
  const response = await fetch(url, {
    ...init,
    signal: init.signal || (timeout > 0 ? AbortSignal.timeout(timeout) : undefined),
  });
  if (!response.ok) {
    const detail = (await response.text()).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    throw new Error(`模型服务返回 ${response.status}${detail ? `：${detail.slice(0, 300)}` : ''}`);
  }
  return response;
}

function numeric(value: unknown, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function dimension(value: unknown, fallback: number) {
  return Math.round(numeric(value, fallback, 64, 2048) / 8) * 8;
}

function asDataUrl(value: string, mime = 'image/png') {
  return value.startsWith('data:') ? value : `data:${mime};base64,${value}`;
}

async function readStreamLines(body: ReadableStream<Uint8Array>, onLine: (line: string) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (line.trim()) onLine(line.trim());
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) onLine(buffer.trim());
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/llm/models', async (req, res) => {
  const provider = String(req.query.provider);
  const baseUrl = normalizeBaseUrl(req.query.baseUrl);
  if (provider === 'ollama') {
    const response = await fetchChecked(`${baseUrl}/api/tags`);
    const data = await response.json();
    const models = (data.models || []).map((model: { name: string; size?: number }) => ({
      id: model.name,
      name: model.name,
      size: model.size,
    }));
    res.json({ models });
    return;
  }
  if (provider === 'lmstudio') {
    const response = await fetchChecked(`${baseUrl}/v1/models`);
    const data = await response.json();
    const models = (data.data || []).map((model: { id: string }) => ({ id: model.id, name: model.id }));
    res.json({ models });
    return;
  }
  res.status(400).json({ error: '不支持的语言模型服务' });
});

app.get('/api/image/models', async (req, res) => {
  const provider = String(req.query.provider);
  const baseUrl = normalizeBaseUrl(req.query.baseUrl);
  if (provider === 'comfyui') {
    const response = await fetchChecked(`${baseUrl}/object_info/CheckpointLoaderSimple`, undefined, 30000);
    const data = await response.json();
    const checkpoints = data?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] || [];
    res.json({ models: checkpoints.map((name: string) => ({ id: name, name })) });
    return;
  }
  if (provider === 'webui') {
    const response = await fetchChecked(`${baseUrl}/sdapi/v1/sd-models`);
    const data = await response.json();
    const models = data.map((model: { title: string }) => ({ id: model.title, name: model.title }));
    res.json({ models });
    return;
  }
  res.status(400).json({ error: '不支持的绘画模型服务' });
});

app.post('/api/chat', async (req, res, next) => {
  const { provider, model, messages, temperature = 0.7 } = req.body;
  if (!['ollama', 'lmstudio'].includes(provider)) {
    res.status(400).json({ error: '不支持的语言模型服务' });
    return;
  }
  if (!String(model || '').trim() || !Array.isArray(messages)) {
    res.status(400).json({ error: '请选择模型并输入消息' });
    return;
  }

  const baseUrl = normalizeBaseUrl(req.body.baseUrl);
  const cleanMessages = messages.map((message: { role: string; content: string }) => ({
    role: ['system', 'user', 'assistant'].includes(message.role) ? message.role : 'user',
    content: String(message.content || ''),
  }));
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  let upstream: globalThis.Response;
  try {
    if (provider === 'ollama') {
      upstream = await fetchChecked(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages: cleanMessages,
          stream: true,
          options: { temperature: numeric(temperature, 0.7, 0, 2) },
        }),
      }, 0);
    } else {
      upstream = await fetchChecked(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages: cleanMessages,
          stream: true,
          temperature: numeric(temperature, 0.7, 0, 2),
        }),
      }, 0);
    }
  } catch (error) {
    next(error);
    return;
  }

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  try {
    if (!upstream.body) throw new Error('模型服务未返回内容');
    if (provider === 'ollama') {
      await readStreamLines(upstream.body, (line) => {
        const data = JSON.parse(line);
        if (data.error) throw new Error(data.error);
        const content = data.message?.content;
        if (content) res.write(`data: ${JSON.stringify({ content })}\n\n`);
      });
    } else {
      await readStreamLines(upstream.body, (line) => {
        if (!line.startsWith('data:')) return;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') return;
        const data = JSON.parse(payload);
        if (data.error) throw new Error(data.error.message || data.error);
        const content = data.choices?.[0]?.delta?.content;
        if (content) res.write(`data: ${JSON.stringify({ content })}\n\n`);
      });
    }
    res.write('data: [DONE]\n\n');
    res.end();
  } catch (error) {
    if (controller.signal.aborted) {
      res.end();
      return;
    }
    const message = error instanceof Error ? error.message : '流式响应中断';
    res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
    res.end();
  }
});

interface ComfyImage {
  filename: string;
  subfolder: string;
  type: string;
}

app.post('/api/image/generate', async (req, res) => {
  const { provider, model, prompt } = req.body;
  if (!['comfyui', 'webui'].includes(provider)) {
    res.status(400).json({ error: '不支持的绘画模型服务' });
    return;
  }
  if (!String(model || '').trim() || !String(prompt || '').trim()) {
    res.status(400).json({ error: '请选择 Checkpoint 模型并输入提示词' });
    return;
  }

  const baseUrl = normalizeBaseUrl(req.body.baseUrl);
  const width = dimension(req.body.width, 1024);
  const height = dimension(req.body.height, 1024);
  const steps = Math.round(numeric(req.body.steps, 28, 1, 150));
  const cfg = numeric(req.body.cfg, 7, 1, 30);
  const seed = Math.round(numeric(req.body.seed, Math.floor(Math.random() * 4294967295), 0, 4294967295));
  const negativePrompt = String(req.body.negativePrompt || '');
  const sampler = String(req.body.sampler || (provider === 'comfyui' ? 'euler' : 'Euler a'));

  if (provider === 'webui') {
    const response = await fetchChecked(`${baseUrl}/sdapi/v1/txt2img`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: String(prompt),
        negative_prompt: negativePrompt,
        width,
        height,
        steps,
        cfg_scale: cfg,
        seed,
        sampler_name: sampler,
        batch_size: 1,
        n_iter: 1,
        send_images: true,
        save_images: false,
        override_settings: { sd_model_checkpoint: model },
      }),
    }, 600000);
    const data = await response.json();
    if (!Array.isArray(data.images) || data.images.length === 0) {
      throw new Error('Stable Diffusion WebUI 未返回图片');
    }
    res.json({ images: data.images.map((image: string) => asDataUrl(image)), seed });
    return;
  }

  const workflow = {
    '3': {
      class_type: 'KSampler',
      inputs: {
        seed,
        steps,
        cfg,
        sampler_name: sampler,
        scheduler: 'normal',
        denoise: 1,
        model: ['4', 0],
        positive: ['6', 0],
        negative: ['7', 0],
        latent_image: ['5', 0],
      },
    },
    '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: model } },
    '5': { class_type: 'EmptyLatentImage', inputs: { width, height, batch_size: 1 } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: String(prompt), clip: ['4', 1] } },
    '7': { class_type: 'CLIPTextEncode', inputs: { text: negativePrompt, clip: ['4', 1] } },
    '8': { class_type: 'SaveImage', inputs: { filename_prefix: 'Loom', images: ['3', 0] } },
  };

  const queueResponse = await fetchChecked(`${baseUrl}/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow, client_id: randomUUID() }),
  }, 30000);
  const queueData = await queueResponse.json();
  const promptId = queueData.prompt_id;
  if (!promptId) throw new Error(queueData.error?.message || 'ComfyUI 未接受生成任务');

  const deadline = Date.now() + 600000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const historyResponse = await fetchChecked(`${baseUrl}/history/${promptId}`);
    const history = await historyResponse.json();
    const entry = history[promptId];
    if (!entry) continue;
    if (entry.status?.status_str === 'error') {
      throw new Error(`ComfyUI 生成失败：${JSON.stringify(entry.status.messages || []).slice(0, 500)}`);
    }

    const outputImages = Object.values(entry.outputs || {}).flatMap((output) => {
      return (output as { images?: ComfyImage[] }).images || [];
    });
    if (outputImages.length === 0) {
      if (entry.status?.completed) throw new Error('ComfyUI 任务已完成，但没有返回图片');
      continue;
    }

    const images = await Promise.all(outputImages.map(async (image) => {
      const query = new URLSearchParams({
        filename: image.filename,
        subfolder: image.subfolder || '',
        type: image.type || 'output',
      });
      const imageResponse = await fetchChecked(`${baseUrl}/view?${query}`);
      const buffer = Buffer.from(await imageResponse.arrayBuffer());
      const mime = imageResponse.headers.get('content-type') || 'image/png';
      return `data:${mime};base64,${buffer.toString('base64')}`;
    }));
    res.json({ images, seed });
    return;
  }
  throw new Error('等待 ComfyUI 生成结果超时，请在 ComfyUI 中查看任务状态');
});

interface ComfyVideoNode {
  class_type?: string;
  inputs?: Record<string, unknown>;
  _meta?: { title?: string };
}

interface ComfyVideoFile extends ComfyImage {
  format?: string;
}

function replaceWorkflowTokens(value: unknown, replacements: Record<string, string | number>): unknown {
  if (typeof value === 'string') {
    const exactToken = value.match(/^\{\{([a-z_]+)\}\}$/)?.[1];
    if (exactToken && Object.prototype.hasOwnProperty.call(replacements, exactToken)) return replacements[exactToken];
    return Object.entries(replacements).reduce((text, [token, replacement]) => {
      return text.replaceAll(`{{${token}}}`, String(replacement));
    }, value);
  }
  if (Array.isArray(value)) return value.map((item) => replaceWorkflowTokens(item, replacements));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceWorkflowTokens(item, replacements)]));
  }
  return value;
}

function prepareVideoWorkflow(source: Record<string, ComfyVideoNode>, parameters: Record<string, string | number>) {
  const workflow = replaceWorkflowTokens(source, parameters) as Record<string, ComfyVideoNode>;
  const positiveNodes = new Set<string>();
  const negativeNodes = new Set<string>();
  for (const node of Object.values(workflow)) {
    if (Array.isArray(node.inputs?.positive)) positiveNodes.add(String(node.inputs.positive[0]));
    if (Array.isArray(node.inputs?.negative)) negativeNodes.add(String(node.inputs.negative[0]));
  }

  for (const [id, node] of Object.entries(workflow)) {
    if (!node.inputs) continue;
    const inputs = node.inputs;
    const classType = node.class_type || '';
    const title = node._meta?.title?.toLowerCase() || '';
    if ('text' in inputs) {
      if (negativeNodes.has(id) || title.includes('negative')) inputs.text = parameters.negative_prompt;
      else if (positiveNodes.has(id) || title.includes('positive')) inputs.text = parameters.prompt;
    }
    if ('seed' in inputs) inputs.seed = parameters.seed;
    if ('noise_seed' in inputs) inputs.noise_seed = parameters.seed;
    if ('steps' in inputs) inputs.steps = parameters.steps;
    if ('cfg' in inputs) inputs.cfg = parameters.cfg;
    if (/Latent|Video/i.test(classType)) {
      if ('width' in inputs) inputs.width = parameters.width;
      if ('height' in inputs) inputs.height = parameters.height;
      if ('length' in inputs) inputs.length = parameters.frames;
      if ('num_frames' in inputs) inputs.num_frames = parameters.frames;
    }
    if ('frame_rate' in inputs) inputs.frame_rate = parameters.fps;
    if ('fps' in inputs && /Video|VHS/i.test(classType)) inputs.fps = parameters.fps;
  }
  return workflow;
}

function isVideoFile(file: ComfyVideoFile) {
  return Boolean(file.format?.startsWith('video/')) || /\.(mp4|webm|mov|m4v|mkv)$/i.test(file.filename);
}

function videoMime(file: ComfyVideoFile, responseMime: string) {
  if (responseMime.startsWith('video/')) return responseMime;
  const extension = file.filename.split('.').pop()?.toLowerCase();
  const mimeTypes: Record<string, string> = {
    webm: 'video/webm',
    mov: 'video/quicktime',
    mkv: 'video/x-matroska',
    m4v: 'video/mp4',
  };
  return mimeTypes[extension || ''] || 'video/mp4';
}

app.post('/api/video/generate', async (req, res) => {
  const { prompt, workflow: sourceWorkflow } = req.body;
  if (!String(prompt || '').trim()) {
    res.status(400).json({ error: '请输入视频提示词' });
    return;
  }
  if (!sourceWorkflow || typeof sourceWorkflow !== 'object' || Array.isArray(sourceWorkflow) || Object.keys(sourceWorkflow).length === 0) {
    res.status(400).json({ error: '请导入 ComfyUI API Format 视频工作流' });
    return;
  }
  const nodes = Object.values(sourceWorkflow) as ComfyVideoNode[];
  if (nodes.some((node) => !node || typeof node !== 'object' || Array.isArray(node) || typeof node.class_type !== 'string' || !node.inputs || typeof node.inputs !== 'object' || Array.isArray(node.inputs))) {
    res.status(400).json({ error: '工作流节点格式无效，请使用 ComfyUI 导出的 API Format JSON' });
    return;
  }

  const baseUrl = normalizeBaseUrl(req.body.baseUrl);
  const seed = Math.round(numeric(req.body.seed, Math.floor(Math.random() * 4294967295), 0, 4294967295));
  const parameters = {
    prompt: String(prompt),
    negative_prompt: String(req.body.negativePrompt || ''),
    seed,
    width: dimension(req.body.width, 832),
    height: dimension(req.body.height, 480),
    frames: Math.round(numeric(req.body.frames, 49, 1, 1024)),
    fps: Math.round(numeric(req.body.fps, 16, 1, 60)),
    steps: Math.round(numeric(req.body.steps, 30, 1, 150)),
    cfg: numeric(req.body.cfg, 6, 1, 30),
  };
  const workflow = prepareVideoWorkflow(sourceWorkflow, parameters);

  const queueResponse = await fetchChecked(`${baseUrl}/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow, client_id: randomUUID() }),
  }, 30000);
  const queueData = await queueResponse.json();
  const promptId = queueData.prompt_id;
  if (!promptId) throw new Error(queueData.error?.message || 'ComfyUI 未接受视频任务');

  const deadline = Date.now() + 1800000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const historyResponse = await fetchChecked(`${baseUrl}/history/${promptId}`);
    const history = await historyResponse.json();
    const entry = history[promptId];
    if (!entry) continue;
    if (entry.status?.status_str === 'error') {
      throw new Error(`ComfyUI 视频生成失败：${JSON.stringify(entry.status.messages || []).slice(0, 500)}`);
    }

    const files = Object.values(entry.outputs || {}).flatMap((output) => {
      const result = output as { videos?: ComfyVideoFile[]; gifs?: ComfyVideoFile[]; images?: ComfyVideoFile[] };
      return [...(result.videos || []), ...(result.gifs || []), ...(result.images || [])];
    }).filter(isVideoFile);
    const uniqueFiles = files.filter((file, index) => {
      const key = `${file.type}/${file.subfolder}/${file.filename}`;
      return files.findIndex((item) => `${item.type}/${item.subfolder}/${item.filename}` === key) === index;
    });
    if (uniqueFiles.length === 0) {
      if (entry.status?.completed) {
        throw new Error('任务已完成，但没有检测到视频输出。请确认工作流包含 SaveVideo 或 VHS_VideoCombine 节点');
      }
      continue;
    }

    const videos = await Promise.all(uniqueFiles.map(async (file) => {
      const query = new URLSearchParams({
        filename: file.filename,
        subfolder: file.subfolder || '',
        type: file.type || 'output',
      });
      const videoResponse = await fetchChecked(`${baseUrl}/view?${query}`, undefined, 120000);
      const buffer = Buffer.from(await videoResponse.arrayBuffer());
      const mime = videoMime(file, videoResponse.headers.get('content-type') || '');
      return { dataUrl: `data:${mime};base64,${buffer.toString('base64')}`, mime };
    }));
    res.json({ videos, seed });
    return;
  }
  throw new Error('等待 ComfyUI 视频结果超时，请在 ComfyUI 中查看任务状态');
});

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(error);
  if (res.headersSent) {
    res.end();
    return;
  }
  let message = error instanceof Error ? error.message : '服务器发生未知错误';
  if (message.includes('fetch failed')) {
    message = '无法连接模型服务，请检查服务地址，并确认对应程序已经启动';
  } else if (message.includes('TimeoutError') || message.includes('timed out')) {
    message = '连接模型服务超时，请检查服务状态';
  }
  res.status(500).json({ error: message });
});

const distPath = path.resolve(__dirname, '../dist');
if (existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get(/.*/, (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
}

const server = app.listen(port, host, () => {
  console.log(`Loom 本地服务已启动：http://${host}:${port}`);
});
server.requestTimeout = 0;
