import { useEffect, useState } from 'react';
import {
  Film,
  Image as ImageIcon,
  Images,
  MessageSquare,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import Chat from './components/Chat';
import Gallery from './components/Gallery';
import ImageStudio from './components/ImageStudio';
import SettingsModal from './components/SettingsModal';
import VideoStudio from './components/VideoStudio';
import { loadSettings, saveSettings } from './lib/storage';
import type { AppSettings, View } from './types';

const navigation = [
  { id: 'chat' as View, label: '对话', icon: MessageSquare },
  { id: 'image' as View, label: '绘画', icon: ImageIcon },
  { id: 'video' as View, label: '视频', icon: Film },
  { id: 'gallery' as View, label: '图库', icon: Images },
];

export default function App() {
  const [view, setView] = useState<View>('chat');
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => saveSettings(settings), [settings]);

  const updateSettings = (patch: Partial<AppSettings>) => {
    setSettings((current) => ({ ...current, ...patch }));
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><Sparkles size={19} strokeWidth={2.2} /></div>
          <div className="brand-copy">
            <div className="brand-name">Loom <span>LOCAL</span></div>
            <p>你的个人 AI 工作室</p>
          </div>
        </div>

        <div className="nav-label">工作空间</div>
        <nav className="main-nav" aria-label="主导航">
          {navigation.map((item) => (
            <button
              key={item.id}
              className={view === item.id ? 'nav-item active' : 'nav-item'}
              onClick={() => setView(item.id)}
              title={item.label}
            >
              <item.icon size={19} />
              <span>{item.label}</span>
              {view === item.id && <i className="nav-active-dot" />}
            </button>
          ))}
        </nav>

        <div className="sidebar-spacer" />
        <div className="local-card">
          <div className="local-card-icon"><ShieldCheck size={19} /></div>
          <strong>本地优先，自由创作</strong>
          <p>模型由你掌控，对话与作品默认只保存在这台设备上。</p>
          <div className="local-status"><i /> 本地工作区已就绪</div>
        </div>
        <button className="settings-button" onClick={() => setSettingsOpen(true)}>
          <SettingsIcon size={18} />
          <span>连接与设置</span>
        </button>
        <div className="sidebar-footer">LOOM STUDIO <span>v1.0</span></div>
      </aside>

      <main className="main-content">
        {view === 'chat' && (
          <Chat settings={settings} onChange={updateSettings} onOpenSettings={() => setSettingsOpen(true)} />
        )}
        {view === 'image' && (
          <ImageStudio
            settings={settings}
            onChange={updateSettings}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenGallery={() => setView('gallery')}
          />
        )}
        {view === 'video' && (
          <VideoStudio settings={settings} onChange={updateSettings} onOpenSettings={() => setSettingsOpen(true)} />
        )}
        {view === 'gallery' && <Gallery onCreate={() => setView('image')} />}
      </main>

      <button className="mobile-settings icon-button" onClick={() => setSettingsOpen(true)} aria-label="设置">
        <SettingsIcon size={19} />
      </button>
      {settingsOpen && (
        <SettingsModal settings={settings} onChange={updateSettings} onClose={() => setSettingsOpen(false)} />
      )}
    </div>
  );
}
