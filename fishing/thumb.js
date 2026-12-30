'use strict';
globalThis.FishingThumb=(()=>{
  const names={assist:'おてつだい',manual:'じぶんで',auto:'おまかせ'};
  function modeLabel(button,state){
    const mode=state.reelMode || (state.autoReel?'auto':'assist');
    const label=names[mode]+'  ▴';
    button.setAttribute('aria-label','リールのまき方　'+names[mode]);
    button.setAttribute('aria-haspopup','dialog');
    button.removeAttribute('aria-pressed');
    if(button.textContent!==label)button.textContent=label;
  }
  function cue(s,base){
    if(!s.reelMode || s.phase!=='Reeling'||s.paused)return base;
    const wind=s.fightCue==='wind';
    const slow=wind && s.tension>=.58 && !s.autoReel;
    const urgent=wind&&!s.held&&s.slackSeconds>0&&s.slackSeconds<=3;
    const tip=s.autoReel?(wind?'自動巻き':'いまは休み'):
      urgent?'まいて！'+Math.ceil(s.slackSeconds)+'秒':
      s.safetyStop?(wind?'もう一度 まこう':'自動で停止'):
      slow?'ゆっくり！':wind?'まいて！':'とめて！';
    return {...base,tip,beat:slow?'slow':base.beat};
  }
  function attach(engine,ui,controls,key,getState){
    const send=(method,value)=>engine.SendMessage('FishingMobileGame',method,value);
    const choice=document.getElementById('reel-choices'), hold=document.getElementById('hold-game');
    const next=document.getElementById('continue-game'), rotate=document.getElementById('rotate-help');
    const buttons=choice.querySelectorAll('[data-reel-mode]');
    const wide=window.matchMedia('(orientation: landscape) and (pointer: coarse), (orientation: landscape) and (max-width:679px)');
    const pause=()=>{controls.release();send('ScreenPause','1');};
    const resume=()=>{if(!hold.open&&!choice.open&&!document.hidden)send('ScreenPause','0');};
    // Only a new press inside the dialog can choose or close it.
    let fresh=false;
    choice.addEventListener('pointerdown',()=>{fresh=true;});
    choice.addEventListener('pointercancel',()=>{fresh=false;});
    choice.addEventListener('click',e=>{
      if(e.detail && !fresh){e.preventDefault();e.stopPropagation();}
      fresh=false;
    },true);
    ui.openModes=()=>{
      if(choice.open||hold.open)return;
      pause();
      for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.reelMode===getState().reelMode));
      fresh=false;
      choice.showModal();
    };
    for(const b of buttons)b.addEventListener('click',()=>{
      send('SetReelMode',b.dataset.reelMode);
      try{localStorage.setItem(key,b.dataset.reelMode);}catch{}
      choice.close();
    });
    document.getElementById('close-modes').addEventListener('click',()=>choice.close());
    choice.addEventListener('close',resume);
    function interrupt(){
      if(!hold.open){
        pause();
        hold.showModal();
      }
      rotate.hidden=!wide.matches;
      next.hidden=wide.matches;
      document.getElementById('hold-title').textContent=wide.matches?'たて画面で あそぼう':'ひと休み中';
    }
    // The native focus callback can run before visibilitychange. A separate
    // pause flag keeps a hooked fish safe until the player chooses to resume.
    ui.interrupt=()=>{if(getState()?.phase!=='Intro' && ui.drawer.hidden && !choice.open)interrupt();};
    wide.addEventListener('change',interrupt);
    hold.addEventListener('cancel',event=>event.preventDefault());
    next.addEventListener('click',()=>{
      if(wide.matches||document.hidden)return;
      hold.close();resume();
    });
    let mode='assist';
    try{const saved=localStorage.getItem(key);if(Object.hasOwn(names,saved))mode=saved;}catch{}
    send('SetReelMode',mode);
    if(wide.matches)interrupt();
  }
  return {attach,cue,modeLabel};
})();
