const brushLibrary = { photoshop: [], sai: [], procreate: [], custom: [] };
let brushSource = 'photoshop';
let brushLoadError = false;
const clampBrush = (number, min, max) => Math.min(max, Math.max(min, number));
const pressureOn = (...settings) => settings.some(setting => setting?.control === 'pen pressure');

function brushPressure(preset, pressure, isPen) {
  if (!isPen) return {scale:1, alpha:1};
  const p = clampBrush(pressure, .04, 1);
  // Flow controls the strength of each stamp; overlapping stamps build up the stroke.
  return {
    scale: Number.isFinite(preset?.pressureSizeAmount)
      ? Math.max(.025,preset.minSize??0,1-preset.pressureSizeAmount+pressureCurve(preset.pressureSizeCurve,p)*preset.pressureSizeAmount)
      : !preset || preset.pressureSize ? Math.max(.12, preset?.minSize??0, p) : 1,
    alpha: (Number.isFinite(preset?.pressureOpacityAmount)
      ? 1-preset.pressureOpacityAmount+pressureCurve(preset.pressureOpacityCurve,p)*preset.pressureOpacityAmount
      : preset?.pressureOpacity ? p : 1) * (preset?.pressureFlow ? p : 1)
  };
}

function abrPresets(bytes) {
  const parsed = agPsd.readAbr(new Uint8Array(bytes), { totalMemoryLimit: 64 * 1024 * 1024 });
  const masks = new Map();
  const samples = new Map(parsed.samples.map(sample => [sample.id, sample]));
  return parsed.brushes.flatMap(brush => {
    const shape = brush.shape;
    const options = brush.toolOptions;
    if (!shape || !['computed', 'sampled'].includes(shape.type)) return [];
    let tip = null;
    if (shape.type === 'sampled') {
      const sample = samples.get(shape.sampledData);
      if (!sample) return [];
      if (!masks.has(sample.id)) {
        const canvas = document.createElement('canvas');
        canvas.width = sample.bounds.w;
        canvas.height = sample.bounds.h;
        const ctx = canvas.getContext('2d');
        const image = ctx.createImageData(canvas.width, canvas.height);
        for (let i = 0; i < sample.alpha.length; i++) image.data[i * 4 + 3] = sample.alpha[i];
        ctx.putImageData(image,0,0);
        canvas.isAlphaMask = true;
        masks.set(sample.id, canvas);
      }
      tip = masks.get(sample.id);
    }
    const hardness = shape.hardness ?? 1;
    return [{
      name: brush.name || 'Photoshop 笔刷', tip, hardness,
      size: Math.round(shape.size || 18), spacing: clampBrush(shape.spacing || brush.spacing || .18, .03, 1),
      roundness: clampBrush(shape.roundness ?? 1, .01, 1), angle: (shape.angle || 0) * Math.PI / 180,
      flipX:shape.flipX, flipY:shape.flipY,
      pressureSize: pressureOn(brush.shapeDynamics?.sizeDynamics, options?.sizeDynamics) || !!options?.usePressureOverridesSize,
      pressureOpacity: pressureOn(brush.transfer?.opacityDynamics, options?.opacityDynamics) || !!options?.usePressureOverridesOpacity,
      pressureFlow: pressureOn(brush.transfer?.flowDynamics, options?.flowDynamics),
      minSize: brush.shapeDynamics?.minimumDiameter ?? 0,
    }];
  });
}

function texturePreset(name, extra) {
  return {name, hardness:1, spacing:.18, roundness:1, angle:0, pressureSize:true, ...extra};
}

