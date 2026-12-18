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
    $('profile-loading').hidden=false;
    $('profile-title').textContent=current.name;
    const status=$('profile-status');
    observer=new MutationObserver(()=>{
      const hint=$('hint').textContent;
      if(/準備/.test(hint))status.textContent=hint;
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
      document.querySelector('#drawer h2').textContent=current.id===old.id?old.name:current.name+'の手帳';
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
      '<h2 id="profile-title">だれの手帳で遊ぶ？</h2>'+
      '<div id="profile-pick"><div id="profile-list"></div>'+
      '<button type="button" id="profile-quick" class="log-go">すぐに はじめる</button>'+
      '<button type="button" id="profile-new">＋ 名前をつけて手帳をつくる</button>'+
      '<button type="button" id="profile-legacy">これまでの手帳をひらく</button>'+
      '<label id="render-option">画質<select id="render-quality" aria-label="画質"><option value="fine">きれい</option><option value="light">かるい</option></select></label>'+
      '<p id="profile-note">前の記録がないときは、最初から遊べるよ。</p></div>'+
      '<form id="profile-form" hidden><label for="profile-name">よび名 <small>12文字まで</small></label>'+
      '<input id="profile-name" maxlength="12" autocomplete="off" placeholder="つりびと" enterkeyhint="done">'+
      '<div id="profile-icons" role="group" aria-label="手帳のマーク"></div>'+
      '<button type="submit" class="log-go" id="profile-create">この手帳ではじめる</button>'+
      '<button type="button" id="profile-back">もどる</button></form>'+
      '<div id="profile-loading" hidden><p id="profile-status" role="status">水辺を準備中…</p></div>'+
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
    return '<div class="log-sky"><strong>ぼくのつり旅</strong>'+
      '<svg aria-hidden="true" viewBox="0 0 400 208" preserveAspectRatio="xMidYMax slice">'+
      '<defs><linearGradient id="log-ocean" x2="0" y2="1"><stop stop-color="#70c5bb"/><stop offset="1" stop-color="#127481"/></linearGradient></defs>'+
      '<circle cx="302" cy="64" r="35" fill="#fff4ba"/>'+
      '<path fill="#fffbea" d="M0 64h101a22 22 0 0 0-28-10A36 36 0 0 0 7 50H0M250 76h171V51q-14-7-27 1a30 30 0 0 0-52 1q-17-4-22 14h-50Z"/>'+
      '<path d="M0 120L42 95l23 4 43-21 67 31 33-10 40 8 22-3 45 5 23-12 62 11v28H0" fill="#88b8ad"/>'+
      '<path fill="#548e8c" d="M0 114h18V99h12v15h24v7h20v-15h9v10h40v6h80v-6h12v6h7v-14h15v14h38v-5h32v-5h23v6h70v17H0"/>'+
      '<g fill="none" stroke="#3b7779" stroke-width="3"><path d="M17 125V73h8v52m32 0V81h8v44M0 89h137M25 73l57 16M65 81l43 8m-17 0v21m29-21v14"/>'+
      '<path stroke="#38666a" stroke-width="2" d="M326 19q8-3 14 4 2-8 12-10m7 20q4-2 9 3 1-5 8-6"/></g>'+
      '<path d="M0 124h400v84H0Z" fill="url(#log-ocean)"/>'+
      '<path fill="#335d64" d="M0 114h126v8H0Zm12 7h5v17h-5Zm25 0h5v17h-5Zm25 0h5v17h-5Zm25 0h5v17h-5Zm25 0h5v17h-5Z"/>'+
      '<g stroke-linecap="round" fill="none" stroke="#b4e6d6" stroke-width="2"><path d="M6 146h62m24 11h33m64-17h19m26 17h17m-218 8h30m69 7h45m-174 9h45m288-35h55m-32 31h33"/>'+
      '<path stroke="#ffe8a5" stroke-width="3" d="M273 130h51m-35 6h41m-56 7h44m-18 7h26m-56 8h46m-11 9h29"/></g>'+
      '<g transform="translate(207 83)"><path d="M0 64h64l-9 10H9Z" fill="#fc8555"/><path d="M30 61V13L2 61ZM34 61V24L55 61Z" fill="#fff6dc"/></g>'+
      '<path d="M0 185Q60 170 131 188T265 186Q333 172 400 187V208H0Z" fill="#fff9ea"/>'+
      '</svg></div>';
  }
  return Object.freeze({choose,update,key,source,commit,filename,get current(){return current;}});
})();
