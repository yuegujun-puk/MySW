// Shared by chat and forum. Read only the active studio profile at request time.
(() => {
  const instruction = '\n用户要图或画面确实有助于表达时，可以在正常回复后另起一行写 [[draw:简短具体的画面描述]]，系统会生成图片。每次最多一个，不必每次配图。只描述画面，不含隐私、密钥、网址或原始对话。';
  function split(text, enabled) {
    if (!enabled || typeof text !== 'string') return { text };
    let prompt = '';
    const clean = text.replace(/^[ \t]*\[\[draw[:：]([^\n]*?)\]\][ \t]*$/gim, (_, s) => {
      if (!prompt) prompt = s.trim().slice(0, 900);
      return '';
    });
    return clean === text ? {text} : { text: clean.trim() || '（配图）', prompt };
  }
  function size({ratio = 'auto', resolution = 'auto', customSize, model}) {
    if (resolution === 'custom') {
      const dims = String(customSize).trim().split(/\s*[x×*]\s*/i).map(Number);
      if (dims.length !== 2 || !dims.every(n => Number.isInteger(n) && n >= 256 && n <= 8192)) throw Error('请检查工作室自定义尺寸');
      return dims.join('x');
    }
    if (ratio === 'auto' && resolution === 'auto') return;
    const [w,h] = (ratio === 'auto' ? '1:1' : ratio).split(':').map(Number);
    if (['2k','4k'].includes(resolution)) {
      const scale = (resolution === '2k' ? 2048 : 4096) / Math.max(w,h);
      return [w,h].map(n => Math.round(n*scale/8)*8).join('x');
    }
    if (/dall-e-3/i.test(model)) return ['16:9','21:9'].includes(ratio) ? '1792x1024' : ratio === '9:16' ? '1024x1792' : '1024x1024';
    return w > h ? '1536x1024' : w < h ? '1024x1536' : '1024x1024';
  }
  function source(json) {
    const msg = json.choices?.[0]?.message;
    const items = [json.data?.[0], msg?.images?.[0], ...[msg?.content].flat(), ...(json.candidates?.[0]?.content?.parts || [])];
    for (const item of items) {
      if (!item) continue;
      const inline = item.inlineData || item.inline_data;
      const data = inline?.data || item.b64_json;
      if (data) return `data:${inline?.mimeType || inline?.mime_type || 'image/png'};base64,${data}`;
      const raw = item.url || item.image_url?.url || item.image_url || item.text || item;
      if (typeof raw !== 'string') continue;
      const url = raw.match(/!\[[^\]]*\]\(([^)]+)\)/)?.[1] || raw.trim();
      if (/^(https:\/\/|data:image\/(png|jpeg|webp|gif);base64,)/i.test(url)) return url;
    }
    throw Error('接口未返回图片');
  }
  async function generate(prompt, notify) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 150000);
    try {
      const cfg = JSON.parse(localStorage.getItem('mySwImageStudio.settings.v1') || '{}');
      const {format, ratio = 'auto', resolution, quality} = cfg;
      const model = cfg.model?.trim(), key = cfg.rememberKey === false ? '' : cfg.key?.trim();
      if (!cfg.base || !model || !['images','chat','gemini'].includes(format)) throw Error('请先配置生图工作室');
      const url = new URL(cfg.base);
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw Error('请检查工作室 HTTPS 根地址');
      const headers = {'Content-Type':'application/json'};
      if (key) headers[format === 'gemini' ? 'x-goog-api-key' : 'Authorization'] = format === 'gemini' ? key : 'Bearer '+key;
      const path = {images:'/images/generations',chat:'/chat/completions',gemini:`/models/${encodeURIComponent(model)}:generateContent`};
      url.pathname = url.pathname.replace(/\/+$/, '') + path[format];
      let body;
      if (format === 'images') body = {model,prompt,n:1,size:size(cfg),quality:quality === 'auto' ? undefined : quality};
      if (format === 'chat') body = {model,stream:false,messages:[{role:'user',content:prompt+(ratio === 'auto' ? '' : '\n画幅比例：'+ratio)}]};
      if (format === 'gemini') {
        const generationConfig = {responseModalities:['TEXT','IMAGE']}, imageConfig = {};
        if (ratio !== 'auto') imageConfig.aspectRatio = ratio;
        if (['1k','2k','4k'].includes(resolution)) imageConfig.imageSize = resolution.toUpperCase();
        if (Object.keys(imageConfig).length) generationConfig.imageConfig = imageConfig;
        body = {contents:[{parts:[{text:prompt}]}], generationConfig};
      }
      notify('正在生成配图…');
      const opts = {signal:ctl.signal,credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'};
      const res = await fetch(url,{...opts,method:'POST',headers,body:JSON.stringify(body)});
      if (!res.ok) throw Error('HTTP '+res.status+'，请检查工作室配置和已保存的 Key');
      const src = source(await res.json());
      if (/^https:\/\//i.test(src)) return src;
      if (!/^data:image\/(png|jpeg|webp|gif);base64,/i.test(src)) throw Error('图片格式不支持');
      // Keep localStorage-backed threads and forum records small.
      const img = new Image(); img.src = src; await img.decode();
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 960 / Math.max(img.width,img.height));
      canvas.width = Math.round(img.width*scale); canvas.height = Math.round(img.height*scale);
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
      return canvas.toDataURL('image/webp',0.8);
    } catch (e) {
      notify('配图失败：'+(ctl.signal.aborted ? '请求超时' : e.constructor === Error ? e.message : '请检查生图工作室配置和网络'));
      return '';
    } finally { clearTimeout(timer); }
  }
  window.ConversationArt = {instruction,split,generate};
})();
