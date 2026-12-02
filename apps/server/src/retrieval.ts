import type { AgentId, Evidence, Market, Source } from '@research/shared';
import { getSource, listEvidence, listSources, searchSources } from './db.js';

export interface RetrievedEvidence {
  evidence: Evidence;
  source: Source;
  chunk: string;
  score: number;
  matchedTerms: string[];
}

const STOP_WORDS = new Set(['的','了','和','与','及','以及','进行','基于','梳理','研究','分析','比较','对比','报告','相关','现有','官方','资料','the','and','for','with','from','into','research','report']);
const GENERIC_MATCH_TERMS = new Set(['管理','上市','许可','监管','临床','试验','药物','药品','研究','资料','证据','阶段','计划','报告','事实','数字','缺口','机制','企业','候选','目标','地区','获批','审评','在研','管线','竞争','格局','公司','产品','技术','行业','发展','范围','在中','国药','第一','第二','第三','第四','第五','第六','第七','第八','第九','第十','纳入','排除','实际','出现','进行','基于','梳理','输出','形成','需要','明确','工作','使用','提供','分析','比较','对比','相关','现有','官方','us','eu','cn','id','ec','cde','fda','ema','nmpa','drug','drugs','medicine','medicines','pharmaceutical','regulation','regulatory','approval','approved','authorisation','clinical','study','studies','trial','trials','pipeline','source','sources','evidence','fact','facts','gap','gaps','agent','model','json','text']);
/** Lexical RAG for Chinese + English: domain terms, English tokens and Chinese bigrams. */
export function retrievalTerms(input:string):string[]{
  const terms=new Set<string>();
  for(const word of input.toLowerCase().match(/[a-z][a-z0-9-]{1,}|\d+(?:\.\d+)?%?/g)||[]){if(!STOP_WORDS.has(word))terms.add(word);}
  for(const segment of input.match(/[\u3400-\u9fff]+/g)||[]){
    const clean=segment.replace(/[的了和与及]/g,'');
    if(clean.length>=2&&!STOP_WORDS.has(clean))terms.add(clean);
    for(let i=0;i<clean.length-1;i++){const gram=clean.slice(i,i+2);if(!STOP_WORDS.has(gram))terms.add(gram);}
  }
  // High-value domain phrases avoid losing meaning to bigram-only matching.
  for(const phrase of ['光子计数','医疗器械','药品管理法','上市许可','临床管线','临床试验','抑郁症','探测器','图像重建','实质等同性','监管路径','作用机制','药品注册','不良反应'])if(input.includes(phrase))terms.add(phrase.toLowerCase());
  const expansions:Record<string,string[]>={
    '抑郁症':['depression','depressive','major depressive disorder','抑郁'],
    '药物':['drug','medicine','药品','pharmaceutical'],
    '监管':['regulation','regulatory','approval','authorisation','注册'],
    '临床':['clinical','study','studies','trial','研究'],
    '管线':['pipeline','studies','trial','研究'],
    '机制':['mechanism','receptor','nmda'],
    '医疗器械':['medical device','medical devices'],
    '光子计数':['photon-counting','photon counting'],
    '探测器':['detector','detectors'],
    '图像重建':['reconstruction'],
    '复发':['relapse'],
    '上市许可':['marketing authorisation','approval'],
    '减肥':['weight loss','obesity','overweight','减重','肥胖','体重管理'],
    '减重':['weight loss','weight management','obesity','overweight','减肥','肥胖'],
    '肥胖':['obesity','overweight','减重','减肥','体重管理']
  };
  for(const [phrase,words] of Object.entries(expansions))if(input.toLowerCase().includes(phrase))for(const word of words)terms.add(word);
  return [...terms].slice(0,120);
}
export function chunkEvidence(text:string,maxLength=650):string[]{
  const normalized=text.replace(/\s+/g,' ').trim();if(normalized.length<=maxLength)return normalized?[normalized]:[];
  const chunks:string[]=[];let start=0;
  while(start<normalized.length){let end=Math.min(start+maxLength,normalized.length);if(end<normalized.length){const boundary=Math.max(normalized.lastIndexOf('。',end),normalized.lastIndexOf('. ',end),normalized.lastIndexOf('; ',end));if(boundary>start+maxLength*.55)end=boundary+1;}chunks.push(normalized.slice(start,end));if(end===normalized.length)break;start=Math.max(start+1,end-80);}
  return chunks;
}
export function retrieveEvidence(agentId:AgentId,question:string,markets:Market[],limit=6,anchorQuestion?:string):RetrievedEvidence[]{
  const terms=retrievalTerms(question);if(!terms.length)return[];
  const anchors=anchorQuestion?new Set(retrievalTerms(anchorQuestion).filter(term=>!GENERIC_MATCH_TERMS.has(term)&&!/^\d+(?:\.\d+)?%?$/.test(term))):undefined;
  if(anchors&&!anchors.size)return[];
  let ftsMatches=new Set<string>();
  const english=terms.filter(t=>/^[a-z0-9]/.test(t)).slice(0,12).join(' ');
  if(english){try{ftsMatches=new Set(searchSources(agentId,english).map(s=>s.id));}catch{/* lexical retrieval remains available */}}
  const availableSources=new Set(listSources(agentId).filter(s=>s.status!=='unavailable'&&s.excerpt.trim()&&(markets.includes(s.market)||s.market==='GLOBAL')).map(s=>s.id));
  const results:RetrievedEvidence[]=[];
  for(const evidence of listEvidence(agentId)){
    if(!availableSources.has(evidence.sourceId))continue;
    const source=getSource(evidence.sourceId)!;
    for(const chunk of chunkEvidence(evidence.excerpt)){
      const title=`${source.title} ${source.institution}`.toLowerCase();const text=chunk.toLowerCase();let weight=0;const matched:string[]=[];
      if(anchors&&![...anchors].some(term=>title.includes(term)||text.includes(term)))continue;
      for(const term of terms){if(GENERIC_MATCH_TERMS.has(term))continue;const inTitle=title.includes(term),inText=text.includes(term);if(!inTitle&&!inText)continue;const termWeight=term.length>=4?2:1;weight+=inTitle?termWeight*1.7:termWeight;matched.push(term);}
      if(!matched.length)continue;
      const marketBoost=markets.includes(source.market)?.45:.15;
      const ftsBoost=ftsMatches.has(source.id)?.7:0;
      const score=weight/Math.sqrt(terms.length)+marketBoost+ftsBoost;
      results.push({evidence,source,chunk,score:Number(score.toFixed(4)),matchedTerms:matched.slice(0,12)});
    }
  }
  results.sort((a,b)=>b.score-a.score);
  const bestByEvidence=new Map<string,RetrievedEvidence>();
  for(const result of results){const previous=bestByEvidence.get(result.evidence.id);if(!previous||result.score>previous.score)bestByEvidence.set(result.evidence.id,result);}
  return [...bestByEvidence.values()].sort((a,b)=>b.score-a.score).slice(0,limit);
}
