'use strict';
// One immutable selection per page. One metadata key per notebook, so two
// family members creating notebooks in different tabs cannot lose an entry.
globalThis.FishingProfiles = (() => {
  const directory=location.pathname.slice(0,location.pathname.lastIndexOf('/')+1);
  const root='hmx12-unity-fishing-v1:', prefix=root+'name:'+directory+':';
  const progress=root+'progress:'+directory, receipt=root+'decision:'+directory;
  const old={id:'legacy',icon:0,name:'これまでの手帳'};
  const icons=['さかな','うき','いかり','ヨット'];
  const $=id=>document.getElementById(id);
  let current=null, migration=null, screen, observer, change, canSwitch=false;
  const get=k=>localStorage.getItem(k);
  const key=k=>{
    if(!current)throw new Error('Choose a notebook first');
    return k+':profile:'+current.id;
  };
  function entries(){
    const list=[];
    for(let i=0;i<localStorage.length;i++){
      const k=localStorage.key(i);
      if(!k?.startsWith(prefix))continue;
      const id=k.slice(prefix.length);
      if(!/^[a-f0-9]{24}$/.test(id))continue;
      let data;
      try{data=JSON.parse(get(k));}catch{}
      const valid=typeof data?.name==='string'&&data.name.length>0&&data.name.length<=24;
      list.push({id,name:valid?data.name:'手帳 '+id.slice(0,4),
        icon:Number.isInteger(data?.icon)&&icons[data.icon]?data.icon:0,
        created:Number.isFinite(data?.created)?data.created:0});
    }
    return list.sort((a,b)=>a.created-b.created);
  }
  function add(name,icon){
    const list=entries(), names=new Set([old.name,...list.map(x=>x.name)]);
    const tidy=name.normalize('NFKC').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'').trim();
    if(tidy.length>12||names.has(tidy))return null;
    let n=1;
    while(names.has('つりびと '+n))n++;
    const id=Array.from(crypto.getRandomValues(new Uint8Array(12)),x=>x.toString(16).padStart(2,'0')).join('');
    const book={name:tidy||'つりびと '+n,icon,created:Date.now()};
    if(get(prefix+id)!==null)throw new Error('Duplicate ID');
    const value=JSON.stringify(book);
    localStorage.setItem(prefix+id,value);
    if(get(prefix+id)!==value)throw new Error('Notebook not saved');
    return {...book,id};
  }
  function source(){
    const id=current.id;
    const result={id,progress:get(key(progress)),decision:get(key(receipt)),importing:false,discoveries:0};
    // Only the reserved migration slot may read pre-0.64 progress. PlayerPrefs
    // can be the sole existing copy, so Unity also checks its own scoped key.
    if(id===old.id&&result.progress===null&&result.decision===null){
      result.importing=true;
      result.progress=get(progress);
      result.decision=get(receipt);
      for(let bit=0;bit<21;bit++)
        if(get(root+'discovery:'+directory+':'+bit)==='1')result.discoveries|=1<<bit;
      migration={...result};
    }
    for(const value of [result.progress,result.decision])
      if(value!==null&&(!value.length||value.length>400000))throw new Error('Incomplete save');
    if(!result.importing && (result.progress || result.decision)){
      const backup=key(progress)+':before-minato-066';
      if(get(backup)===null){
        const prior=[result.progress,result.decision].some(raw=>{
          try{return JSON.parse(raw)?.notebook?.catches?.length===7;}catch{return false;}
        });
        if(prior)localStorage.setItem(backup,JSON.stringify({progress:result.progress,decision:result.decision}));
      }
    }
    return result;
  }
  function commit(json){
    // No marker is written on validation or quota failure. A concurrent import
    // or a newer original must be reopened instead of being overwritten.
    if(current.id!==old.id||!migration||get(key(progress))!==null||get(key(receipt))!==null||
       get(progress)!==migration.progress||get(receipt)!==migration.decision)return false;
    localStorage.setItem(key(progress),json);
    migration=null;
    return get(key(progress))===json;
  }
  function filename(){return 'fishing-'+current.id+'.json';}
  function badge(i){
    const shapes=[
      '<path d="M7 14Q15 4 24 14Q15 24 7 14L3 18V10Z"/><circle cx="18.5" cy="13" r="1.25" stroke="none" fill="currentColor"/>',
      '<path d="M15 3V9M10 14h10M4 21q3 3 7 0t7 0q4 3 8 0"/><ellipse cx="15" cy="14" rx="5" ry="6"/>',
      '<circle cx="15" cy="6" r="3"/><path d="M15 9v15M9 12h12M5 17l1 5 4-3m10 0 4 3 1-5M6 22q9 5 18 0"/>',
      '<path d="M4 18h22l-4 5H9ZM14 4V15H6ZM17 8v7h6Z"/>'
    ];
    return '<span class="log-icon log-'+i+'" aria-hidden="true"><svg viewBox="0 0 30 28" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">'+shapes[i]+'</svg></span>';
  }
  function loading(start){
    $('shell').inert=true;
    $('profile-pick').hidden=$('profile-form').hidden=true;
    screen.classList.toggle('editing',false);
    $('profile-loading').hidden=false;
    $('profile-title').textContent=current.name;
    $('profile-version').hidden=true;
    const status=$('profile-status');
    observer=new MutationObserver(()=>{
      const hint=$('hint').textContent;
      if(/準備/.test(hint)){
        status.textContent=hint;
        const progress=hint.match(/(\d+)%/);
        if(progress)$('profile-tide').style.width=Math.min(100,Number(progress[1]))+'%';
      }
      if(/起動でき|とぎれ/.test(hint))closeScreen();
    });
    observer.observe($('hint'),{childList:true,subtree:true,characterData:true});
    start();
  }
  function closeScreen(){
    observer?.disconnect();
    screen?.remove();
    $('shell').inert=false;
    screen=null;
  }
  function update(value){
    if(!current)return;
    if(screen)closeScreen();
    if(!change){
      change=document.createElement('button');
      change.type='button';change.id='profile-switch';
      change.addEventListener('click',()=>{if(canSwitch)location.reload();});
      $('records-page').appendChild(change);
      $('book-owner').textContent=current.id===old.id?old.name:current.name+'の手帳';
    }
    canSwitch=['Intro','Explore','AfterCatch','TripEnd'].includes(value.phase)&&!value.catchReady;
    const label=canSwitch?'ほかの手帳にかえる':'釣りを終えると手帳をかえられるよ';
    if(change.textContent!==label)change.textContent=label;
    change.disabled=!canSwitch;
  }
  function choose(start){
    if(current||screen)return;
    screen=document.createElement('section');
    screen.id='profile-screen';
    screen.setAttribute('aria-labelledby','profile-title');
    screen.innerHTML=scene()+'<div class="log-sheet">'+
      '<h2 id="profile-title">だれの手帳で遊ぶ？</h2><small id="profile-version">v0.87</small>'+
      '<div id="profile-pick"><div id="profile-list"></div>'+
      '<button type="button" id="profile-quick" class="log-go">すぐに はじめる</button>'+
      '<button type="button" id="profile-new">名前をつけて手帳をつくる</button>'+
      '<button type="button" id="profile-legacy">これまでの手帳をひらく</button>'+
      '<label id="render-option">画質<select id="render-quality" aria-label="画質"><option value="fine">きれい</option><option value="light">かるい</option></select></label>'+
      '<p id="profile-note">前の記録がないときは、最初から遊べるよ。</p></div>'+
      '<form id="profile-form" hidden><label for="profile-name">よび名 <small>12文字まで</small></label>'+
      '<input id="profile-name" maxlength="12" autocomplete="off" placeholder="つりびと" enterkeyhint="done">'+
      '<div id="profile-icons" role="group" aria-label="手帳のマーク"></div>'+
      '<button type="submit" class="log-go" id="profile-create">この手帳ではじめる</button>'+
      '<button type="button" id="profile-back">もどる</button></form>'+
      '<div id="profile-loading" hidden><div class="tide-track" aria-hidden="true"><i id="profile-tide"></i></div><p id="profile-status" role="status">水辺を準備中…</p></div>'+
      '<p id="profile-error" role="alert" hidden></p></div>';
    document.body.appendChild(screen);$('shell').inert=true;
    let icon=0;
    function fail(message){
      $('profile-error').textContent=message||'手帳を保存できないよ。ブラウザの空き容量と保存の設定を確認してね。';
      $('profile-error').hidden=false;
    }
    function enter(book){
      if(current)return;
      try{
        if(book.id===old.id){
          for(const setting of ['hmx12-fishing-guide-voice:','hmx12-fishing-game-sound:']){
            const base=setting+directory, scoped=base+':profile:legacy';
            if(get(base)==='off'&&get(scoped)===null)localStorage.setItem(scoped,'off');
          }
        }
        current=Object.freeze(book);
      }catch{return fail();}
      loading(start);
    }
    function create(name){
      try{
        const book=add(name,icon);
        if(!book)return fail('ほかの短いよび名をつけてね。');
        enter(book);
      }catch{fail();}
    }
    function showForm(open){
      $('profile-title').textContent=open?'新しい手帳':'だれの手帳で遊ぶ？';
      $('profile-form').hidden=!open;$('profile-pick').hidden=open;
      $('profile-error').hidden=true;
      screen.classList.toggle('editing',open);
    }
    $('profile-legacy').onclick=()=>enter(old);
    $('profile-quick').onclick=()=>create('');
    $('profile-new').onclick=()=>showForm(true);
    $('profile-back').onclick=()=>showForm(false);
    $('profile-form').onsubmit=e=>{e.preventDefault();create($('profile-name').value);};
    icons.forEach((name,i)=>{
      const item=document.createElement('button');
      item.type='button';item.setAttribute('aria-label',name);
      item.setAttribute('aria-pressed',String(icon===i));item.innerHTML=badge(i);
      item.onclick=()=>{
        icon=i;
        for(const b of $('profile-icons').children)b.setAttribute('aria-pressed',String(b===item));
      };
      $('profile-icons').appendChild(item);
    });
    try{
      const books=entries();
      const known=!!(get(progress)||get(receipt)||get(progress+':profile:legacy')||get(receipt+':profile:legacy'));
      $('profile-quick').hidden=known||books.length>0;
      if(known){
        $('profile-list').appendChild($('profile-legacy'));
        $('profile-legacy').classList.add('log-entry');
        $('profile-legacy').innerHTML=badge(0)+'<span>これまでの手帳</span>';
        $('profile-note').textContent='このブラウザに、一人ずつ記録を残せるよ。';
      }
      for(const book of books){
        const btn=document.createElement('button');
        btn.type='button';btn.className='log-entry';btn.dataset.profile=book.id;
        btn.innerHTML=badge(book.icon)+'<span></span>';
        btn.lastElementChild.textContent=book.name;
        btn.onclick=()=>enter(book);
        $('profile-list').appendChild(btn);
      }
    }catch{fail();}
  }
  function scene(){
    return '<div class="log-sky">'+
      '<img src="cover.jpg?v=087" alt="" fetchpriority="high">'+
      '<strong><svg viewBox="0 0 56 64" aria-hidden="true">'+
      '<g transform="rotate(22 28 32)" stroke="#103962" stroke-width="3">'+
      '<path d="M28 2v12m0 36v10" stroke-linecap="round"/>'+
      '<ellipse cx="28" cy="32" rx="14" ry="20" fill="#fff"/>'+
      '<path d="M14 32a14 20 0 0 1 28 0Q28 39 14 32Z" fill="#ff663a"/>'+
      '<path d="M20 25q1-5 6-7" stroke="#fff" stroke-linecap="round" fill="none"/></g>'+
      '<path d="M4 40q8 7 15 5M26 48q11 2 21-3" stroke="white" fill="none" stroke-width="4" stroke-linecap="round"/></svg>'+
      'ぼくの<em>つり旅</em></strong>'+
      '<svg class="shoreline" viewBox="0 0 400 36" preserveAspectRatio="none" aria-hidden="true">'+
      '<path d="M0 6Q61 27 156 14T311 12T400 12V36H0" fill="white" fill-opacity=".64"/>'+
      '<path d="M0 17Q80 31 184 16T345 17T400 15V36H0" fill="currentColor"/></svg></div>';
  }
  return Object.freeze({choose,update,key,source,commit,filename,get current(){return current;}});
})();
