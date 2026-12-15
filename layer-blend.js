// Modes supported both by the live CSS preview and by Canvas 2D export.
const layerBlendGroups = [
  ['基本', [['source-over', '正常', 'N', 'normal']]],
  ['变暗', [
    ['darken', '变暗', 'Dk'], ['multiply', '正片叠底', 'M'], ['color-burn', '颜色加深', 'CB', 'color burn'],
  ]],
  ['变亮', [
    ['lighten', '变亮', 'Lt'], ['screen', '滤色', 'S'], ['color-dodge', '颜色减淡', 'CD', 'color dodge'],
    ['lighter', '线性减淡（添加）', 'Add', 'linear dodge'],
  ]],
  ['对比', [
    ['overlay', '叠加', 'O'], ['soft-light', '柔光', 'SL', 'soft light'], ['hard-light', '强光', 'HL', 'hard light'],
  ]],
  ['比较', [['difference', '差值', 'Di'], ['exclusion', '排除', 'Ex']]],
  ['颜色', [
    ['hue', '色相', 'H'], ['saturation', '饱和度', 'Sa'], ['color', '颜色', 'Co'], ['luminosity', '明度', 'Lu'],
  ]],
];
const layerBlendModes = new Map(layerBlendGroups.flatMap(([, modes]) => modes.map(mode => [mode[0], mode])));
const psdBlendModes = new Map([...layerBlendModes.values()].map(([key,,, psdKey = key]) => [psdKey, key]));
let blendSession = null;

function validBlend(key) {
  return layerBlendModes.has(key) ? key : 'source-over';
}

function psdLayerBlend(key) {
  return psdBlendModes.get(key) ?? 'source-over';
}

function updateBlendBadge(badge, layer) {
  const mode = layerBlendModes.get(validBlend(layer.blend));
  badge.textContent = mode[2];
  badge.classList.toggle('is-mixed', mode[0] !== 'source-over');
  badge.title = `混合模式：${mode[1]} · 不透明度 ${Math.round(layer.opacity * 100)}%`;
  badge.setAttribute('aria-label', `${layer.name}，${badge.title}，点击调整`);
}

function updateBlendOptions() {
  for (const option of $$('#blendOptions button')) {
    option.setAttribute('aria-pressed', option.dataset.blend === blendSession.layer.blend);
  }
}

function updateBlendOpacity() {
  const percent = Math.round(blendSession.layer.opacity * 100);
  $('#layerOpacityValue').value = `${percent}%`;
  $('#layerOpacity').style.setProperty('--blend-opacity', `${percent}%`);
}

function openLayerBlend(layer, badge) {
  const dialog = $('#layerBlendDialog');
  const options = $('#blendOptions');
  blendSession = { layer, badge, opacityBefore: layer.opacity };
  $('#blendLayerName').textContent = layer.name;
  $('#layerOpacity').value = Math.round(layer.opacity * 100);
  updateBlendOpacity();
  updateBlendOptions();
  dialog.showModal();
  positionLayerBlend();
  const current = options.querySelector('[aria-pressed="true"]');
  options.scrollTop = current ? current.offsetTop - options.clientHeight / 3 : 0;
  $('#closeBlend').focus({preventScroll:true});
}

function positionLayerBlend() {
  const dialog = $('#layerBlendDialog');
  if (!dialog.open || !blendSession) return;
  const rect = blendSession.badge.getBoundingClientRect();
  const panel = $('.right-panel').getBoundingClientRect();
  const width = dialog.offsetWidth, height = dialog.offsetHeight;
  const gutter = 10;
  const left = innerWidth <= 600 ? innerWidth - width - gutter : panel.left - width - gutter;
  dialog.style.left = `${Math.max(gutter, left)}px`;
  dialog.style.top = `${Math.max(gutter, Math.min(innerHeight - height - gutter, rect.top - 48))}px`;
}

function rememberLayerAppearance(session, key, before) {
  const index = state.layers.indexOf(session.layer);
  if (index !== -1 && before !== session.layer[key]) {
    pushHistory({appearance:{index,key,value:before}});
  }
}

function commitBlendOpacity() {
  if (!blendSession) return;
  rememberLayerAppearance(blendSession, 'opacity', blendSession.opacityBefore);
  blendSession.opacityBefore = blendSession.layer.opacity;
}

function applyBlendOption(mode) {
  if (!blendSession || blendSession.layer.blend === mode) return;
  commitBlendOpacity();
  const { layer, badge } = blendSession;
  const previous = layer.blend;
  layer.blend = mode;
  rememberLayerAppearance(blendSession, 'blend', previous);
  applyLayerAppearance(layer);
  updateBlendOptions();
  updateBlendBadge(badge, layer);
}

function initLayerBlend() {
  const dialog = $('#layerBlendDialog');
  const options = $('#blendOptions');
  for (const [name, modes] of layerBlendGroups) {
    const heading = document.createElement('h3');
    heading.textContent = name;
    options.append(heading);
    for (const [key, label, short] of modes) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.blend = key;
      button.innerHTML = `<span class="blend-option-short" aria-hidden="true">${short}</span><span>${label}</span><span class="blend-check" aria-hidden="true">✓</span>`;
      button.onclick = () => applyBlendOption(key);
      options.append(button);
    }
  }
  const opacity = $('#layerOpacity');
  opacity.oninput = () => {
    if (!blendSession) return;
    const { layer, badge } = blendSession;
    layer.opacity = Number(opacity.value) / 100;
    applyLayerAppearance(layer);
    updateBlendOpacity();
    updateBlendBadge(badge, layer);
  };
  opacity.onchange = commitBlendOpacity;
  $('#closeBlend').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    commitBlendOpacity();
    blendSession = null;
  });
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', event => pressedOutside = event.target === dialog);
  dialog.addEventListener('click', event => {
    if (pressedOutside && event.target === dialog) dialog.close();
    pressedOutside = false;
  });
  window.addEventListener('resize', positionLayerBlend);
}
