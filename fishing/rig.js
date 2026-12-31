'use strict';
globalThis.FishingRig = (() => {
  const byId = id => document.getElementById(id);
  const label = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  let current, player, picker, slider, marker, feet, swipe;
  const quay = region => region === 0 || region === 7;
  const ready = phase => player && !document.hidden && !current.paused &&
      quay(current.region) && current.phase === phase;
  const send = (name, value) => player.SendMessage('FishingMobileGame', name, String(value));

  // Use the same gear list and validation as the notebook. No phantom purchases.
  function options() {
    return Array.from(byId('outfit-bait').options).filter(option => !option.disabled);
  }
  function changeBait(step) {
    if (!ready('Preparing') || current.readOnly || !current.canTravel) return;
    const list = options();
    if (list.length < 2) return;
    const i = list.findIndex(option => +option.value === current.bait);
    send('Gear', 'bait:' + list[(i + step + list.length) % list.length].value);
  }
  function create() {
    const prep = byId('prep');
    prep.insertAdjacentHTML('afterbegin',
      '<div id="rig-picker" role="group" aria-label="しかけとえさ">' +
      '<button type="button" aria-label="前のしかけ" id="rig-prev"></button>' +
      '<div id="rig-choice" aria-live="polite"><small id="rig-count"></small><strong id="rig-bait"></strong></div>' +
      '<button type="button" aria-label="次のしかけ" id="rig-next"></button></div>');
    picker = byId('rig-picker');
    // Some touch browsers omit click on the tap immediately after a swipe.
    // Commit pointer actions on release. Click with detail 0 is keyboard or AT.
    const arrows = [byId('rig-prev'), byId('rig-next')];
    const stepFor = button => button === arrows[0] ? -1 : 1;
    for (const button of arrows) button.addEventListener('click', event => {
      if (event.detail === 0) changeBait(stepFor(button));
    });
    picker.addEventListener('pointerdown', event => {
      if (!ready('Preparing') || swipe || event.isPrimary === false || event.button !== 0) return;
      const button = arrows.find(arrow => arrow.contains(event.target) && !arrow.disabled);
      swipe = {id:event.pointerId, x:event.clientX, y:event.clientY, button};
      event.target.setPointerCapture?.(event.pointerId);
    });
    picker.addEventListener('pointerup', event => {
      if (!swipe || swipe.id !== event.pointerId) return;
      const dx = event.clientX - swipe.x, dy = event.clientY - swipe.y, {button} = swipe;
      swipe = null;
      if (Math.abs(dx) >= 24 && Math.abs(dx) >= Math.abs(dy) * 1.4) {
        changeBait(dx < 0 ? 1 : -1);
      } else if (button && !button.disabled && button.contains(document.elementFromPoint(event.clientX,event.clientY))) {
        changeBait(stepFor(button));
      }
    });
    for (const event of ['pointercancel','lostpointercapture'])
      picker.addEventListener(event, eventInfo => { if (swipe?.id === eventInfo.pointerId) swipe = null; });

    prep.insertAdjacentHTML('afterend',
      '<label id="rig-aim" hidden><span id="rig-heading">ねらう場所</span>' +
      '<input type="range" min="-100" max="100" step="1" value="0" id="rig-side" aria-label="しかけを左右に動かす"></label>');
    slider = byId('rig-side');
    slider.addEventListener('input', () => {
      if (!ready('Aim')) return;
      const side = slider.valueAsNumber;
      slider.setAttribute('aria-valuetext', side === 0 ? 'まんなか' : (side < 0 ? '左' : '右') + Math.abs(side));
      send('AimRig', side / 100);
    });
    slider.addEventListener('change', () => {
      if (ready('Aim')) player.SendMessage('FishingMobileGame', 'RememberRigAim');
    });
    // Only PrimaryDown or a fresh tap at the water commits a cast.
    byId('view').insertAdjacentHTML('beforeend',
      '<div id="rig-feet" aria-hidden="true" hidden></div>' +
      '<div id="rig-mark" aria-hidden="true" hidden><i></i></div>');
    feet = byId('rig-feet');
    marker = byId('rig-mark');
  }
  function place(node, visible, x, y) {
    node.hidden = !visible || !(x > .045 && x < .955 && y > .08 && y < .9);
    if (node.hidden) return;
    node.style.left = (x * 100).toFixed(2) + '%';
    node.style.top = (y * 100).toFixed(2) + '%';
  }
  function placeAim(value, visible) {
    const {x, y} = value.rigScreen || {};
    // The angler and reel occupy the right side of the two quay cameras.
    // At the water boundary show a correction toward the school, matching
    // the caption by the slider. A reachable drop just keeps its tick.
    const left = .06;
    const right = y > .34 && y < .75 ? .48 : .94;
    place(marker, visible, Math.min(right, Math.max(left, x)), y);
    if (!marker.hidden) {
      const outside = x < left || x > right;
      marker.classList.toggle('off-water', outside);
      if(outside)marker.style.setProperty('--offset',String(Math.min(1,Math.abs(value.rigSide||0))));
      const rotation = !outside || value.aimOnSchool ? '' : value.rigSide < 0 ? '-90deg' : '90deg';
      const arrow = marker.firstElementChild;
      if (arrow.style.rotate !== rotation) arrow.style.rotate = rotation;
    }
  }
  function hint(value) {
    if (!quay(value.region)) return;
    if (value.phase === 'Explore' && value.canPrepare) return value.region===7?'投げずに 足もとにおろそう':'まわりを見てね';
    if (value.phase === 'Preparing') return value.targets === ''
      ? 'ここでは 別のえさを選ぼう' : value.lesson || 'えさの深さを えらぼう';
    if (value.phase === 'Aim') return value.aimOnSchool
      ? '魚のそばだよ。「' + (value.bait === 0 ? 'おろす' : 'なげる') + '」をおそう'
      : '下のつまみで 魚のそばをねらおう';
    if (value.phase === 'Casting' && value.bait === 0) return 'ウキを よく見てね';
  }
  function update(value, ui, engine) {
    if (!picker && !quay(value.region)) return;
    if (!picker) create();
    const aim = quay(value.region) && value.phase === 'Aim';
    const preparing = quay(value.region) && value.phase === 'Preparing';
    const atWater = quay(value.region) && value.phase === 'Explore' && value.canPrepare;
    // Restore the offset from the active fishing seat, not a stale DOM value.
    // Do not move the thumb during a drag in response to an earlier frame.
    if (aim && (current?.phase !== 'Aim' || current.region!==value.region || current.point!==value.point)) {
      const side = Math.round(100 * (value.rigSide || 0));
      slider.value = String(side);
      slider.setAttribute('aria-valuetext', side === 0 ? 'まんなか' : (side < 0 ? '左' : '右') + Math.abs(side));
    }
    if (!preparing || value.paused) swipe = null;
    current = value;
    player = engine;
    picker.hidden = !preparing;
    byId('rig-aim').hidden = !aim;
    place(feet, atWater && !value.paused, value.walkX, value.walkY);
    placeAim(value, aim && !value.paused && value.phaseAge >= .35);
    label(ui.exploreAgain, aim ? 'しかけ' : preparing ? 'もどる' : '歩いてさがす');
    label(ui.help, preparing ? 'ヒント' : '深さを きく');
    if (value.phase === 'Preparing') ui.outfit.disabled = value.paused;
    if (atWater) {
      label(ui.primary, 'ここで釣る');
    }
    if (preparing) {
      const list = options();
      const i = list.findIndex(option => +option.value === value.bait);
      label(byId('rig-count'), value.region===7?'足もと専用のしかけ':'しかけとえさ　' + (i + 1) + ' / ' + list.length);
      label(byId('rig-bait'), list[i]?.textContent ?? value.gearInfo);
      byId('rig-prev').disabled = byId('rig-next').disabled = !!(value.paused || value.readOnly || list.length < 2);
      label(ui.outfit, '道具店');
      const noFish = value.targets === '';
      ui.primary.hidden = false;
      ui.primary.disabled ||= noFish;
      label(ui.primary, noFish ? 'えさを変更' : 'これで決定');
    }
    if (aim) {
      ui.primary.hidden = false;
      const verb = value.bait === 0 ? 'おろす' : 'なげる';
      label(ui.primary, verb);
      ui.castTarget.setAttribute('aria-label', '魚のそばに' + verb);
      label(byId('cast-verb'), '魚の群れ');
      slider.disabled = value.paused;
      marker.classList.toggle('in-reach', !!value.aimOnSchool);
      label(byId('rig-heading'), value.aimOnSchool ? '魚のそば' : value.rigSide < 0 ? '右にずらそう →' : value.rigSide > 0 ? '← 左にずらそう' : '魚に近づけよう');
    }
    if (quay(value.region) && value.phase === 'Casting' && value.bait === 0) {
      label(ui.primary, 'おろしてるよ');
    }
  }
  return {update, hint};
})();
