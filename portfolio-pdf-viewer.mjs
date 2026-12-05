import {getDocument, GlobalWorkerOptions} from './vendor/pdfjs/pdf.min.mjs';

GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs',import.meta.url).href;
const asset = file => new URL('./vendor/pdfjs/'+file,import.meta.url).href;
const dialog = document.querySelector('#document-dialog');
const status = dialog.querySelector('.document-status');
const viewport = dialog.querySelector('.document-viewport');
const sheet = dialog.querySelector('.document-sheet');
const canvas = sheet.querySelector('canvas');
const links = sheet.querySelector('.document-links');
const input = dialog.querySelector('#document-page');
const total = dialog.querySelector('#document-count');
const prev = dialog.querySelector('#document-prev');
const next = dialog.querySelector('#document-next');
let loading, pdf, renderTask, documentVersion=0, pageVersion=0, page=1, drawnSize;

function contentSize() {
  const style = getComputedStyle(viewport);
  return {
    width:viewport.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-1,
    height:viewport.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom)-1
  };
}

function showStatus(message) {
  status.hidden = !message;
  status.textContent = message;
}
function updateControls() {
  input.value = page;
  input.max = pdf?.numPages || 1;
  input.disabled = !pdf;
  total.textContent = pdf ? '/ '+pdf.numPages : '';
  prev.disabled = !pdf || page===1;
  next.disabled = !pdf || page===pdf.numPages;
}
function controlsLink(anchor, annotation, doc) {
  if (annotation.dest) {
    anchor.href = '#';
    anchor.addEventListener('click', async e=>{
      e.preventDefault();
      const dest = typeof annotation.dest==='string' ? await doc.getDestination(annotation.dest) : annotation.dest;
      if(!dest || pdf!==doc) return;
      const index = typeof dest[0]==='number' ? dest[0] : await doc.getPageIndex(dest[0]);
      if(pdf===doc) changePage(index+1);
    });
  } else if (annotation.url && /^(https?:|mailto:|tel:)/.test(annotation.url)) {
    anchor.href=annotation.url;
    anchor.target='_blank';
    anchor.rel='noopener noreferrer';
    const url = new URL(annotation.url);
    const host = new URL('https://wanghyesung.github.io/').host;
    if (url.host===host && (/^#(?:video|document)-/.test(url.hash) || url.hash==='#videos')) {
      anchor.target='_self';
      anchor.href=url.hash;
      anchor.addEventListener('click',()=>dialog.close());
    }
  } else return false;
  anchor.setAttribute('aria-label', annotation.titleObj?.str || annotation.altText || (annotation.dest?'문서 내 링크':'PDF 링크'));
  return true;
}
async function drawPage() {
  if(!pdf) return;
  const doc = pdf;
  const draw = ++pageVersion;
  const oldRender = renderTask;
  if(oldRender) {
    oldRender.cancel();
    try {await oldRender.promise;} catch {}
  }
  if(draw!==pageVersion) return;
  const size=contentSize();
  if(size.width<=0 || size.height<=0) return;
  drawnSize=size;
  sheet.setAttribute('aria-busy','true');
  try {
    const pdfPage=await doc.getPage(page);
    if(draw!==pageVersion) return;
    const natural=pdfPage.getViewport({scale:1});
    const view=pdfPage.getViewport({scale:Math.min(1.5,size.width/natural.width,size.height/natural.height)});
    const pixelRatio=Math.min(window.devicePixelRatio||1,2);
    canvas.width=Math.ceil(view.width*pixelRatio);
    canvas.height=Math.ceil(view.height*pixelRatio);
    sheet.style.width=view.width+'px';
    sheet.style.height=view.height+'px';
    canvas.setAttribute('aria-label',dialog.querySelector('h2').textContent+' '+page+'쪽');
    links.replaceChildren();
    renderTask = pdfPage.render({canvas,viewport:view,transform:pixelRatio===1?null:[pixelRatio,0,0,pixelRatio,0,0]});
    await renderTask.promise;
    if(draw!==pageVersion) return;
    showStatus('');
    for (const annotation of await pdfPage.getAnnotations({intent:'display'})) {
      if(draw!==pageVersion) return;
      if(annotation.subtype!=='Link' || !annotation.rect) continue;
      const [x1,y1,x2,y2]=view.convertToViewportRectangle(annotation.rect);
      const link=document.createElement('a');
      if(!controlsLink(link,annotation,doc)) continue;
      Object.assign(link.style,{left:Math.min(x1,x2)+'px',top:Math.min(y1,y2)+'px',width:Math.abs(x2-x1)+'px',height:Math.abs(y2-y1)+'px'});
      links.append(link);
    }
  } catch(error) {
    if(draw===pageVersion && error.name!=='RenderingCancelledException') showStatus('페이지를 불러오지 못했습니다.');
  } finally {
    if(draw===pageVersion) sheet.setAttribute('aria-busy','false');
  }
}
function changePage(value) {
  if(!pdf || !Number.isFinite(value)) return;
  page=Math.min(pdf.numPages, Math.max(1, Math.trunc(value)));
  updateControls();
  drawPage();
}
export function closePdf() {
  documentVersion++;
  pageVersion++;
  renderTask?.cancel();
  loading?.destroy().catch(()=>{});
  loading=null;
  pdf=null;
  page=1;
  drawnSize=null;
  canvas.width=1;
  canvas.height=1;
  sheet.style.width='0';
  sheet.style.height='0';
  sheet.setAttribute('aria-busy','false');
  links.replaceChildren();
  updateControls();
}
export async function openPdf(file) {
  closePdf();
  const version = ++documentVersion;
  showStatus('문서를 불러오는 중입니다.');
  loading = getDocument({
    url: new URL(file.file,location.href).href,
    cMapUrl:asset('cmaps/'), cMapPacked:true,
    standardFontDataUrl:asset('standard_fonts/'), wasmUrl:asset('wasm/'), isEvalSupported:false
  });
  try {
    const doc=await loading.promise;
    if(version!==documentVersion) return;
    pdf=doc;
    changePage(1);
  } catch {
    if(version===documentVersion) showStatus('PDF 미리보기를 불러오지 못했습니다. 다운로드로 문서를 확인할 수 있습니다.');
  }
}
prev.addEventListener('click',()=>changePage(page-1));
next.addEventListener('click',()=>changePage(page+1));
input.addEventListener('change',()=>changePage(input.valueAsNumber));
dialog.addEventListener('keydown',e=>{
  if(e.target===input || (e.key!=='ArrowLeft'&&e.key!=='ArrowRight')) return;
  e.preventDefault();
  changePage(page+(e.key==='ArrowLeft'?-1:1));
});
new ResizeObserver(()=>{
  if(!pdf || !dialog.open) return;
  const size=contentSize();
  if(drawnSize && size.width===drawnSize.width && size.height===drawnSize.height) return;
  drawPage();
}).observe(viewport);
