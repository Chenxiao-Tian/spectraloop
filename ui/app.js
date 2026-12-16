/* All rankings are recomputed from peak tables and model weights on this device. */
(() => {
'use strict';
const $ = id => document.getElementById(id);
const spectra = DATA.filter(r => r.src === 'AG');
const byId = Object.fromEntries(spectra.map(r => [r.id, r]));
const cases = spectra.flatMap(q => [10,20,40].filter(ce => ce !== q.ce).map(ce => {
  const refs = spectra.filter(r => r.mode === q.mode && r.ce === ce);
  return {q, ce, refs, truth:refs.find(r => r.key === q.key)};
}));
const names = {cosine:'Cosine',sqrt_cosine:'√ Cosine',entropy:'Entropy',weighted_entropy:'Weighted Entropy',
               linear:'Logistic · 逻辑回归',replay:'Replay · 难例回放',neural:'MLP · 神经网络'};
const labels = ['余弦相似度','平方根余弦','谱熵相似度','加权谱熵','重叠峰占比','共享峰对数','较低覆盖率','较高覆盖率','质量一致性','高质量端重叠','四次根余弦'];
const keys = Object.keys(names);
const locate = (id,ce) => cases.findIndex(c => c.q.id === id && c.ce === ce);
let state = {index:locate('AG000036',20),model:RUN.winner,drop:false,open:false,
             floor:false,margin:RUN.margin,scale:'sqrt',ref:null,all:false};
let page, current, timer;
const args=new URLSearchParams(location.search);
const preset=locate(args.get('case'),Number(args.get('ce')));
if(preset>=0){
  state.index=preset;
  const model=args.get('model');
  if(keys.includes(model))state.model=model;
  const gap=Number(args.get('gap'));
  if(args.has('gap')&&Number.isInteger(gap)&&gap>=0&&gap<=100)state.margin=gap/100;
  for(const key of ['open','drop','floor'])state[key]=args.get(key)==='1';
  if(args.get('scale')==='raw')state.scale='raw';
  if(cases[preset].refs.some(r=>r.id===args.get('ref')))state.ref=args.get('ref');
}
function caseURL(){
  const {q,ce}=cases[state.index];
  const params=new URLSearchParams({case:q.id,ce,model:state.model});
  if(state.margin!==RUN.margin)params.set('gap',String(Math.round(state.margin*100)));
  for(const key of ['open','drop','floor'])if(state[key])params.set(key,'1');
  if(state.ref)params.set('ref',state.ref);
  if(state.scale==='raw')params.set('scale','raw');
  return 'https://chenxiao-tian.github.io/spectraloop/?'+params;
}
function notify(message){
  $('toast').textContent=message;$('toast').hidden=false;
  clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,2600);
}
async function share(){
  const url=caseURL();
  try {await navigator.clipboard.writeText(url);notify('已复制当前案例链接');}
  catch {window.prompt('复制当前案例链接',url);}
}
const esc = s => String(s).replace(/[&<>"']/g, ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const fmt = (v,n=4) => v.toFixed(n);
const pct = (a,b) => b ? fmt(100*a/b,1)+'%' : '—';
const short = s => esc(s.split(' / ')[0]);
const tag = (t,cl='') => `<span class="badge ${cl}">${t}</span>`;
const link = (text, action, val='') => `<button class="link" data-a="${action}" data-v="${val}">${text}</button>`;
const source = r => 'https://github.com/MassBank/MassBank-data/blob/72980b3af504cfd1e89ac54d7698d3da45d85a58/Agilent/MSBNK-AGILENT-'+r.id+'.txt';
const nRange = v => Math.round(v*100);
const selected = (v,k) => v===k?'selected':'';
const check = v => v?'checked':'';
const modes = () => `<div class="tabs"><button data-a="clean" class="${state.drop?'':'on'}">原始谱图</button><button data-a="drop" class="${state.drop?'on':''}">移除最强峰</button></div>`;
const go = (p) => { if(location.hash==='#'+p) draw(); else location.hash=p; };
const opt = () => `<select aria-label="评分模型" id="model">${keys.map(k=>`<option value="${k}" ${selected(k,state.model)}>${names[k]}${k===RUN.winner?'  ·  入选':''}</option>`).join('')}</select>`;
function altered(q){
  if(!state.drop) return q;
  const peak=q.peaks.reduce((a,b)=>a[1]>=b[1]?a:b);
  return {...q,peaks:q.peaks.filter(p=>p!==peak)};
}
function assess(ranked,k){
  const best=ranked[0],gap=best.score-(ranked[1]?.score||0);
  const unique=gap>1e-9;
  const enough=(!state.floor||best.score>RUN.floors[k]+1e-9);
  return {best,gap,unique,enough,accept:unique && enough && gap+1e-9>=state.margin};
}
function evaluate(){
  const result={};
  for(const k of keys) result[k]={hits:0,accepted:0,bad:0,openBad:0,rows:[]};
  cases.forEach(({q,ce,truth,refs})=>{
    const query=altered(q);
    const evidence=refs.map(r=>({id:r.id,...Engine.features(query.peaks,r.peaks)}));
    for(const k of keys){
      const ranks=evidence.map(r=>({id:r.id,score:Engine.score(RUN.models[k],r.x)}))
                         .sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
      const c=assess(ranks,k),o=assess(ranks.filter(r=>r.id!==truth.id),k);
      const hit=c.unique && c.best.id===truth.id, r=result[k];
      r.hits+=Number(hit);r.accepted+=Number(c.accept);
      r.bad+=Number(c.accept&&!hit);r.openBad+=Number(o.accept);
      r.rows.push({query:q.id,ce,target:truth.id,top:c.unique?c.best.id:null,hit,accepted:c.accept,
                   gap:c.gap,score:c.best.score,openAccepted:o.accept,openGap:o.gap,openScore:o.best.score});
    }
  });
  return result;
}

function policy(inLab){
  return `<div class="card side policy">
    <div class="between"><h2>复核规则</h2>${link('重置','reset')}</div>
    <label class="param" for="margin">最低分差 <output id="mv">${fmt(state.margin,2)}</output></label>
    <input type="range" aria-label="最低分差" min="0" max="100" step="1" id="margin" value="${nRange(state.margin)}">
    <label class="param">启用开发集分数门槛 <input id="floor" type="checkbox" ${check(state.floor)}></label>
    ${inLab?`<label class="param">移除正确候选 <input id="open" type="checkbox" ${check(state.open)}></label>
    <label class="param">移除查询最强峰 <input id="drop" type="checkbox" ${check(state.drop)}></label>`:''}
    <p>${state.floor?(inLab?'当前模型还需超过 '+fmt(RUN.floors[state.model])+'。':'每个模型采用各自的分数门槛。')+'门槛取开发集错误候选最高分的第 95 百分位。':'第一名与第二名的分差低于门槛时转交复核。并列或无共享峰时始终复核。'}</p>
  </div>`;
}
function lab(){
  const c=cases[state.index],q=altered(c.q);
  const refs=c.refs.filter(r=>!state.open||r.id!==c.truth.id);
  const ranks=Engine.rank(q,refs,RUN.models[state.model]);
  const chosen=ranks.find(r=>r.id===state.ref)||ranks[0],ref=byId[chosen.id];
  if(chosen.id!==state.ref)state.ref=null;
  current={q,c,ranks,chosen,ref};
  const headline=`<div class="heading"><div><h1>跨条件谱图检索</h1>
    <p>MassBank · Agilent　/　63 张实测谱图 · 126 次检索</p></div>
    <div class="toolbar">
    <button class="ex" data-a="example"><svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" fill="none" stroke-width="1.8"><circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5M10.5 6.5v5m0 1.5v1.5"/></svg>高分误判</button>
    <button data-a="picker">切换案例　⌄</button><div class="pager"><button data-a="prev" aria-label="上一例">❮</button><button data-a="picker" aria-label="案例编号">${String(state.index+1).padStart(3,'0')} <span class="muted">/ 126</span></button><button data-a="next" aria-label="下一例">❯</button></div></div></div>`;
  const chart=`<article class="card chart"><div class="charthead">
    <div class="between"><div class="line"><div class="samp">${short(q.name)}</div>${tag(q.adduct,'blue')}${state.drop?tag('去峰模拟','amber'):''}${state.open?tag('库外模拟','amber'):''}</div>
    <div class="tabs"><button data-a="sqrt" class="${state.scale==='sqrt'?'on':''}">√ 强度</button><button data-a="raw" class="${state.scale==='raw'?'on':''}">线性</button></div></div>
    <div class="legend"><span><i class="dot"></i>查询谱 <b class="mono">${q.id}</b> · CE ${q.ce}</span>
    <span><i class="dot alt"></i>参考谱 <b class="mono">${ref.id}</b> · CE ${ref.ce}</span></div></div>
    <div class="plot" id="plot"><svg id="svg" role="img" aria-label="镜像谱图，上方蓝色为查询，下方橙色为选中参考谱"></svg><div id="hint" hidden></div></div>
    <div class="figfoot"><span>匹配峰 <strong>${chosen.pairs.length} 对</strong></span><span>质量容差 <strong>±0.01 Da</strong></span><span>当前参考 <strong>${short(ref.name)}</strong></span><a target="_blank" rel="noopener" href="${source(ref)}">原始记录 ↗</a><button class="link" data-a="share">复制案例链接</button></div></article>`;
  const active=Math.max(4,ranks.findIndex(r=>r.id===chosen.id)+1);
  if(active>4)state.all=true;
  const selectedRows=(state.all?ranks:ranks.slice(0,active));
  const list=`<article class="card list">
    <div class="between listhead"><div class="line"><h2>候选排名</h2>${tag(ranks.length+' 条')}</div>${link(state.all?'收起列表 ↑':'查看全部 ↓','all')}</div>
    <div class="scroll"><table><thead><tr><th>排名</th><th>化合物</th><th>匹配分数</th><th>共享峰</th><th>谱图编号</th><th>真实标签</th></tr></thead>
    <tbody>${selectedRows.map((r,i)=>`<tr class="click ${r.id===chosen.id?'sel':''}" data-a="ref" data-v="${r.id}">
    <td class="mono">${String(i+1).padStart(2,'0')}</td><td><button class="trunc" title="${esc(byId[r.id].name)}">${short(byId[r.id].name)}</button></td><td class="mono">${fmt(r.score)}</td>
    <td>${r.pairs.length}</td><td class="mono muted">${r.id}</td><td>${r.id===c.truth.id?tag('同一化合物','green'):'<span class="muted">不同</span>'}</td></tr>`).join('')}</tbody></table></div>
    <div class="cardfoot">点选候选行可切换镜像图中的参考谱。判读始终基于前两名。<a href="${source(q)}" target="_blank" rel="noopener">查询谱来源 ↗</a></div>
    </article>`;
  $('lab').innerHTML=headline+`<div class="grid"><div class="stack">${chart}${list}</div>
    <div class="stack"><article class="card side verdict"><div class="between"><h2>模型判读</h2><div id="verdict"></div></div>
    ${opt()}<div id="summary"></div></article>${policy(true)}</div></div>`;
  summary();plot();
}
function summary(){
  const {c,q,ranks}=current;
  const {best,gap,unique,enough,accept}=assess(ranks,state.model);
  const correct=!state.open&&best.id===c.truth.id&&unique;
  const status=accept?(correct?tag('匹配正确','green'):tag('错误接收','red')):tag('需复核','amber');
  $('verdict').innerHTML=status;
  const message=state.open?`已移除真实参考谱 ${c.truth.id}。此时接受任何候选都会造成误判。`:
    !unique?'没有唯一的最高分，模型无法作出可靠排序。':
    correct?`首选与查询谱属于同一化合物，${best.pairs.length} 对峰在容差内重合。`:
    `首选与真实标签不符。正确参考谱为 ${c.truth.id}，排名第 ${ranks.findIndex(r=>r.id===c.truth.id)+1}。 `;
  $('summary').innerHTML=`<div class="gap-label">首选匹配分数</div><div class="score">${fmt(best.score)}</div>
    ${ranks.slice(0,2).map((r,i)=>`<div class="metricline"><span>${r.id}</span><div class="track ${i?'alt':''}"><i style="width:${100*r.score}%"></i></div><span>${fmt(r.score)}</span></div>`).join('')}
    <div class="between sub"><span>前两名分差</span><b class="mono">${fmt(gap)}</b></div>
    <div class="sidebox"><h3>${accept?'规则接受首选':!unique?'证据不足':!enough?'首选未过分数门槛':'分差过小，暂不接受'}</h3><p>${message}</p>
    ${q.id==='AG000060'&&c.ce===20&&!state.drop&&!state.open?'<p>两名候选都与查询共享 m/z 194.9177 的主峰。高相似度无法区分这两种化合物。</p>':''}
    <div style="margin-top:13px">${link('查看全部模型表现 →','evaluate')}</div></div>`;
}
function plot(){
  const {q,ref}=current, parent=$('plot'),svg=$('svg');
  const w=parent.clientWidth,h=parent.clientHeight;
  if(!w||!h) return;
  const small=w<500,left=small?35:46,right=w-(small?12:20),base=h-29,mid=base/2+4,amp=mid-29;
  const peaks=[q.peaks,ref.peaks],masses=peaks.flat().map(p=>p[0]);
  const lo=Math.max(0,Math.min(...masses)),hi=Math.max(...masses);
  const unit=(hi-lo)/(small?4:8), step=[1,2,5,10,20,25,50,100,200,500].find(i=>i>=unit)||100;
  const first=Math.max(0,Math.floor((lo-.25*step)/step)*step),last=Math.ceil((hi+.25*step)/step)*step;
  const x=m=>left+(m-first)/(last-first)*(right-left);
  let art='',points=[];
  const line=(x1,y1,x2,y2,col,weight=1,dash='')=>`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="${weight}" ${dash?'stroke-dasharray="'+dash+'"':''}/>`;
  const label=(x,y,s,col='#7b869b',anchor='middle',cls='')=>`<text x="${x}" y="${y}" fill="${col}" text-anchor="${anchor}" class="${cls}">${s}</text>`;
  for(let m=first;m<=last;m+=step) {
    art+=line(x(m),mid-amp,x(m),mid+amp,'#edf0f6',1,'3 4')+label(x(m),base+10,m);
  }
  art+=label(right,base+25,'m/z','#637085','end');
  for(let i=-4;i<=4;i++){
    const p=mid+i*amp/4;
    art+=line(left,p,right,p,i===0?'#aeb9cf':'#e9edf5',1,i===0?'':'3 3')+label(left-9,p+4,Math.abs(i*25),'#8390a4','end');
  }
  art+=label(left-8,13,'%', '#8390a4','end');
  peaks.forEach((list,k)=>{
    const color=k?'#e57538':'#4057df',sign=k?1:-1,max=Math.max(...list.map(p=>p[1]));
    const pts=list.map(([mz,v])=>{
      const a=v/max;
      return {mz,v,percent:100*a,x:x(mz),y:mid+sign*amp*(state.scale==='sqrt'?Math.sqrt(a):a),k};
    });
    points.push(...pts);
    for(const p of pts) art+=line(p.x,mid,p.x,p.y,color,small?2.1:2.8);
    const seen=[];
    for(const p of pts.slice().sort((a,b)=>b.v-a.v)){
      const tx=Math.max(left+17,Math.min(right-18,p.x)),ty=p.y+sign*13+4;
      if(seen.length>=(small?3:5)||Math.abs(p.y-mid)<25||seen.some(pt=>Math.abs(pt-tx)<(small?50:66)))continue;
      seen.push(tx);art+=label(tx,ty,fmt(p.mz,2),color,'middle','plabel');
    }
  });
  svg.setAttribute('viewBox',`0 0 ${w} ${h}`);svg.innerHTML=art;

  const hint=$('hint');
  svg.onpointermove=svg.onpointerdown=e=>{
    const box=svg.getBoundingClientRect(),mx=e.clientX-box.left,my=e.clientY-box.top;
    const nearest=points.filter(p=>p.k===Number(my>mid)).sort((a,b)=>Math.abs(a.x-mx)-Math.abs(b.x-mx))[0];
    if(!nearest||Math.abs(nearest.x-mx)>16){hint.hidden=true;return;}
    hint.hidden=false;hint.innerHTML=`m/z ${fmt(nearest.mz,5)}<br>相对强度 ${fmt(nearest.percent,2)}%`;
    hint.style.left=Math.max(0,Math.min(w-hint.offsetWidth,mx+12))+'px';
    hint.style.top=Math.min(h-hint.offsetHeight,Math.max(0,my-58))+'px';
  };
  svg.onpointerleave=()=>{hint.hidden=true;};
}
function evaluation(){
  $('eval').innerHTML=`<div class="heading"><div><h1>模型评测</h1><p>Agilent · 20 种化合物 · 6 个方向 · 1,566 对谱图</p></div>${modes()}</div>
    <div class="grid"><div class="stack" id="findings"></div><div class="stack">${policy(false)}
    <div class="card side"><h2>对照实验</h2><p>仅用前体 m/z，取 ±0.01 Da 内唯一候选，原始集命中 <b>${RUN.audit.clean.mass}/126</b>。这个小库的前体质量区分度很高。</p>
    <p>主测试隐藏前体字段，仅比较峰表。峰表中可能仍有前体峰。所有模型都在同来源、同极性的候选中检索。</p>
    <p>库外测试只移除本次正确候选，以检验系统何时应该拒绝。去峰是模拟扰动。</p></div></div></div>`;
  findings();
}
function findings(){
  const r=evaluate(),k=state.model,t=r[k],n=cases.length;
  const m=RUN.audit[state.drop?'drop':'clean'].metrics[k];
  const tile=(heading,num,den,text)=>`<div class="card tile"><small>${heading}</small><strong>${num}<span> / ${den}</span></strong><div class="sub">${text}</div></div>`;
  const col=(v)=>`<div class="hbar"><div class="track"><i style="width:${v/n*100}%"></i></div>${v}</div>`;
  const danger=t.rows.findIndex(x=>x.openAccepted);
  const issue=t.rows.findIndex(x=>!x.hit);
  const h=r.cosine.hits;
  const comparison=k==='cosine'
    ? `<h2>余弦基线的误判</h2><p>首位未命中 ${n-h} 次。点选其他评分方法后，可以检查它纠正了多少次误判，又新增了多少次错误。</p>`
    : `<h2>${names[k]} 与 Cosine 的逐例对照</h2><p>纠正 ${m.fixes} 次，新增 ${m.losses} 次错误。首位命中率相差 ${fmt((t.hits-h)/n*100,2)} 个百分点，按查询化合物聚类的 95% 自助区间为 [${fmt(m.ci[0],2)}, ${fmt(m.ci[1],2)}] 个百分点。</p>`;
  $('findings').innerHTML=`<div class="tiles">
  ${tile('首位命中',t.hits,n,pct(t.hits,n)+' · 排名')}
  ${tile('库内接收',t.accepted,n,'其中 '+t.bad+' 次误接收')}
  ${tile('库外误接收',t.openBad,n,pct(t.openBad,n)+' ↓')}</div>
  <article class="card"><div class="between listhead"><h2>同一批查询，七种评分方法</h2><span class="sub small-hide">点选模型查看结果</span><span class="sub mobile">左右滑动</span></div>
  <div class="scroll"><table><thead><tr><th>评分方法</th><th>首位命中 / 126</th><th>库内接收</th><th>接收中错误</th><th>库外误接收</th></tr></thead><tbody>
  ${keys.map(key=>`<tr class="click ${k===key?'sel':''}" data-a="choose" data-v="${key}"><td><button>${names[key]}${key===RUN.winner?' '+tag('入选','blue'):''}</button></td><td>${col(r[key].hits)}</td><td>${r[key].accepted}</td><td>${r[key].bad}</td><td>${r[key].openBad}</td></tr>`).join('')}
  </tbody></table></div><div class="cardfoot">同一分差在不同模型上含义不同。分数未经概率校准，横向比较应看命中与误接收次数。</div></article>
  <article class="card pad details">${comparison}
  <div class="note space">${state.drop?'本轮模拟从每张查询谱移除最强峰，参考谱保持原样。观察弱峰能否支持检索。':'原始谱图上的首位命中相同，出错的案例可能不同。请同时检查库外误接收和转交人工复核的数量。'} 当前规则会把 ${n-t.accepted} 次库内查询交给人工复核。</div>
  <div class="line" style="margin-top:14px;gap:22px">${issue>=0?link('查看首位未命中 →','miss',issue):''}${danger>=0?link('查看库外误接收 →','bad',danger):''}</div>
  </article>`;
}
function loop(){
  const stress=state.stress||false;
  let incumbent=RUN.trace[0];
  const tr=RUN.trace.map(row=>{
    const clean=row.clean-incumbent.clean,drop=row.drop-incumbent.drop;
    const promoted=stress?(drop>=2&&clean>=-6):(clean+drop>=2&&clean>=-1);
    if(promoted)incumbent=row;
    return {...row,delta:{clean,drop},promoted};
  });
  const n=RUN.n,chosen=incumbent.model;
  const a=RUN.audit.clean.metrics[chosen],b=RUN.audit.drop.metrics[chosen];
  $('loop').innerHTML=`<div class="heading"><div><h1>迭代记录</h1><p>从开发集误判到模型入选 · Python 训练记录回放</p></div>
    <button class="primary" data-a="use" data-v="${chosen}">用当前模型检索 →</button></div>
    <div class="grid"><div class="stack">
    <article class="card pad details"><div class="between"><h2>训练与选择</h2>${tag('Tübingen · 128 张谱图','blue')}</div>
    <p>把 31 种化合物分成三折。每一折的验证查询及候选库都与训练化合物隔离。对 254 次可检索查询，分别评估原始谱图和移除最强峰两种条件。</p>
    <div class="line" style="margin-top:14px"><div class="tabs"><button data-a="standard" class="${stress?'':'on'}">默认规则</button><button data-a="stress" class="${stress?'on':''}">假设更重视去峰表现</button></div></div>
    <div class="note space"><b>替换规则</b>　${stress?'改为去峰至少多命中 2 次，原始谱图至多少命中 6 次。这是探索性回放，不修改默认结果。':'相对当时的入选模型，两种条件合计至少多命中 2 次，且原始条件至多少命中 1 次。顺序固定，外部数据不参与选择。'}</div></article>
    <article class="card"><div class="listhead"><h2>候选模型的替换过程</h2></div>
    <div class="scroll"><table><thead><tr><th>顺序</th><th>候选</th><th>原始 / ${n}</th><th>去峰 / ${n}</th><th>原始 / 去峰增减</th><th>决策</th></tr></thead>
    <tbody>${tr.map((row,i)=>`<tr class="${row.model===chosen?'sel':''}"><td class="mono">0${i+1}</td><td>${names[row.model]}</td><td>${row.clean}</td><td>${row.drop}</td><td>${i?[row.delta.clean,row.delta.drop].map(x=>(x>0?'+':'')+x).join(' / '):'—'}</td><td>${!i?tag('初始'):row.promoted?tag('替换','green'):tag('保留原模型')}</td></tr>`).join('')}</tbody></table></div>
    <div class="cardfoot">每行只和上一轮保留的模型比较。绿色标记代表当轮发生替换，蓝色行是最终选择。</div></article>
    <article class="card pad details"><h2>误判如何进入下一轮训练</h2>
    <p>先用原始谱图的 11 项匹配特征训练逻辑回归。它给原始和去峰训练查询打分，找到得分达到或超过正确答案的最高分错误候选。回放时同时提高该候选和正确答案的权重，再分别训练逻辑回归与单隐藏层神经网络。</p>
    <p>使用全部开发数据重新训练时，触发了 <b>${RUN.replayed}</b> 次难例回放。默认选中 <b>${names[RUN.winner]}</b>。去峰优先时，难例回放以原始少命中 6 次换取去峰多命中 2 次。</p>
    <details><summary>检查默认逻辑回归的权重</summary><p>以下参数直接用于浏览器推理。各特征有相关性，系数不能解释为因果效应。</p>
    <div class="scroll"><table><thead><tr><th>特征</th><th>变量名</th><th>权重</th></tr></thead><tbody>${RUN.models.linear.layers[0].w.map((v,i)=>`<tr><td>${labels[i]}</td><td class="mono">${RUN.features[i]}</td><td class="mono">${fmt(v[0],5)}</td></tr>`).join('')}<tr><td>截距</td><td>bias</td><td class="mono">${fmt(RUN.models.linear.layers[0].b[0],5)}</td></tr></tbody></table></div></details></article>
    </div><div class="stack"><article class="card side"><div class="line"><h2>外部复评</h2>${tag('Agilent','blue')}</div>
    <p><b>${names[chosen]}</b></p><div class="score" style="margin-top:10px">${a.hits} / ${RUN.audit.clean.n}</div><p>原始谱图上，较余弦基线纠正 ${a.fixes} 次，新增 ${a.losses} 次错误。去峰后命中 ${b.hits} 次，余弦基线为 ${RUN.audit.drop.metrics.cosine.hits} 次。</p>
    <p>入选只代表通过内部比较。样本量有限，库外误接收风险仍高，尚无依据自动放行。</p>
    <div class="sidebox">${link('查看复评结果 →','evaluate')}</div></article>
    <article class="card side"><h2>复现实验</h2><p>数据来自 MassBank 的两组实测参考谱。固定数据版本和模型种子，训练、选型及导出均可在本机运行。</p>
    <div class="sidebox"><span class="sub">数据 SHA-256</span><div class="mono sub" style="overflow-wrap:anywhere;margin:5px 0 14px">${RUN.sha256}</div>
    <a href="https://github.com/Chenxiao-Tian/spectraloop#reproduce" target="_blank" rel="noopener">代码与复现说明 ↗</a></div></article>
    </div></div>`;
}

function draw(){
  page=location.hash.slice(1);
  if(!['lab','eval','loop'].includes(page))page='lab';
  for(const k of ['lab','eval','loop']){ $(k).hidden=k!==page; if(k!==page)$(k).replaceChildren(); }
  document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.dataset.page===page));
  ({lab,eval:evaluation,loop})[page]();
}
function pick(index,open=false){
  state.index=(index+cases.length)%cases.length;
  state.ref=null;state.open=open;state.all=false;
  go('lab');window.scrollTo(0,0);
}
function showChoices(){
  const s=$('search').value.trim().toLowerCase();
  $('choices').innerHTML=cases.map(({q,ce},i)=>{
    if(!(q.name+' '+q.id).toLowerCase().includes(s))return '';
    return `<button data-a="case" data-v="${i}"><span class="trunc">${short(q.name)}</span><span class="mono">${q.id} · ${q.ce} → ${ce} ${q.mode}</span></button>`;
  }).join('')||'<p>没有匹配的案例</p>';
}
$('search').oninput=showChoices;
function save(){
  const obj={study:'SpectraLoop',source:'MassBank • CC BY • Lege S & Zwiener C, Rennie E & McEachran A',
             repository:'https://github.com/Chenxiao-Tian/spectraloop',settings:{...state},page,
             query:cases[state.index].q.id,targetCE:cases[state.index].ce,
             run:RUN,externalAtCurrentSettings:evaluate()};
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}));
  a.download='SpectraLoop-'+(state.drop?'stress':'original')+'.json';
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
  notify('已生成含逐例结果的 JSON 报告');
}
$('export').onclick=save;
document.addEventListener('click',e=>{
  const t=e.target.closest('[data-a]');if(!t)return;
  const v=t.dataset.v,a=t.dataset.a;
  switch(a){
    case 'share':return share();
    case 'prev':return pick(state.index-1,state.open);
    case 'next':return pick(state.index+1,state.open);
    case 'picker':$('search').value='';showChoices();$('picker').showModal();$('search').focus();return;
    case 'close':$('picker').close();return;
    case 'case':$('picker').close();return pick(+v,state.open);
    case 'example':state.model='cosine';state.drop=state.floor=false;state.margin=0.05;return pick(locate('AG000060',20));
    case 'all':state.all=!state.all;if(!state.all)state.ref=null;break;
    case 'ref':state.ref=v;break;
    case 'clean':case 'drop':state.drop=a==='drop';state.ref=null;break;
    case 'raw':case 'sqrt':state.scale=a;break;
    case 'reset':state.margin=RUN.margin;state.floor=state.open=state.drop=false;state.ref=null;break;
    case 'choose':state.model=v;state.ref=null;break;
    case 'evaluate':if(page==='loop')state.model=state.stress?'replay':RUN.winner;return go('eval');
    case 'miss':return pick(+v);
    case 'bad':return pick(+v,true);
    case 'stress':case 'standard':state.stress=a==='stress';break;
    case 'use':state.model=v;state.ref=null;state.drop=state.open=false;return go('lab');
    default:return;
  }
  draw();
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.id==='model')state.model=t.value;
  else if(['drop','floor','open'].includes(t.id))state[t.id]=t.checked;
  else return;
  state.ref=null;draw();
});
document.addEventListener('input',e=>{
  if(e.target.id!=='margin')return;
  state.margin=+e.target.value/100;$('mv').textContent=fmt(state.margin,2);
  if(page==='lab')summary();else findings();
});
window.addEventListener('hashchange',()=>{window.scrollTo(0,0);draw();});
window.addEventListener('resize',()=>{if(page==='lab')plot();});
draw();
})();