function brushImage(src) {
  return new Promise((resolve,reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function selectBrush(preset, resetSize=true) {
  const owner=state.settingsTool,source=brushSource;
  const request = selectBrush.request = Symbol();
  selectBrush.requests ||= {};
  selectBrush.requests[owner]=request;
  try {
    if(preset.compatibility&&!preset.tip){
      preset.tip=await createProcreateTip(preset);
      const preview=document.createElement('canvas');
      preview.width=preview.height=40;
      preview.getContext('2d').drawImage(preset.tip,0,0,40,40);
      preset.imagePreview=preview.toDataURL();
    }
    if (preset.src && !preset.tip) {
      const img = await brushImage(preset.src);
      const mask = document.createElement('canvas');
      mask.width = img.naturalWidth;
      mask.height = img.naturalHeight;
      mask.getContext('2d').drawImage(img,0,0);
      preset.tip = mask;
    }
    if (request !== selectBrush.requests[owner]) return;
    const settings={...(state.toolSettings[owner]||state.toolSettings[state.settingsTool]),
      brushPreset:preset,brushTip:preset.tip||null,brushHardness:preset.hardness,
      brushName:preset.name,source};
    if(resetSize&&preset.size)settings.size=clampBrush(preset.size,1,+$('#sizeRange').max);
    if(resetSize&&preset.compatibility&&owner==='brush'){
      settings.opacity=clampBrush(preset.defaultOpacity,.01,1);
      settings.smooth=clampBrush(preset.defaultSmooth,0,1);
    }
    state.toolSettings[owner]=settings;
    if(owner===state.settingsTool){
      for(const key of toolSettingKeys)state[key]=settings[key];
      brushSource=source;updateBrushControls();rememberToolSettings();
    }
  } catch (err) {
    console.error(err);
    if (request === selectBrush.requests[owner] && owner === state.settingsTool) toast('这张笔尖图无法载入');
  }
}

function renderBrushLibrary() {
  for (const tab of $$('[data-brush-source]')) tab.setAttribute('aria-pressed', tab.dataset.brushSource === brushSource);
  const list = $('#brushList');
  list.replaceChildren();
  const presets = state.settingsTool==='smudge' && brushSource==='photoshop'
    ? [softSmudgeBrush, ...brushLibrary.photoshop] : brushLibrary[brushSource];
  if (!presets.length) {
    const note = document.createElement('p');
    note.className = 'brush-empty';
    note.textContent = brushSource === 'procreate'
      ? procreateBrushError ? '漫画笔刷载入失败，请点下方按钮重试。' : '正在载入 11 支漫画笔刷…'
      : brushSource === 'photoshop'
      ? brushLoadError ? '内置笔刷未能载入，可点「导入」打开 ABR 文件。' : '正在载入 Photoshop 笔刷…'
      : '点「导入」添加 ABR 或笔尖图片。';
    list.append(note);
    if(brushSource==='procreate'&&procreateBrushError){
      const retry=document.createElement('button');
      retry.type='button';retry.className='brush-item';retry.textContent='重新载入';
      retry.onclick=loadProcreateBrushes;list.append(retry);
    }
    return;
  }
  if(brushSource==='procreate'){
    const note=document.createElement('p');note.className='brush-empty';
    note.textContent='A214 漫画基础勾线上色 · 11 支兼容笔刷。3 支使用原始笔尖，8 支使用近似笔尖。原软件纹理、渲染和收尖效果未完全还原。';
    list.append(note);
  }
  for (const preset of presets) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'brush-item';
    button.setAttribute('aria-pressed', state.brushPreset === preset);
    const icon = document.createElement('span');
    icon.className = preset.hardness < .9 ? 'brush-dot soft' : 'brush-dot';
    if (preset.src && !preset.compatibility) {
      const img = document.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.src = preset.src;
      icon.className = 'brush-texture';
      icon.append(img);
    } else if (preset.tip) {
      icon.className = 'brush-texture';
      icon.textContent = '✦';
      if (preset.imagePreview) {
        const img = document.createElement('img');
        img.alt = '';
        img.src = preset.imagePreview;
        icon.replaceChildren(img);
      }
    }
    icon.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = preset.name;
    if(preset.compatibility){
      const note=document.createElement('small');
      note.className='brush-compatibility';
      note.textContent=preset.compatibility==='original-tip'?'原始笔尖':'近似笔尖';
      label.append(note);button.title=procreateBrushDescription(preset);
    }
    button.append(icon,label);
    button.brushPreset = preset;
    button.onclick = () => selectBrush(preset);
    list.append(button);
  }
}

async function initBrushLibrary() {
  for (const tab of $$('[data-brush-source]')) tab.onclick = () => {
    brushSource = tab.dataset.brushSource;
    renderBrushLibrary();
  };
  brushLibrary.sai = Array.from({length:32}, (_,i) => {
    const number = String(i+1).padStart(2,'0');
    return texturePreset(`SAI 笔尖 ${number}`, {src:`./public/brushes/sai-tip-${number}.bmp`});
  });
  renderBrushLibrary();
  loadProcreateBrushes();
  try {
    const response = await fetch('./public/brushes/photoshop-sample.abr');
    if (!response.ok) throw new Error('Failed to load bundled ABR');
    brushLibrary.photoshop = abrPresets(await response.arrayBuffer());
    if (!brushLibrary.photoshop.length) throw new Error('No supported presets in bundled ABR');
    if (brushSource === 'photoshop') renderBrushLibrary();
    if (!state.brushPreset && !selectBrush.request) {
      await selectBrush(brushLibrary.photoshop[0],false);
    }
  } catch (error) {
    console.error(error);
    brushLoadError = true;
    if (!state.brushPreset) $('#brushDetails').textContent = '默认圆笔';
    if (brushSource === 'photoshop') renderBrushLibrary();
  }
}

async function importBrushFile(file) {
  try {
    let presets;
    if (/\.abr$/i.test(file.name)) {
      presets = abrPresets(await file.arrayBuffer());
      if (!presets.length) return toast('这个 ABR 没有可用的圆笔或采样笔尖');
    } else {
      const url = URL.createObjectURL(file);
      try {
        const img = await brushImage(url);
        const ratio = Math.min(1, 1024 / Math.max(img.naturalWidth,img.naturalHeight));
        const tip = document.createElement('canvas');
        tip.width = Math.max(1, Math.round(img.naturalWidth * ratio));
        tip.height = Math.max(1, Math.round(img.naturalHeight * ratio));
        tip.getContext('2d').drawImage(img,0,0,tip.width,tip.height);
        presets = [texturePreset(file.name.replace(/\.[^.]+$/, ''), {tip, imagePreview:tip.toDataURL()})];
      } finally { URL.revokeObjectURL(url); }
    }
    const index = brushLibrary.custom.length;
    brushLibrary.custom.push(...presets);
    brushSource = 'custom';
    renderBrushLibrary();
    const button = $$('#brushList button')[index];
    await selectBrush(presets[0]);
    button?.scrollIntoView({block:'nearest'});
    toast(`已添加 ${presets.length} 支笔刷`);
  } catch (error) {
    console.error(error);
    toast('无法读取这个笔刷文件');
  }
}
