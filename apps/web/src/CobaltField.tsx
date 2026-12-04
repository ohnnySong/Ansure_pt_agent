import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import type { ResearchTask, Source } from '@research/shared';

export function CobaltField({ sources, tasks }: { sources: Source[]; tasks: ResearchTask[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const [paused, setPaused] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const readable = sources.filter(source => Boolean(source.excerpt)).length;
  const running = tasks.filter(task => task.status === 'running').length;

  useEffect(() => {
    const canvas = canvasRef.current, field = fieldRef.current;
    if (!canvas || !field) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    let frame = 0, last = 0, visible = true, width = 0, height = 0;
    const styles = getComputedStyle(field);
    const colors = ['--color-glyph-1', '--color-glyph-2', '--color-glyph-3', '--color-glyph-4'].map(name => styles.getPropertyValue(name).trim());
    const accent = styles.getPropertyValue('--color-accent-deep').trim();
    const resize = () => {
      const rect = canvas.getBoundingClientRect(), ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width; height = rect.height;
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      last = 0;
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas); resize();
    const visibility = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    visibility.observe(field);
    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      if (!visible || time - last < 33 || (paused && last !== 0)) return;
      last = time;
      context.clearRect(0, 0, width, height);
      context.font = '10px ' + styles.getPropertyValue('--font-outlier');
      context.textBaseline = 'middle';
      const phase = time / 2400;
      const seed = sources.length * 0.37 + readable * 0.61 + running * 1.7;
      for (let y = 8, row = 0; y < height; y += 16, row++) {
        for (let x = 4, column = 0; x < width; x += 8, column++) {
          const noise = Math.abs(Math.sin(column * 0.73 + row * 1.91 + seed + phase));
          const stream = Math.abs(row - height / 32 - Math.sin(column / 13 + seed) * 1.5);
          const density = Math.max(0, 1 - stream / 3.5) * (0.35 + noise * 0.65);
          const lens = pointer.current ? Math.max(0, 1 - Math.hypot(pointer.current.x - x, pointer.current.y - y) / 72) : 0;
          const strength = Math.min(1, density + lens * 0.5);
          if (strength < 0.25) continue;
          const ramp = ['·', ':', '+', '*', '#'];
          context.fillStyle = strength > 0.88 ? accent : colors[Math.min(3, Math.floor(strength * 4))];
          context.fillText(ramp[Math.min(4, Math.floor(strength * 5))], x, y);
        }
      }
    };
    frame = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); visibility.disconnect(); };
  }, [sources.length, readable, running, paused]);

  return <div className="cobalt-field" ref={fieldRef}>
    <div className="field-stats"><span><b>{sources.length}</b>份输入</span><span><b>{readable}</b>份可检索</span><span><b>{running}</b>个执行中</span><button type="button" className="field-toggle" onClick={() => setPaused(value => !value)} aria-label={paused ? '播放字符流' : '暂停字符流'}>{paused ? <Play size={14} /> : <Pause size={14} />}</button></div>
    <canvas ref={canvasRef} role="img" aria-label={`字符流表示当前 ${sources.length} 份输入、${readable} 份可检索资料和 ${running} 个执行中任务`} onPointerMove={event => { const rect = event.currentTarget.getBoundingClientRect(); pointer.current = { x: event.clientX - rect.left, y: event.clientY - rect.top }; }} onPointerLeave={() => { pointer.current = null; }} />
  </div>;
}
