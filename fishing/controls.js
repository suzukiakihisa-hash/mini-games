'use strict';
globalThis.FishingControls = {
  attach(engine, ui, env) {
    const {document,window}=env; let started=false,background=!!document.hidden,menu=false,active=null,state=null,lastRod=0,movePointer=null;const moveKeys=new Set();
    let moveTarget=null,moveOrigin=null,lastMove='';
    const listeners=[]; const on=(target,name,fn)=>{target.addEventListener(name,fn);listeners.push(()=>target.removeEventListener(name,fn));};
    const send=(method,value)=>engine.SendMessage('FishingMobileGame',method,value);
    function stampReel(event){
      if(!['Bite','Reeling'].includes(state?.phase)||!Number.isFinite(event?.timeStamp)||!window.performance?.now)return;
      const age=(window.performance.now()-event.timeStamp)/1000;
      if(age>=0&&age<60)send('ReelInputDelay',String(age));
    }
    const inactive=()=>background||menu||!state||state.paused;
    // After saving, the next panel occupies the same area as the three choices.
    // Ignore a second tap there without blocking a retry on a failed save.
    const nowMs=()=>window.performance?.now?.()??Date.now();
    let resultReadyAt=0;
    const locked=()=>inactive()||(state.phase==='AfterCatch'&&nowMs()<resultReadyAt);
    let depthTimer=null,depthChecked=false;
    function clearDepthTimer(){
      if(depthTimer!==null)window.clearTimeout(depthTimer);
      depthTimer=null;depthChecked=false;
    }
    function observeDepth(){
      const waiting=()=>!locked()&&!document.hidden&&(state.phase==='Casting'||state.phase==='Waiting');
      if(!waiting()){clearDepthTimer();return;}
      if(depthTimer!==null||depthChecked||!window.setTimeout)return;
      depthTimer=window.setTimeout(()=>{
        depthTimer=null;
        if(waiting()){depthChecked=true;send('CheckBaitDepth');}
      },5200);
    }
    function rod(value,event){
      if(!Number.isFinite(value))return;
      value=Math.max(-1,Math.min(1,value));if(Math.abs(value-lastRod)<.02)return;
      lastRod=value;ui.primary.style?.setProperty('--rod',String(value));
      stampReel(event);send('RodInput',String(value));
    }
    function stopMove(){
    const pad=ui.pad;
    pad?.style?.removeProperty?.('--wx');pad?.style?.removeProperty?.('--wy');if(movePointer===null&&moveKeys.size===0)return;const id=movePointer,target=moveTarget;movePointer=null;moveTarget=moveOrigin=null;moveKeys.clear();if(typeof id==='number'&&target?.hasPointerCapture?.(id))target.releasePointerCapture(id);lastMove='';send('MoveInput','0,0');}
    let pressTarget=null,pressSent=false,reelPoint=null,reelTimer=null,winding=false,reelAngle=125,decisionPress=null;
    let steerDistance=0,tempo=1,sentTempo=null,sentAt=0,reelDeadline=null;
    // Only an input that begins on the real bite may strike. Consume the full
    // contact, including its release, before the reel can receive a stroke.
    const strikeMs=480, tapRadius=16, flickRise=20;
    let strike=null;
    function strikeMotion(event){
      const dx=(event.clientX??0)-strike.x, up=strike.y-(event.clientY??0);
      strike.travel=Math.max(strike.travel,Math.hypot(dx,up));
      if(up>=flickRise && up>Math.abs(dx)*1.15)strike.flick=true;
    }
    const motionPauseMs=260;
    const cueHandle=document.querySelector?.('#fish-cue .crank-arm');
    // An assisted brake remains latched until the next wind cue and a new touch.
    const manualStrokeBlocked=()=>state.autoReel||(state.safetyStop&&state.fightCue!=='wind');
    function stopWinding(event,voluntary){
      if(reelTimer!==null)window.clearTimeout(reelTimer);
      reelTimer=null;reelDeadline=null;steerDistance=0;sentTempo=null;
      if(!winding)return;
      winding=false;pressSent=false;lastRod=0;
      ui.primary.style?.setProperty('--rod','0');
      ui.primary.classList.remove('winding');
      cueHandle?.classList.remove('winding');
      // Only an intentional lift or a still thumb earns practice credit.
      stampReel(event);send(voluntary&&!document.hidden&&!inactive()?'PrimaryUp':'CancelReelInput');
    }
    function expireWinding(time){
      // A queued move may run ahead of its idle timer on a busy main thread.
      if(winding&&reelDeadline!==null&&time>=reelDeadline)
        stopWinding({timeStamp:reelDeadline},true);
    }
    function turnReel(degrees,event,elapsed){
      // Pointer packets already checked every sample, including long continuous arcs.
      if(elapsed===undefined)expireWinding(event.timeStamp);
      if(locked()||state.phase!=='Reeling'||manualStrokeBlocked())return;
      reelAngle=(reelAngle+degrees)%360;
      ui.primary.style?.setProperty('--reel-angle',reelAngle.toFixed(1)+'deg');
      // The miniature handle in the fish cue stays visible above the thumb.
      cueHandle?.style.setProperty('--reel-angle',reelAngle.toFixed(1)+'deg');
      if(reelTimer!==null)window.clearTimeout(reelTimer);
      const now=window.performance?.now();
      // Queued input has already spent part of its quiet period waiting for the main thread.
      const age=now-event.timeStamp,delay=age>=0&&age<60000?age:0;
      reelDeadline=Number.isFinite(event.timeStamp)?event.timeStamp+motionPauseMs:null;
      const end=Number.isFinite(now)?{timeStamp:now-delay+motionPauseMs}:null;
      reelTimer=window.setTimeout(()=>stopWinding(end,true),Math.max(0,motionPauseMs-delay));
      if(!winding){
        winding=true;ui.primary.classList.add('winding');cueHandle?.classList.add('winding');
        stampReel(event);send('PrimaryDown');
        if(!winding)return; // A synchronous safety report can have released the stroke.
      }
      // A button press uses the normal speed set by PrimaryDown. Only physical
      // motion provides tempo. Never turn faster hand motion into extra catch credit.
      if(!(elapsed>0&&elapsed<=motionPauseMs))return;
      const measured=Math.max(.55,Math.min(1.24,degrees*1000/(360*elapsed)));
      tempo=sentTempo===null?measured:tempo+(measured-tempo)*(1-Math.exp(-elapsed/65));
      if(sentTempo!==null&&(event.timeStamp-sentAt<70||Math.abs(tempo-sentTempo)<.08))return;
      sentTempo=Math.round(tempo*100)/100;sentAt=event.timeStamp;
      stampReel(event);send('CrankTempo',String(sentTempo));
    }
    function trackReel(event){
      // After a stroke starts, keep it under the same thumb even if a large oval
      // crosses the upper edge of the touch area. Only actual rest eases the drag.
      let distance=0,lastMotion=null;
      function flushStroke(){
        if(!distance||!reelPoint)return;
        const elapsed=lastMotion.timeStamp-reelPoint.time;
        reelPoint.time=lastMotion.timeStamp;
        turnReel(Math.min(distance,65)*2.05,lastMotion,elapsed);
        if(winding&&Math.abs(steerDistance)>12)rod(steerDistance/48,lastMotion);
        distance=0;lastMotion=null;
      }
      function sample(point){
        const x=point.clientX,y=point.clientY;
        if(!Number.isFinite(x)||!Number.isFinite(y))return;
        const motion=Number.isFinite(point.timeStamp)?point:event;
        if(lastMotion&&motion.timeStamp-lastMotion.timeStamp>=motionPauseMs)flushStroke();
        if(!lastMotion)expireWinding(motion.timeStamp);
        if(!reelPoint)return; // A synchronous safety report may have released the pointer.
        if(!Number.isFinite(reelPoint.x)||!Number.isFinite(reelPoint.y)){
          reelPoint={x,y,time:motion.timeStamp};return;
        }
        const dx=x-reelPoint.x,dy=y-reelPoint.y,travel=Math.hypot(dx,dy);
        if(travel<(winding||distance>0?3:4))return;
        // Screen Y grows down. A negative angular step around the handle is
        // reverse motion. A straight swipe and a stroke through the hub keep
        // working for a beginner, as does the free crank on the water.
        if(reelPoint.hub){
          const ax=reelPoint.x-reelPoint.hub.x,ay=reelPoint.y-reelPoint.hub.y;
          const bx=x-reelPoint.hub.x,by=y-reelPoint.hub.y;
          const r=Math.hypot(ax,ay),r2=Math.hypot(bx,by);
          const turn=Math.atan2(ax*by-ay*bx,ax*bx+ay*by);
          if(r>8&&r2>8&&turn<-.015&&Math.abs(turn)<2.65){
            distance=0;lastMotion=null;
            reelPoint.x=x;reelPoint.y=y;reelPoint.time=motion.timeStamp;
            stopWinding(motion,false);
            ui.primary.classList.add('reverse');
            return;
          }
          ui.primary.classList.remove('reverse');
        }
        reelPoint.x=x;reelPoint.y=y;distance+=travel;lastMotion=motion;
        // A deliberate lean can span multiple samples on a high-refresh display.
        if(!state.warning||Math.abs(dx)<=Math.abs(dy)*1.8)steerDistance=0;
        else steerDistance=(steerDistance*dx>0?steerDistance:0)+dx;
      }
      // A complete loop can start and end in the very same pixel between frames.
      // Only a pause splits a packet. Preserve the last real motion's timestamp
      // even when the browser includes a duplicate endpoint with a later time.
      const samples=event.getCoalescedEvents?.();
      if(samples)for(const point of samples)sample(point);
      sample(event);
      flushStroke();
    }
    function release(event,voluntary=false){
      clearCastTap();stopMove();
      reelPoint=null;decisionPress=null;strike=null;
      if(active!==null){
        const id=active,target=pressTarget;
        active=null;pressTarget=null;
        if(pressSent&&!winding){pressSent=false;stampReel(event);send('PrimaryUp');}
        if(typeof id==='number'&&target?.hasPointerCapture?.(id))target.releasePointerCapture(id);
      }
      stopWinding(event,voluntary);
      ui.primary.classList.remove('reel-touch');ui.primary.classList.remove('reverse');
      lastRod=0;ui.primary.style?.setProperty('--rod','0');ui.primary.classList.remove('pressed');
    }
    const sinkingFloat=()=>state?.phase==='Nibble' && !!state.strikeReady;
    const workingWater=()=>state?.phase==='Waiting' && !!state.waterAction;
    function sync(){if(!state)return;ui.primary.disabled=inactive()||(state.phase==='Miss'&&state.phaseAge<.65)||!!state.walking||(state.manualWalking&&state.phase==='Explore'&&!state.canPrepare)||(!workingWater()&&!sinkingFloat()&&['Casting','Waiting','Nibble','Landing','Measuring','Catch'].includes(state.phase));}
    function bindRodSurface(target){
      on(target,'pointerdown',event=>{
        // Do not change the layout under a held finger. In Explore the new
        // notebook button can otherwise receive the same touch on release.
        if(target===ui.primary&&state?.phase==='Explore')return;
        if(target===ui.strikeCue&&state?.phase!=='Bite'&&!sinkingFloat())return;
        if(target===ui.canvas&&!workingWater()&&!sinkingFloat()&&!['Bite','Reeling'].includes(state?.phase))return;
        if(!started||locked()||ui.primary.disabled||active!==null||movePointer!==null||moveKeys.size>0||event.isPrimary===false||(event.pointerType==='mouse'&&event.button!==0))return;
        if(state.phase==='Reeling'&&manualStrokeBlocked())return;
        event.preventDefault();active=event.pointerId;pressTarget=target;lastRod=0;
        reelPoint={x:event.clientX,y:event.clientY,time:event.timeStamp};
        target.setPointerCapture?.(active);
        if(state.phase==='Reeling'){
          // A thumb may land just outside the circular control on the canvas.
          // Classify by location, not by which element won the pointer hit test.
          const r=ui.primary.getBoundingClientRect?.();
          if(r?.width&&r.height&&Math.abs(r.width-r.height)<.2*r.width){
            const hub={x:r.left+r.width/2,y:r.top+r.height/2};
            if(target===ui.primary||Math.hypot(event.clientX-hub.x,event.clientY-hub.y)<=r.width/2+14)
              reelPoint.hub=hub;
          }
          ui.primary.classList.add('reel-touch');return;
        }
        if(state.phase==='Bite'||sinkingFloat()){
          strike={x:event.clientX??0,y:event.clientY??0,start:event.timeStamp??Date.now(),travel:0,flick:false};
          ui.primary.classList.add('pressed');return;
        }
        pressSent=true;ui.primary.classList.add('pressed');stampReel(event);send('PrimaryDown');
      });
      on(target,'pointermove',event=>{
        if(pressTarget!==target||event.pointerId!==active||locked())return;
        if(strike){event.preventDefault();strikeMotion(event);return;}
        if(state?.phase!=='Reeling'||state.autoReel)return;
        event.preventDefault();trackReel(event);
      });
      for(const name of ['pointerup','pointercancel','lostpointercapture'])on(target,name,event=>{
        if(pressTarget!==target||event.pointerId!==active)return;
        let hook=false;
        if(name==='pointerup' && strike && !locked() && (state.phase==='Bite'||sinkingFloat())){
          strikeMotion(event);
          hook=(event.timeStamp??Date.now())-strike.start<=strikeMs &&
               (strike.flick || strike.travel<=tapRadius);
        }
        release(event,name==='pointerup');
        if(hook){stampReel(event);send('PrimaryDown');send('PrimaryUp');}
      });
    }
    bindRodSurface(ui.primary);
    bindRodSurface(ui.canvas);
    if(ui.strikeCue)bindRodSurface(ui.strikeCue);
    on(ui.primary,'click',event=>{
      if(!state||background||menu)return;
      if(!started){started=true;send('StartGame');return;}
      if(state.phase==='Explore'&&event.detail>0&&!locked()&&!ui.primary.disabled&&
         movePointer===null&&!moveKeys.size&&state.canPrepare){
        send('PrimaryDown');send('PrimaryUp');return;
      }
      if(event.detail===0&&!locked()&&!ui.primary.disabled){
        if(state.phase==='Reeling'){if(!manualStrokeBlocked()&&active===null)turnReel(70,event);}
        else {send('PrimaryDown');send('PrimaryUp');}
      }
    });
    on(ui.primary,'keydown',event=>{
      if(!started||locked()||ui.primary.disabled||!['Space','Enter'].includes(event.code))return;
      event.preventDefault();if(event.repeat||active!==null)return;
      if(state.phase==='Reeling'&&manualStrokeBlocked())return;
      active='keyboard';
      if(state.phase==='Reeling')turnReel(70,event);
      else {pressSent=true;stampReel(event);send('PrimaryDown');}
    });
    on(ui.primary,'keyup',event=>{
      if(!['Space','Enter'].includes(event.code)||active!=='keyboard')return;
      event.preventDefault();
      if(winding){active=null;}else release(event);
    });
    on(ui.primary,'keydown',event=>{if(winding&&state?.warning&&['ArrowLeft','ArrowRight'].includes(event.code)){event.preventDefault();rod(event.code==='ArrowLeft'?-1:1,event);}});
    on(ui.primary,'keyup',event=>{if(winding&&['ArrowLeft','ArrowRight'].includes(event.code)){event.preventDefault();rod(0,event);}});
    // Only a short, uninterrupted tap which started on the water view can cast.
    let castTap=null;
    const recentSchool=[];
    function rememberSchool(value){
      if(value.phase!=='Aim'||value.paused){recentSchool.length=0;return;}
      if(!Number.isFinite(value.castTargetX)||!Number.isFinite(value.castTargetY))return;
      recentSchool.push({x:value.castTargetX,y:value.castTargetY,fish:value.swimmers||[],mark:ui.castTarget?.hidden===false,at:Date.now()});
      if(recentSchool.length>6)recentSchool.shift();
    }
    function tappedSchoolMark(event){
      if(!recentSchool.length)return false;
      const r=ui.canvas.getBoundingClientRect(),now=Date.now();
      const half=Math.max(84,Math.min(116,r.width*.25))*.5;
      return recentSchool.some(p=>{
        const x=event.clientX-r.left-p.x*r.width,y=event.clientY-r.top-p.y*r.height;
        if(now-p.at>500)return false;
        for(let i=0;i<p.fish.length;i+=2){
          const dx=event.clientX-r.left-p.fish[i]*r.width,dy=event.clientY-r.top-p.fish[i+1]*r.height;
          if(dx*dx+dy*dy<=28*28)return true;
        }
        return p.mark&&Math.abs(x)<=half+10&&y>=-58&&y<=30;
      });
    }
    function clearCastTap(){castTap=null;}
    function bindCastSurface(target, onSchool){
      on(target,'pointerdown',event=>{
        if(!started||locked()||state.phase!=='Aim'||event.isPrimary===false||
            (event.pointerType==='mouse'&&event.button!==0))return;
        castTap={surface:target,id:event.pointerId,x:event.clientX,y:event.clientY,school:onSchool||tappedSchoolMark(event)};
        // Keep ownership of a tap while the projected shoal moves underneath the finger.
        target.setPointerCapture?.(event.pointerId);
      });
      on(target,'pointermove',event=>{
        if(castTap?.id===event.pointerId&&Math.hypot(event.clientX-castTap.x,event.clientY-castTap.y)>14)clearCastTap();
      });
      for(const name of ['pointercancel','lostpointercapture','pointerleave'])on(target,name,event=>{
        if(castTap?.surface!==target||castTap.id!==event.pointerId)return;
        if(name==='pointerleave'&&onSchool&&target.hasPointerCapture?.(event.pointerId))return;
        clearCastTap();
      });
      on(target,'pointerup',event=>{
        const tap=castTap;
        if(!tap||tap.surface!==target||tap.id!==event.pointerId)return;
        clearCastTap();
        if(locked()||state.phase!=='Aim'||Math.hypot(event.clientX-tap.x,event.clientY-tap.y)>14)return;
        if(tap.school){send('CastAtSchool');return;}
        const rect=ui.canvas.getBoundingClientRect();send('CastAt',`${(event.clientX-rect.left)/rect.width},${1-(event.clientY-rect.top)/rect.height}`);
      });
    }
    bindCastSurface(ui.canvas,false);
    if(ui.castTarget){
      bindCastSurface(ui.castTarget,true);
      on(ui.castTarget,'click',event=>{
        if(event.detail===0&&started&&!locked()&&state.phase==='Aim')send('CastAtSchool');
      });
    }
    function page(index,chooseFish=false){ui.drawer.dataset.chooseFish=String(chooseFish);ui.tabs?.forEach((b,j)=>b.setAttribute('aria-selected',String(index===j)));ui.pages?.forEach((p,j)=>p.hidden=index!==j);ui.drawer.scrollTop=0;}
    on(ui.menu,'click',()=>{if(!started||background)return;release();menu=!menu;ui.drawer.hidden=!menu;const catchBook=menu&&['Catch','AfterCatch','TripEnd'].includes(state?.phase)&&!!state?.selectedCatchId;if(catchBook)page(1);else if(menu&&state?.phase==='Explore'&&state?.manualWalking)page(2);send(menu?(catchBook?'OpenCatchBook':'OpenMenu'):'CloseMenu');ui.menu.setAttribute('aria-expanded',String(menu));sync();});
    if(ui.autoReel){
      // Some touch browsers suppress the click after a flick. Accept a fresh
      // tap on release, leaving keyboard and mouse activation to click.
      let tap=null;
      function modes(){
        if(locked()||state.phase!=='Reeling')return;
        release();
        if(ui.openModes)ui.openModes();
        else send('ToggleAutoReel');
      }
      on(ui.autoReel,'pointerdown',e=>{
        tap=e.pointerType==='touch'&&e.isPrimary!==false&&!locked()?e:null;
      });
      on(ui.autoReel,'pointercancel',()=>{tap=null;});
      // Suppress the browser's synthetic click on the newly opened sheet.
      ui.autoReel.addEventListener('touchend',preventTap,{passive:false});
      function preventTap(e){e.preventDefault();}
      listeners.push(()=>ui.autoReel.removeEventListener('touchend',preventTap));
      on(ui.autoReel,'pointerup',e=>{
        const first=tap;tap=null;
        if(first&&first.pointerId===e.pointerId&&Math.hypot(e.clientX-first.clientX,e.clientY-first.clientY)<16)modes();
      });
      on(ui.autoReel,'click',e=>{if(e.pointerType!=='touch')modes();});
    }
    if(ui.resumeFight)on(ui.resumeFight,'click',()=>{
      if(!menu||background||state?.phase!=='Reeling')return;
      menu=false;ui.drawer.hidden=true;ui.menu.setAttribute('aria-expanded','false');
      send('CloseMenu');ui.menu.focus?.({preventScroll:true});sync();
    });
    on(ui.sound,'click',()=>send('ToggleSound'));
    on(ui.retrieve,'click',()=>{if(!background){menu=false;ui.drawer.hidden=true;ui.menu.setAttribute('aria-expanded','false');send('CloseMenu');send('Retrieve');sync();}});
    on(ui.export,'click',()=>send('ExportSave'));
    if(ui.walk)on(ui.walk,'click',()=>{if(!state||background||['Intro','Measuring','Catch','TripEnd'].includes(state.phase))return;release();menu=false;ui.drawer.hidden=true;ui.menu.setAttribute('aria-expanded','false');send('CloseMenu');send('BackToWalk');sync();});
    if(ui.exploreAgain)on(ui.exploreAgain,'click',()=>{if(locked()||!['Preparing','Aim','Miss','AfterCatch'].includes(state.phase))return;release();send(state.phase==='Aim' && [0,7].includes(state.region)?'PrepareAgain':'BackToWalk');sync();});
    if(ui.help)on(ui.help,'click',()=>{if(!locked()&&state.phase==='Preparing')send('DepthHelp');});
    if(ui.castDepth)on(ui.castDepth,'change',()=>{
      const depth=ui.castDepth.value;
      if(!locked()&&state.phase==='Aim'&&['2','4','6'].includes(depth))
        send('SelectDepth',depth);
    });
    if(ui.returnHome)on(ui.returnHome,'click',()=>{if(!locked()&&state.phase==='AfterCatch'&&state.canFinish)send('FinishTrip');});
    if(ui.finish)on(ui.finish,'click',()=>{if(background||!state?.canFinish)return;if(menu){release();menu=false;ui.drawer.hidden=true;ui.menu.setAttribute('aria-expanded','false');send('CloseMenu');send('FinishTrip');sync();}else if(!locked())send('FinishTrip');});
    for(const [index,button] of (ui.depths||[]).entries())on(button,'click',()=>{if(!locked()&&state.phase==='Preparing')send('SelectDepth',String(2+index*2));});
    if(ui.nextQuest)on(ui.nextQuest,'click',()=>{
      if(locked()||state.phase!=='AfterCatch')return;
      release();menu=true;ui.drawer.hidden=false;page(3,true);ui.menu.setAttribute('aria-expanded','true');send('OpenMenu');sync();
    });
    function bookAction(event, attribute, command){
      const button=event.target.closest('button['+attribute+']');
      if(!button||button.disabled||!menu||background||!state.canTravel||state.readOnly)return;
      const id=Number(button.getAttribute(attribute));
      const area=command==='spot'?Math.floor(id/3):FishingOutfit.outings.find(o=>o.fish===id)?.area;
      if(!Number.isInteger(id)||!FishingTravel.unlocked(state,area))return;
      release();send('Gear',command+':'+id);
      menu=false;ui.drawer.hidden=true;ui.menu.setAttribute('aria-expanded','false');send('CloseMenu');sync();
    }
    if(ui.outings)on(ui.outings,'click',event=>bookAction(event,'data-outing','outing'));
    for(const list of [ui.spots,ui.shoreKey])if(list)on(list,'click',event=>bookAction(event,'data-spot','spot'));
    if(ui.outfit)on(ui.outfit,'click',()=>{if(locked()||state.phase!=='Preparing')return;release();menu=true;ui.drawer.hidden=false;page(3);ui.menu.setAttribute('aria-expanded','true');send('OpenMenu');sync();});
    for(const decision of ['keep','release','sell']){
      const button=ui[decision];if(!button)continue;
      on(button,'pointerdown',event=>{
        if(!locked()&&state.catchReady&&event.isPrimary!==false&&(!event.button||event.button===0))
          decisionPress={button,id:event.pointerId,inside:false};
      });
      on(button,'pointerup',event=>{
        if(decisionPress?.button!==button||decisionPress.id!==event.pointerId)return;
        // Touch capture can report the original target even after sliding onto a different choice.
        const box=button.getBoundingClientRect();
        decisionPress.inside=!locked()&&state.catchReady&&
          event.clientX>=box.left&&event.clientX<box.left+box.width&&
          event.clientY>=box.top&&event.clientY<box.top+box.height;
      });
      on(button,'pointercancel',()=>{decisionPress=null;});
      on(button,'click',event=>{
        // A finger from the fight can lift over the new card. Each decision needs its own touch.
        const assistive=!event.pointerType&&!event.detail;
        const fresh=decisionPress?.button===button&&decisionPress.inside&&(!(event.pointerId>0)||event.pointerId===decisionPress.id);
        decisionPress=null;
        if(!locked()&&state.catchReady&&(assistive||fresh)){
          resultReadyAt=nowMs()+450;
          send('Decide',decision);
        }
      });
    }
    for(const [i,tab] of (ui.tabs||[]).entries())on(tab,'click',()=>{if(!menu||background)return;page(i);});
    for(const [i,button] of (ui.lessonButtons||[]).entries())on(button,'click',()=>{if(menu&&!background)send('ReadLesson',String(i));});
    if(ui.city)on(ui.city,'click',()=>{if(!menu&&!background&&state?.region===7&&state.phase==='Explore')send('ToggleCity');});
    function travel(index){
      if(!menu||background||!state?.canTravel||state.readOnly||state.region===index||!FishingTravel.unlocked(state,index))return;
      release();menu=false;ui.drawer.hidden=true;ui.menu.setAttribute('aria-expanded','false');
      send('CloseMenu');send('TravelTo',String(index));ui.menu.focus?.({preventScroll:true});sync();
    }
    for(const buttons of [ui.regionButtons||[],ui.markers||[]])
      buttons.forEach((button,index)=>on(button,'click',()=>travel(index)));
    if(ui.minatoVisit)on(ui.minatoVisit,'click',()=>{if(!ui.minatoVisit.disabled)travel(7);});
    for(const [i,button] of (ui.fishPartButtons||[]).entries())on(button,'click',()=>{if(menu&&!background)FishingNotebookUI.showFishPart(i,ui);});
    if(ui.memories)on(ui.memories,'change',()=>{if(menu&&!background&&!state?.catchReady)send('ReadCatch',ui.memories.value);});
    function movement(x,y){if(!Number.isFinite(x)||!Number.isFinite(y))return;const n=Math.hypot(x,y);if(n<.01)x=y=0;else if(n>1){x/=n;y/=n;}const value=x.toFixed(3)+','+y.toFixed(3);if(value!==lastMove){lastMove=value;send('MoveInput',value);}}
    // A held thumb keeps its screen direction as the camera rounds the quay.
    // Retain the actual contact rather than the previous ground direction.
    let refreshKeys=null;
    function moveAt(event){
      if(!moveOrigin||!Number.isFinite(event.clientX)||!Number.isFinite(event.clientY))return;
      let x=event.clientX-moveOrigin.x,y=moveOrigin.y-event.clientY;
      if(moveOrigin.onPad){
        const dx=event.clientX-moveOrigin.px,dy=moveOrigin.py-event.clientY;
        const radius=Math.hypot(dx,dy),reach=Math.hypot(x,y);
        const ox=moveOrigin.x-moveOrigin.px,oy=moveOrigin.py-moveOrigin.y;
        const shift=Math.hypot(ox,oy);
        // Beyond the stick the thumb can reverse without retracing its full drag.
        // Back on the stick, a sideways turn must follow the painted centre.
        if(radius<=54&&shift>0){
          const sideways=Math.abs(dx*oy-dy*ox)/shift;
          if(radius<=12||dx*ox+dy*oy<=0||sideways>12){
            moveOrigin.x=moveOrigin.px;moveOrigin.y=moveOrigin.py;
            moveOrigin.braking=radius<=12;
            x=dx;y=dy;
          }else{
            // Ease a straight return to rest instead of briefly walking back out.
            const brake=Math.min(1,(radius-12)/28)*Math.min(1,44/Math.max(1,reach));
            x*=brake;y*=brake;
          }
        }else if(reach>54){
          moveOrigin.x+=x*(1-44/reach);moveOrigin.y-=y*(1-44/reach);
          x*=44/reach;y*=44/reach;
        }
        if(radius>12)moveOrigin.braking=false;
        if(moveOrigin.braking)x=y=0;
      }
      const speed=Math.min(1,Math.max(0,(Math.hypot(x,y)-6)/38));
      const pad=ui.pad;
      if(speed>0 && pad?.dataset) delete pad.dataset.guide;
    const pixels=Math.max(1,Math.hypot(x,y));
    pad?.style?.setProperty?.('--wx',x/pixels*speed*41+'%');
    pad?.style?.setProperty?.('--wy',-y/pixels*speed*41+'%');
      moveOrigin.contact={clientX:event.clientX,clientY:event.clientY};
      if(state.walkAxes)moveOrigin.axes=state.walkAxes;
      const basis=moveOrigin.axes;
      if(basis&&basis.x*basis.w-basis.y*basis.z>.00001){
        // Aim along the painted path on the tilted ground, including at the
        // edges of a tall screen. Preserve the original screen-space push strength.
        const dx=x/moveOrigin.width,dy=y/moveOrigin.height;
        x=basis.w*dx-basis.z*dy;
        y=basis.x*dy-basis.y*dx;
      }
      const length=Math.hypot(x,y);
      movement(length?x/length*speed:0,length?y/length*speed:0);
    }
    {
      for(const target of [ui.canvas]){
        on(target,'pointerdown',event=>{
          if(started&&!locked()&&state?.phase==='Explore'&&event.isPrimary===true&&
             (event.pointerType!=='mouse'||event.button===0)&&(movePointer!==null||active!==null))release();
          if(!started||locked()||state?.phase!=='Explore'||active!==null||movePointer!==null||moveKeys.size>0||event.isPrimary===false||
             (event.pointerType==='mouse'&&event.button!==0)||!Number.isFinite(event.clientX)||!Number.isFinite(event.clientY))return;
          const rect=target.getBoundingClientRect();
          if(rect.width<=0||rect.height<=0)return;
          event.preventDefault();
          movePointer=event.pointerId;moveTarget=target;
          const pad=ui.pad?.getBoundingClientRect?.();
          const px=pad?.left+pad?.width/2,py=pad?.top+pad?.height/2;
          // A tap on the destination teaches the stick without stealing a drag.
          const pin=document.getElementById?.('first-step');
          if(pin && !pin.hidden && (!state.nearFishing||state.seekingMark) && pad?.width>0){
            const b=pin.getBoundingClientRect();
            if(Math.hypot(event.clientX-b.left-b.width/2,event.clientY-b.top-b.height/2)<40){
              ui.pad.dataset.guide='pin';
            }
          }
          const onPad=pad?.width>0&&Math.abs(pad.height-pad.width)<4&&Math.hypot(event.clientX-px,event.clientY-py)<=pad.width*.53;
          moveOrigin={onPad,px,py,x:onPad?px:event.clientX,y:onPad?py:event.clientY,width:rect.width,height:rect.height,
                      axes:state.walkAxes,viewportWidth:window.innerWidth,contact:null};
          target.setPointerCapture?.(movePointer);
          moveAt(event);
        });
        on(target,'pointermove',event=>{
          if(target!==moveTarget||event.pointerId!==movePointer||locked())return;
          event.preventDefault();
          // While a browser bar moves, keep a held direction until the next
          // touch movement. Then steer around the stick's new visible centre.
          if(moveOrigin.padResized){
            moveOrigin.padResized=false;
            const pad=ui.pad?.getBoundingClientRect?.();
            if(pad?.width>0&&pad.height>0){
              const px=pad.left+pad.width/2,py=pad.top+pad.height/2;
              if(Math.hypot(px-moveOrigin.px,py-moveOrigin.py)>1){
                Object.assign(moveOrigin,{px,py,x:px,y:py,braking:false});
              }
            }
            const rect=target.getBoundingClientRect();
            if(rect.width>0&&rect.height>0){moveOrigin.width=rect.width;moveOrigin.height=rect.height;}
          }
          moveAt(event);
        });
        for(const name of ['pointerup','pointercancel','lostpointercapture'])on(target,name,event=>{if(target===moveTarget&&event.pointerId===movePointer)stopMove();});
      }
      const directionKeys=['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowLeft','ArrowDown','ArrowRight'];
      function keys(){
        const x=(moveKeys.has('KeyD')||moveKeys.has('ArrowRight')?1:0)-(moveKeys.has('KeyA')||moveKeys.has('ArrowLeft')?1:0);
        const y=(moveKeys.has('KeyW')||moveKeys.has('ArrowUp')?1:0)-(moveKeys.has('KeyS')||moveKeys.has('ArrowDown')?1:0);
        const a=state.walkAxes,r=ui.canvas.getBoundingClientRect();
        if(!a||!r.width||!r.height||a.x*a.w-a.y*a.z<=.00001)return movement(x,y);
        const u=a.w*x/r.width-a.z*y/r.height,v=a.x*y/r.height-a.y*x/r.width,n=Math.hypot(u,v);
        movement(n?u/n:0,n?v/n:0);
      }
      refreshKeys=keys;
      on(window,'keydown',event=>{if(locked()||state?.phase!=='Explore'||movePointer!==null||event.altKey||event.ctrlKey||event.metaKey||event.target?.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(event.target?.tagName)||!directionKeys.includes(event.code))return;event.preventDefault();if(moveKeys.has(event.code))return;moveKeys.add(event.code);keys();});
      on(window,'keyup',event=>{if(!moveKeys.delete(event.code))return;if(moveKeys.size)keys();else movement(0,0);});
    }
    const suspend=()=>{clearDepthTimer();release();background=true;ui.interrupt?.();send('Suspend');sync();};
    const resume=()=>{if(document.hidden)return;background=false;send('Resume');sync();};
    on(document,'visibilitychange',()=>document.hidden?suspend():resume());
    on(window,'blur',suspend);on(window,'pagehide',suspend);on(window,'focus',resume);on(window,'pageshow',resume);
    // A browser toolbar can resize the viewport in mid-drag. Do not orphan
    // the active touch. A lost pointer, pause or rotation still stops it.
    function viewportChanged(){
      if(movePointer===null||!moveOrigin?.viewportWidth||window.innerWidth!==moveOrigin.viewportWidth)release();
      else if(moveOrigin.onPad)moveOrigin.padResized=true;
    }
    on(window,'resize',viewportChanged);on(window,'orientationchange',release);
    return {release,viewportChanged,update(value){
      const justBraked=value.safetyStop&&!state?.safetyStop;
      const modeChanged=state?.phase==='Reeling'&&state.reelMode!==value.reelMode;
      if(!value.warning)steerDistance=0;
      state=value;observeDepth();rememberSchool(value);
      if(!state.catchReady||state.paused)decisionPress=null;
      if(state.phase!=='Aim'||state.paused)clearCastTap();
      if(state.phase!=='Intro')started=true;
      if(state.phase!=='Explore'||state.paused)stopMove();
      else if(!locked()){
        if(movePointer!==null&&moveOrigin?.contact)moveAt(moveOrigin.contact);
        else if(moveKeys.size)refreshKeys?.();
      }
      const keepStroke=state.phase==='Reeling'&&!strike&&!justBraked&&!modeChanged&&!manualStrokeBlocked();
      const keepStrike=strike&&(state.phase==='Bite'||sinkingFloat());
      if((state.paused||(!keepStroke&&!keepStrike))&&(active!==null||winding))release();
      sync();
    },dispose(){clearDepthTimer();release();listeners.forEach(fn=>fn());}};
  }
};
