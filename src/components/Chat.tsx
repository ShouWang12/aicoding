import { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  Copy,
  MessageSquare,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { fetchLlmModels, streamChat } from '../lib/api';
import { createId } from '../lib/id';
import { loadConversations, saveConversations } from '../lib/storage';
import type { AppSettings, ChatMessage, Conversation, LlmProvider, ModelInfo } from '../types';

interface Props {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  onOpenSettings: () => void;
}

const suggestions = [
  { title: '解释一个概念', prompt: '用通俗的例子解释量子计算，并说明它可能改变哪些行业。', tag: '学习' },
  { title: '完善我的方案', prompt: '请作为产品顾问，帮我梳理一个新产品的核心功能和首版范围。', tag: '工作' },
  { title: '开始一次创作', prompt: '写一个发生在海边小镇的短篇科幻故事开头，约 500 字。', tag: '写作' },
  { title: '一起解决代码问题', prompt: '帮我审查一段代码。请先问我需要哪些上下文，再给出改进建议。', tag: '编程' },
];

export default function Chat({ settings, onChange, onOpenSettings }: Props) {
  const [conversations, setConversations] = useState<Conversation[]>(loadConversations);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [connection, setConnection] = useState<'loading' | 'connected' | 'error'>('loading');
  const [connectionError, setConnectionError] = useState('');
  const [refreshIndex, setRefreshIndex] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const provider = settings.llm.provider;
  const baseUrl = provider === 'ollama' ? settings.llm.ollamaUrl : settings.llm.lmStudioUrl;
  const modelKey = provider === 'ollama' ? 'ollamaModel' : 'lmStudioModel';
  const model = settings.llm[modelKey];
  const activeConversation = conversations.find((item) => item.id === activeId);
  const messages = activeConversation?.messages || [];
  const orderedConversations = [...conversations].sort((a, b) => b.updatedAt - a.updatedAt);

  useEffect(() => saveConversations(conversations), [conversations]);

  useEffect(() => {
    let cancelled = false;
    setConnection('loading');
    setConnectionError('');
    fetchLlmModels(provider, baseUrl)
      .then((items) => {
        if (cancelled) return;
        setModels(items);
        setConnection('connected');
        if (!model && items[0]) {
          onChange({ llm: { ...settings.llm, [modelKey]: items[0].id } });
        }
      })
      .catch((reason) => {
        if (cancelled) return;
        setModels([]);
        setConnection('error');
        setConnectionError(reason instanceof Error ? reason.message : '无法连接语言模型服务');
      });
    return () => { cancelled = true; };
  }, [provider, baseUrl, refreshIndex]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ block: 'end' });
  }, [activeId, messages.length, messages[messages.length - 1]?.content]);

  const setProvider = (nextProvider: LlmProvider) => {
    onChange({ llm: { ...settings.llm, provider: nextProvider } });
    setError('');
  };

  const setModel = (value: string) => {
    onChange({ llm: { ...settings.llm, [modelKey]: value } });
  };

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || generating) return;
    if (!model.trim()) {
      setError('请先选择或输入一个模型名称');
      return;
    }

    const now = Date.now();
    const conversationId = activeConversation?.id || createId();
    const userMessage: ChatMessage = { id: createId(), role: 'user', content: text, createdAt: now };
    const assistantId = createId();
    const assistantMessage: ChatMessage = { id: assistantId, role: 'assistant', content: '', createdAt: now };
    const history = activeConversation?.messages || [];

    setConversations((current) => {
      const existing = current.find((item) => item.id === conversationId);
      if (existing) {
        return current.map((item) => item.id === conversationId ? {
          ...item,
          messages: [...history, userMessage, assistantMessage],
          updatedAt: now,
        } : item);
      }
      return [{
        id: conversationId,
        title: text.length > 28 ? `${text.slice(0, 28)}…` : text,
        messages: [userMessage, assistantMessage],
        createdAt: now,
        updatedAt: now,
      }, ...current];
    });
    setActiveId(conversationId);
    setInput('');
    setError('');
    setGenerating(true);
    if (textareaRef.current) textareaRef.current.style.height = 'auto';

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await streamChat({
        provider,
        baseUrl,
        model,
        messages: [...history, userMessage],
        temperature: settings.llm.temperature,
        signal: controller.signal,
        onToken: (token) => {
          setConversations((current) => current.map((item) => item.id === conversationId ? {
            ...item,
            messages: item.messages.map((message) => message.id === assistantId
              ? { ...message, content: message.content + token }
              : message),
          } : item));
        },
      });
      setConversations((current) => current.map((item) => item.id === conversationId
        ? { ...item, updatedAt: Date.now() }
        : item));
    } catch (reason) {
      setConversations((current) => current.map((item) => item.id === conversationId ? {
        ...item,
        messages: item.messages.filter((message) => message.id !== assistantId || message.content.length > 0),
      } : item));
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : '生成失败，请检查模型服务');
      }
    } finally {
      setGenerating(false);
      abortRef.current = null;
    }
  };

  const copyMessage = async (message: ChatMessage) => {
    await navigator.clipboard.writeText(message.content);
    setCopiedId(message.id);
    window.setTimeout(() => setCopiedId(''), 1600);
  };

  const deleteConversation = (id: string) => {
    setConversations((current) => current.filter((item) => item.id !== id));
    if (activeId === id) setActiveId(null);
  };

  return (
    <div className="chat-layout">
      <aside className="conversation-panel">
        <button className="new-chat-button" onClick={() => { setActiveId(null); setInput(''); setError(''); }}>
          <Plus size={17} /> 新建对话
        </button>
        <div className="conversation-label">最近对话 <span>{conversations.length}</span></div>
        <div className="conversation-list">
          {orderedConversations.map((conversation) => (
            <div
              key={conversation.id}
              className={activeId === conversation.id ? 'conversation-item active' : 'conversation-item'}
              onClick={() => setActiveId(conversation.id)}
            >
              <MessageSquare size={15} />
              <span>{conversation.title}</span>
              <button
                aria-label="删除对话"
                onClick={(event) => { event.stopPropagation(); deleteConversation(conversation.id); }}
              ><Trash2 size={14} /></button>
            </div>
          ))}
          {conversations.length === 0 && <p className="conversation-empty">你的对话会出现在这里</p>}
        </div>
      </aside>

      <section className="chat-main">
        <header className="workspace-header chat-header">
          <div className="workspace-title">
            <span className="eyebrow">AI CONVERSATION</span>
            <h1>对话工作台</h1>
          </div>
          <div className="model-controls">
            <div className={`connection-pill ${connection}`} title={connectionError}>
              <i /> {connection === 'loading' ? '连接中' : connection === 'connected' ? '已连接' : '未连接'}
            </div>
            <select value={provider} onChange={(event) => setProvider(event.target.value as LlmProvider)} aria-label="语言模型服务">
              <option value="ollama">Ollama</option>
              <option value="lmstudio">LM Studio</option>
            </select>
            <div className="model-input-wrap">
              <input
                list="llm-model-list"
                value={model}
                onChange={(event) => setModel(event.target.value)}
                placeholder="选择或输入模型"
                aria-label="语言模型"
                spellCheck={false}
              />
              <datalist id="llm-model-list">
                {models.map((item) => <option key={item.id} value={item.id} />)}
              </datalist>
            </div>
            <button className="icon-button refresh-button" onClick={() => setRefreshIndex((value) => value + 1)} aria-label="刷新模型列表">
              <RefreshCw size={16} className={connection === 'loading' ? 'spin' : ''} />
            </button>
          </div>
        </header>

        {connection === 'error' && (
          <div className="connection-banner">
            <span>{connectionError}</span>
            <button onClick={onOpenSettings}>检查连接设置</button>
          </div>
        )}

        <div className={messages.length ? 'messages-scroll' : 'messages-scroll empty'}>
          {messages.length === 0 ? (
            <div className="chat-welcome">
              <div className="welcome-orbit"><Sparkles size={28} /></div>
              <span className="welcome-kicker">YOUR LOCAL THINKING PARTNER</span>
              <h2>从一个想法开始。</h2>
              <p>向你的本地模型提问、探索或创作。<br />没有云端限制，只有你想去的方向。</p>
              <div className="suggestion-grid">
                {suggestions.map((suggestion) => (
                  <button key={suggestion.title} onClick={() => { setInput(suggestion.prompt); textareaRef.current?.focus(); }}>
                    <span>{suggestion.tag}</span>
                    <strong>{suggestion.title}</strong>
                    <p>{suggestion.prompt}</p>
                    <ArrowUp size={16} />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="message-list">
              {messages.map((message) => (
                <article key={message.id} className={`message ${message.role}`}>
                  <div className={`message-avatar ${message.role}`}>
                    {message.role === 'assistant' ? <Sparkles size={16} /> : '你'}
                  </div>
                  <div className="message-body">
                    <div className="message-meta">
                      <strong>{message.role === 'assistant' ? model || 'AI 助手' : '你'}</strong>
                      <time>{new Date(message.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</time>
                    </div>
                    <div className="message-content">
                      {message.role === 'assistant' && !message.content && generating ? (
                        <div className="typing-indicator"><i /><i /><i /></div>
                      ) : <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>}
                    </div>
                    {message.role === 'assistant' && message.content && (
                      <button className="copy-button" onClick={() => copyMessage(message)}>
                        {copiedId === message.id ? <Check size={13} /> : <Copy size={13} />}
                        {copiedId === message.id ? '已复制' : '复制'}
                      </button>
                    )}
                  </div>
                </article>
              ))}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        <div className="composer-area">
          {error && <div className="inline-error">{error}</div>}
          <div className="composer">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                event.target.style.height = 'auto';
                event.target.style.height = `${Math.min(event.target.scrollHeight, 180)}px`;
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  sendMessage();
                }
              }}
              placeholder="输入消息，Enter 发送，Shift + Enter 换行"
              disabled={generating}
            />
            {generating ? (
              <button className="send-button stop" onClick={() => abortRef.current?.abort()} aria-label="停止生成"><Square size={16} fill="currentColor" /></button>
            ) : (
              <button className="send-button" disabled={!input.trim()} onClick={sendMessage} aria-label="发送"><ArrowUp size={19} /></button>
            )}
          </div>
          <p className="composer-note">内容由本地模型生成，请注意核实重要信息。</p>
        </div>
      </section>
    </div>
  );
}
