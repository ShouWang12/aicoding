import { useEffect } from 'react';
import { Download, Trash2, X } from 'lucide-react';
import type { GeneratedImage } from '../types';

interface Props {
  image: GeneratedImage;
  onClose: () => void;
  onDelete?: (id: string) => void;
}

export default function ImageLightbox({ image, onClose, onDelete }: Props) {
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

  return (
    <div className="lightbox" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="lightbox-dialog">
        <button className="lightbox-close icon-button" onClick={onClose} aria-label="关闭"><X size={21} /></button>
        <div className="lightbox-image"><img src={image.dataUrl} alt={image.prompt} /></div>
        <aside className="lightbox-details">
          <span className="eyebrow">CREATION DETAILS</span>
          <h2>作品详情</h2>
          <div className="detail-prompt"><label>提示词</label><p>{image.prompt}</p></div>
          {image.negativePrompt && <div className="detail-prompt negative"><label>反向提示词</label><p>{image.negativePrompt}</p></div>}
          <dl className="image-metadata">
            <div><dt>服务</dt><dd>{image.provider === 'comfyui' ? 'ComfyUI' : 'SD WebUI'}</dd></div>
            <div><dt>模型</dt><dd title={image.model}>{image.model}</dd></div>
            <div><dt>尺寸</dt><dd>{image.width} × {image.height}</dd></div>
            <div><dt>采样器</dt><dd>{image.sampler}</dd></div>
            <div><dt>步数 / CFG</dt><dd>{image.steps} / {image.cfg}</dd></div>
            <div><dt>种子</dt><dd>{image.seed}</dd></div>
            <div><dt>创建时间</dt><dd>{new Date(image.createdAt).toLocaleString('zh-CN')}</dd></div>
          </dl>
          <div className="lightbox-actions">
            <a className="primary-button compact" href={image.dataUrl} download={`loom-${image.seed}.png`}><Download size={16} /> 下载图片</a>
            {onDelete && <button className="danger-button" onClick={() => { onDelete(image.id); onClose(); }}><Trash2 size={16} /> 删除</button>}
          </div>
        </aside>
      </div>
    </div>
  );
}
