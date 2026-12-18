import { useEffect, useState } from 'react';
import { ArrowUpRight, Image as ImageIcon, Images, Plus } from 'lucide-react';
import { deleteImage, listImages } from '../lib/db';
import type { GeneratedImage } from '../types';
import ImageLightbox from './ImageLightbox';

interface Props {
  onCreate: () => void;
}

export default function Gallery({ onCreate }: Props) {
  const [images, setImages] = useState<GeneratedImage[]>([]);
  const [selected, setSelected] = useState<GeneratedImage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    listImages()
      .then(setImages)
      .catch(() => setError('无法读取本地图库，请检查浏览器的存储权限。'))
      .finally(() => setLoading(false));
  }, []);

  const remove = async (id: string) => {
    await deleteImage(id);
    setImages((current) => current.filter((image) => image.id !== id));
  };

  return (
    <div className="gallery-page">
      <header className="workspace-header gallery-header">
        <div className="workspace-title">
          <span className="eyebrow">LOCAL COLLECTION</span>
          <h1>我的图库</h1>
          <p>每一次灵感，都值得留下。作品仅保存在当前浏览器中。</p>
        </div>
        <button className="primary-button compact" onClick={onCreate}><Plus size={17} /> 新建作品</button>
      </header>

      <div className="gallery-content">
        <div className="gallery-summary">
          <div><Images size={17} /><span>全部作品</span><strong>{images.length}</strong></div>
          <span>本地存储 · 按创建时间排序</span>
        </div>
        {loading ? (
          <div className="gallery-loading"><span className="skeleton-card" /><span className="skeleton-card" /><span className="skeleton-card" /></div>
        ) : error ? <div className="inline-error">{error}</div> : images.length === 0 ? (
          <div className="gallery-empty">
            <div><ImageIcon size={36} strokeWidth={1.3} /></div>
            <h2>图库还是一片空白</h2>
            <p>前往绘画工作台，用本地模型创作你的第一张作品。</p>
            <button className="primary-button compact" onClick={onCreate}>开始创作 <ArrowUpRight size={16} /></button>
          </div>
        ) : (
          <div className="gallery-grid">
            {images.map((image) => (
              <article className="gallery-card" key={image.id}>
                <button className="gallery-image" onClick={() => setSelected(image)}>
                  <img src={image.dataUrl} alt={image.prompt} loading="lazy" />
                  <span className="gallery-view"><ArrowUpRight size={18} /> 查看作品</span>
                </button>
                <div className="gallery-card-info">
                  <p>{image.prompt}</p>
                  <div><span>{image.provider === 'comfyui' ? 'ComfyUI' : 'SD WebUI'}</span><time>{new Date(image.createdAt).toLocaleDateString('zh-CN')}</time></div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
      {selected && <ImageLightbox image={selected} onClose={() => setSelected(null)} onDelete={remove} />}
    </div>
  );
}
