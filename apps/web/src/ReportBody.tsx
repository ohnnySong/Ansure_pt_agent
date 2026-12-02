import { CircleAlert, Image, Link2 } from 'lucide-react';
import type { Report, ReportBlock, ReportDocumentBlock } from '@research/shared';
import { CtScene, PrincipleDiagram } from './CtScene.js';

const cleanText = (value: string) => value.replaceAll('证据', '资料');
const kindText = { fact: '事实', interpretation: '解释', gap: '缺口' };

export function ReportBody({ report, selectedId, onSelect, nanoConfigured }: { report: Report; selectedId?: string; onSelect: (id: string) => void; nanoConfigured: boolean }) {
  const citations = (ids: string[] = []) => <div className="citations">{ids.map(id => {
    const position = report.evidence?.findIndex(item => item.id === id) ?? -1;
    return <button type="button" key={id} className={selectedId === id ? 'selected' : ''} onClick={() => onSelect(id)} title={report.evidence?.find(item => item.id === id)?.source?.title} aria-label={`打开引用资料 ${position + 1}`}><Link2 size={14} />{String(position + 1).padStart(2, '0')}</button>;
  })}</div>;
  const renderBlock = (block: ReportBlock, index: number) => <div className={`report-block ${block.kind || 'fact'}`} key={index}><div className="block-copy"><span className={`kind kind-${block.kind || 'fact'}`}>{kindText[block.kind || 'fact']}</span><p>{cleanText(block.text)}</p></div>{citations(block.evidenceIds)}</div>;
  const media = (kind: 'ct-scene' | 'ct-principle' | 'nano-placeholder' | 'generated-image', assetUrl?: string, alt?: string) => {
    if (kind === 'generated-image') return assetUrl ? <figure className="generated-image"><img src={assetUrl} alt={alt || '研究主题生成配图'} /></figure> : null;
    if (kind === 'ct-scene') return <CtScene />;
    if (kind === 'ct-principle') return <PrincipleDiagram />;
    return <div className="nano-placeholder"><Image size={24} /><div><b>Nano Banana 技术原理图适配器</b><span>{nanoConfigured ? '已接入 OpenRouter，可在新建研究中生成配图' : 'API Key 待接入，当前不生成图片'}</span></div></div>;
  };
  const dynamicBlock = (block: ReportDocumentBlock) => {
    if (block.type === 'heading') return <section className="report-section document-heading" key={block.id}>{block.level === 3 ? <h4>{cleanText(block.title || '')}</h4> : <h3>{cleanText(block.title || '')}</h3>}</section>;
    if (block.type === 'paragraph') return <div key={block.id}>{renderBlock({ text: block.text || '', evidenceIds: block.evidenceIds || [], kind: block.kind }, 0)}</div>;
    if (block.type === 'callout') return <div className="document-callout" key={block.id}>{renderBlock({ text: block.text || '', evidenceIds: block.evidenceIds || [], kind: block.kind }, 0)}</div>;
    if (block.type === 'list') {
      const List = block.ordered ? 'ol' : 'ul';
      return <section className="report-section document-list" key={block.id}>{block.title && <h3>{cleanText(block.title)}</h3>}<List>{block.items?.map((item, index) => <li key={index}><span>{cleanText(item.text)}</span>{citations(item.evidenceIds)}</li>)}</List></section>;
    }
    if (block.type === 'table') return <section className="report-section" key={block.id}>{block.title && <h3>{cleanText(block.title)}</h3>}<div className="document-table" tabIndex={0} role="region" aria-label={block.title || '报告数据表'}><table><thead><tr>{block.columns?.map(column => <th key={column}>{cleanText(column)}</th>)}</tr></thead><tbody>{block.rows?.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}><span>{cleanText(cell.text)}</span>{citations(cell.evidenceIds)}</td>)}</tr>)}</tbody></table></div></section>;
    if (block.type === 'media') return <section className="report-section" key={block.id}>{media(block.media || 'nano-placeholder', block.assetUrl, block.alt)}</section>;
    return null;
  };

  if (report.content.document) {
    const document = report.content.document;
    return <><div className="document-format">报告形式：{cleanText(document.format)}</div>{document.blocks.map(dynamicBlock)}{document.gaps.length > 0 && <section className="report-section gaps"><h3>资料缺口</h3><ul>{document.gaps.map((gap, index) => <li key={index}><CircleAlert size={16} />{cleanText(gap)}</li>)}</ul></section>}</>;
  }
  return <><section className="executive"><h3>研究摘要</h3>{report.content.executiveSummary.map(renderBlock)}</section>{report.content.sections.map((section, index) => <section className="report-section" id={section.id} key={section.id}><span className="section-number">{String(index + 1).padStart(2, '0')}</span><h3>{cleanText(section.title)}</h3>{section.blocks.map(renderBlock)}{section.metricIds?.length ? <div className="metrics-table"><div className="metric-head"><span>指标与原始口径</span><span>展示值</span><span>资料</span></div>{section.metricIds.map(id => { const metric = report.metrics?.find(item => item.id === id); return metric ? <button type="button" className="metric-row" key={id} onClick={() => onSelect(metric.evidenceId)}><span><b>{cleanText(metric.label)}</b><small>{metric.period}，原始值 {metric.rawValue} {metric.unit}</small></span><strong>{metric.displayValue}</strong><Link2 size={16} /></button> : null; })}</div> : null}{section.media && media(section.media, section.assetUrl, section.alt)}</section>)}{report.content.gaps.length > 0 && <section className="report-section gaps"><h3>资料缺口</h3><ul>{report.content.gaps.map((gap, index) => <li key={index}><CircleAlert size={16} />{cleanText(gap)}</li>)}</ul></section>}</>;
}
