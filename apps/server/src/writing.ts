import { reportTextBlocks, type ReportContent } from '@research/shared';

export function assertWritingPreservesStructure(before: ReportContent, after: ReportContent, allowedIds?: Set<string>) {
  if (before.gaps.length !== after.gaps.length) throw new Error('文本处理改变了资料缺口数量');
  if (Boolean(before.document) !== Boolean(after.document)) throw new Error('文本处理改变了报告结构版本');
  if (before.document && after.document) {
    if (before.document.format !== after.document.format) throw new Error('文本处理改变了报告形式');
    if (JSON.stringify(before.document.outline) !== JSON.stringify(after.document.outline)) throw new Error('文本处理改变了报告目录');
    if (before.document.blocks.length !== after.document.blocks.length) throw new Error('文本处理改变了动态块数量');
    before.document.blocks.forEach((block, index) => {
      const next = after.document!.blocks[index];
      if (block.id !== next.id || block.type !== next.type || block.level !== next.level || block.media !== next.media || block.ordered !== next.ordered || block.outlineIndex !== next.outlineIndex) throw new Error(`文本处理改变了块 ${block.id} 的结构`);
      if ((block.columns?.length || 0) !== (next.columns?.length || 0)) throw new Error(`文本处理改变了表格 ${block.id} 的列数`);
      if (JSON.stringify(block.rows?.map(row => row.length)) !== JSON.stringify(next.rows?.map(row => row.length))) throw new Error(`文本处理改变了表格 ${block.id} 的行列结构`);
    });
  } else {
    if (before.executiveSummary.length !== after.executiveSummary.length || before.sections.length !== after.sections.length) throw new Error('文本处理改变了旧版报告结构');
    before.sections.forEach((section, index) => {
      if (section.id !== after.sections[index].id || section.blocks.length !== after.sections[index].blocks.length) throw new Error(`文本处理改变了旧版章节 ${section.id}`);
    });
  }
  const beforeBlocks = reportTextBlocks(before), afterBlocks = reportTextBlocks(after);
  if (beforeBlocks.length !== afterBlocks.length) throw new Error('文本处理改变了内容块或列表项数量');
  beforeBlocks.forEach((block, index) => {
    if (JSON.stringify(block.evidenceIds) !== JSON.stringify(afterBlocks[index].evidenceIds)) throw new Error(`文本处理改变了第 ${index + 1} 个内容块的引用`);
    for (const id of afterBlocks[index].evidenceIds) if (allowedIds && !allowedIds.has(id)) throw new Error(`文本处理返回了当前范围之外的资料 ${id}`);
  });
}
