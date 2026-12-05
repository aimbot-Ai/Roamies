import * as React from "react"
import { useIsStaticRenderer, addPropertyControls, ControlType } from "framer"
const artwork={"Speaker":"SPEAKER_WEBP","Worker":"https://framerusercontent.com/images/OaCmHDq2Dl8ymp2XD36WbcNrgqs.webp","Browser":"https://framerusercontent.com/images/C2M3zHUXn0sqs6FywM6KhviZ4.webp"}
function GlassSurface({position, radius, children}: {position: React.CSSProperties; radius: number; children: React.ReactNode}) {
    const id = "griffin-lens-" + React.useId().replace(/[^a-zA-Z0-9_-]/g, "")
    const ref = React.useRef<HTMLDivElement>(null)
    const [map, setMap] = React.useState<{url:string; w:number; h:number} | null>(null)
    const staticRender = useIsStaticRenderer()
    React.useEffect(() => {
        if (staticRender || !ref.current || !/Chrome|Chromium|Edg\//.test(navigator.userAgent) || typeof ResizeObserver === "undefined") return
        const el = ref.current
        const update = () => {
            const w = el.clientWidth, h = el.clientHeight
            if (w < 2 || h < 2) return
            const r = Math.min(radius, w/2, h/2)
            const c = document.createElement("canvas")
            c.width = w; c.height = h
            const ctx = c.getContext("2d")
            if (!ctx) return
            const img = ctx.createImageData(w,h)
            for(let y=0; y<h; y++) for(let x=0; x<w; x++) {
                const dx=x+.5-w/2, dy=y+.5-h/2
                const u=Math.abs(dx)-w/2+r, v=Math.abs(dy)-h/2+r
                const a=Math.max(u,0), b=Math.max(v,0), len=Math.hypot(a,b)
                const dist=r-len-Math.min(Math.max(u,v),0)
                const t=Math.max(0, Math.min(1,dist/12))
                const strength=dist < 0 ? 0 : Math.sin(Math.PI*t)*(1-.55*t)
                const nx=(len ? a/len : u>v ? 1 : 0)*Math.sign(dx)
                const ny=(len ? b/len : v>=u ? 1 : 0)*Math.sign(dy)
                const i=4*(y*w+x)
                img.data[i]=128+115*strength*nx; img.data[i+1]=128+115*strength*ny
                img.data[i+2]=128; img.data[i+3]=255
            }
            ctx.putImageData(img,0,0)
            setMap({url:c.toDataURL(),w,h})
        }
        update()
        const ro = new ResizeObserver(update)
        ro.observe(el)
        return () => ro.disconnect()
    }, [radius, staticRender])
    return <div ref={ref} style={{position:"absolute", ...position, borderRadius:radius, isolation:"isolate", color:"#f7f7f7",pointerEvents:"none"}}>
        {map && <svg aria-hidden="true" width="0" height="0" style={{position:"absolute"}}><defs>
            <filter id={id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
                <feImage href={map.url} x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="lens"/>
                <feDisplacementMap in="SourceGraphic" in2="lens" scale="19" xChannelSelector="R" yChannelSelector="G"/>
            </filter>
        </defs></svg>}
        <div aria-hidden="true" style={{position:"absolute",inset:0,borderRadius:"inherit",
            WebkitBackdropFilter:"blur(9px)",backdropFilter:map ? "url(#"+id+") blur(7px)" : "blur(10px)",
            background:"linear-gradient(155deg,rgba(240,248,255,.15),rgba(141,156,177,.055) 37%,rgba(16,24,36,.24) 74%,rgba(210,229,255,.09))",
            border:"1px solid rgba(231,240,255,.22)",boxSizing:"border-box",
            boxShadow:"inset 0 1px 1px rgba(245,251,255,.24), inset 0 -1px 2px rgba(206,226,255,.14),0 5px 15px rgba(0,0,0,.20)"}}/>
        {children}
    </div>
}

const paths:Record<string,string>={
 footerNew:"M12 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M10 15l1-4 8-8 3 3-8 8Z",
 footerVM:"M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM8 21h8m-4-4v4",
 footerSettings:"m10 3 4 0 .7 2.4 2 .9L19 5.7l2 3.5-1.8 1.7v2.2l1.8 1.7-2 3.5-2.3-.6-2 .9-.7 2.4h-4l-.7-2.4-2-.9-2.3.6-2-3.5 1.8-1.7v-2.2L3 9.2l2-3.5 2.3.6 2-.9ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
 search:"M16 16l5 5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z",
 plus:"M12 5v14M5 12h14", pin:"M13 3l8 8-4 1-4 4-5-5 4-4zM10 14l-6 6",
 edit:"M4 20l1-5L16 4l4 4L9 19zM14 6l4 4", close:"m6 6 12 12M18 6 6 18",
 photo:"M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6M15 8h.01", clip:"M8 14l7-7a3 3 0 0 1 4 4l-9 9a5 5 0 0 1-7-7l9-9",
 chevron:"m9 5 7 7-7 7", monitor:"M3 4h18v12H3zM12 16v4m-4 0h8",
 rules:"M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6",
 grid:"M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 17h6m-3-3v6",
 cloud:"M6 17a4 4 0 0 1-.5-8 6 6 0 0 1 11.7.3A4 4 0 0 1 18 17M12 14v7m-3-3 3 3 3-3"
}
function Icon({kind,size=17}:{kind:string;size?:number}){return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={paths[kind]}/></svg>}
type Kind=keyof typeof artwork
function Avatar({kind,size}:{kind:Kind;size:number}){return <img alt="" draggable={false} src={artwork[kind]} style={{width:size,height:size,objectFit:"contain",flexShrink:0}}/>}
const roster=[
 ["Neuron 1","I checked the handoff notes.","Worker"],
 ["Neuron 2","The first pass is ready for review.","Worker"],
 ["Neuron 3","I found a gap in the evidence.","Worker"],
 ["Neuron 4","The summary is ready for Speaker.","Worker"],
 ["Browser Neuron 1","I found the original source.","Browser"],
 ["Browser Neuron 2","The reference links are ready.","Browser"],
] as const
const ink="#f4f5f6", muted="#a9acb1";
const plain:React.CSSProperties={padding:0,border:0,background:"transparent",color:"inherit",cursor:"pointer",font:"inherit"}
const circle:React.CSSProperties={...plain,width:34,height:34,borderRadius:30,border:"1px solid #393b3e",background:"rgba(255,255,255,.03)",display:"inline-grid",placeItems:"center"}
const line:React.CSSProperties={display:"flex",alignItems:"center",justifyContent:"space-between",gap:10}
function Card({children}:{children:React.ReactNode}){return <section style={{position:"relative",borderRadius:16}}>
    <GlassSurface position={{inset:0}} radius={16}>{null}</GlassSurface>
    <div style={{position:"relative",padding:"13px 15px",minWidth:0}}>{children}</div>
</section>}
const railColor="#151515"
function SidebarGlyph({expanded}:{expanded:boolean}){
 return <svg aria-hidden="true" width="24" height="20" viewBox="0 0 24 20" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" style={{transform:expanded?"none":"scaleX(-1)"}}><path d="M10 5h10M10 10h10M10 15h10M7 6.5 3.5 10 7 13.5"/></svg>
}
export const GriffinNavigation = React.createContext<{home:()=>void;newChat:()=>void}|null>(null)
function WorkplaceRailFooter({onMonitor}:{onMonitor:()=>void}){
 const nav=React.useContext(GriffinNavigation)
 const toGriffin=(fresh:boolean)=>{if(nav){(fresh?nav.newChat:nav.home)();return}if(fresh){try{sessionStorage.setItem("griffin-preview-start-fresh","1")}catch{}}window.location.assign("/")}
 const button:React.CSSProperties={...plain,display:"grid",placeItems:"center",color:"#f5f5f5",cursor:"default",minWidth:0};
 return <footer aria-label="Workplace shortcuts" style={{flexShrink:0,padding:"10px 14px 22px",display:"flex",alignItems:"center",gap:12}}>
  <div style={{minWidth:0,flex:"1 1 0",height:43,display:"grid",gridTemplateColumns:"minmax(0,1.6fr) repeat(3,minmax(0,1fr))",alignItems:"stretch",padding:2,border:"1px solid #4b4b4b",borderRadius:24,boxSizing:"border-box",background:"linear-gradient(178deg,rgba(255,255,255,.22) 0%,rgba(255,255,255,.07) 14%,rgba(5,5,5,.22) 50%,rgba(255,255,255,.08) 100%), #1a1a1a",boxShadow:"inset 0 1px 3px #ffffff35,inset 0 -1px 5px #ffffff19"}}>
   <button type="button" onClick={()=>toGriffin(true)} title="New chat" aria-label="New chat" style={{...button,display:"flex",alignItems:"center",justifyContent:"center",gap:3,fontSize:13,cursor:"pointer",fontWeight:700}}><Icon kind="footerNew" size={15}/>New</button>
   <button type="button" title="Return to Griffin chat" aria-label="Home" onClick={()=>toGriffin(false)} style={{...button,cursor:"pointer"}}><svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></svg></button>
   <button type="button" title="Open Virtual Monitor" aria-label="Virtual Computer" onClick={onMonitor} style={{...button,cursor:"pointer"}}><Icon kind="footerVM" size={20}/></button>
   <button type="button" disabled title="Settings is not connected in this preview" aria-label="Settings" style={button}><Icon kind="footerSettings" size={19}/></button>
  </div>
  <button type="button" disabled aria-label="Account" style={{...button,flex:"0 0 37px",height:37,borderRadius:"50%",background:"#5b6874",fontSize:20}}>M</button>
 </footer>
}
function InspectorSection({flat,last=false,children}:{flat:boolean;last?:boolean;children:React.ReactNode}){
 return flat?<section style={{padding:"12px 4px",borderBottom:last?0:"1px solid #303030"}}>{children}</section>:<Card>{children}</Card>
}
type Risk="High"|"Medium"|"Low"
const riskCopy:Record<Risk,string>={High:"Approve every computer command.",Medium:"Ask about unfamiliar or consequential commands.",Low:"Fewer prompts for allowed routine commands."}
const pref=[["Personality","Default","Analytical","Direct"],["Model","Auto-select"],["Voice","Helios 1.0×"],["Language","Auto-detect","English"]] as const

type Handoff = {from:string; to:string; kind:Kind; text:string; attachment?:string}
const collectiveSample:Handoff[]=[
 {from:"Speaker",to:"Browser Neuron 1",kind:"Speaker",text:"Can you check the launch date?"},
 {from:"Browser Neuron 1",to:"Speaker",kind:"Browser",text:"The announcement doesn’t give a date. I attached the source notes.",attachment:"Source notes.md"},
 {from:"Speaker",to:"Neuron 1",kind:"Speaker",text:"Use the notes and leave the date unconfirmed."},
 {from:"Neuron 1",to:"Speaker",kind:"Worker",text:"Got it. I’ll flag it in the draft."},
]
const personalOutput=[
 ["I assigned the source check to Browser Neuron 1.","I reviewed the source notes. They don’t support a launch date.","I handed just the relevant notes to Neuron 1."],
 ["I was assigned the first draft.","I checked the source notes and marked the launch date unconfirmed.","I handed the draft back to the Speaker."],
 ["I was assigned to review the draft.","I checked the claims against the source notes.","I flagged the unsupported date and returned my review."],
 ["I was assigned to link the evidence.","I matched the supported claims to the source passages.","I returned the linked draft to the Speaker."],
 ["I was assigned the final summary.","I summarized the verified findings without adding a date.","I sent the summary to the Speaker."],
]
const commandInfo:Record<string,[string,string]>={
 revise:["Revise","Ask Griffin to have the Speaker double-check or redo a specific piece of work."],
 redirect:["Redirect","Ask Griffin to change the direction or priority of this assignment."],
 question:["Question","Ask Griffin a question about this assignment or handoff."],
 permissions:["Permissions","No pending approvals in this preview. Commands never grant additional access."],
 showreasoning:["Approach summary","The Speaker checked the announcement notes for a launch date. The example notes don’t give one, so the draft keeps it unconfirmed."],
 proof:["Evidence","Source notes.md is a sample attachment. No verified source excerpt in this preview establishes a launch date."],
}
type CommandKey=keyof typeof commandInfo
function SpeakerCommandBox({startOpen=false}:{startOpen?:boolean}){
 const [open,setOpen]=React.useState(startOpen),[panel,setPanel]=React.useState(""),[command,setCommand]=React.useState<CommandKey|null>(null)
 const [value,setValue]=React.useState(""),[notice,setNotice]=React.useState(""),[model,setModel]=React.useState("Auto"),[attachments,setAttachments]=React.useState<string[]>([])
 const root=React.useRef<HTMLElement>(null),plus=React.useRef<HTMLButtonElement>(null),picker=React.useRef<HTMLInputElement>(null)
 React.useEffect(()=>{
  if(!open)return
  const close=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node)){setOpen(false);setPanel("")}}
  const escape=(e:KeyboardEvent)=>{if(e.key==="Escape"){setOpen(false);setPanel("");plus.current?.focus()}}
  document.addEventListener("pointerdown",close);document.addEventListener("keydown",escape)
  return()=>{document.removeEventListener("pointerdown",close);document.removeEventListener("keydown",escape)}
 },[open])
 const pick=(accept:string)=>{if(picker.current){picker.current.accept=accept;picker.current.click()}setOpen(false);setPanel("")}
 const row:React.CSSProperties={...plain,...line,width:"100%",borderRadius:7,padding:"8px 9px",textAlign:"left",color:ink,fontSize:13}
 const popup:React.CSSProperties={position:"absolute",left:22,bottom:"calc(100% + 8px)",zIndex:8,width:"min(278px, calc(100% - 44px))",background:"#191a1bf5",backdropFilter:"blur(12px)",border:"1px solid #393b3e",borderRadius:15,boxShadow:"0 8px 30px #000a",padding:8,boxSizing:"border-box"}
 return <section ref={root} aria-label="Speaker commands" style={{position:"relative",width:"min(640px, 100%)",margin:"0 auto 9px",height:150,borderRadius:30,background:"#1d1d1d",border:"1px solid #303030",boxSizing:"border-box",padding:"19px 22px 15px",display:"flex",flexDirection:"column",justifyContent:"space-between",color:ink}}>
  <div style={{display:"flex",gap:"5px 16px",flexWrap:"wrap",alignContent:"start"}}>{Object.keys(commandInfo).map(key=><button type="button" key={key} style={{...plain,color:"#a3daff",font:"14px ui-monospace, monospace",padding:"2px 0"}} onClick={()=>{setOpen(false);setCommand(command===key?null:key);setValue("");setNotice("")}}>{"/"+key}</button>)}</div>
  {(notice||attachments.length>0)&&<div role="status" style={{fontSize:12,color:muted,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{notice || "Staged locally: "+attachments.join(", ")}</div>}
  <button ref={plus} type="button" aria-label="Open attachments and model menu" aria-expanded={open} aria-controls="speaker-plus-popover" style={{...plain,width:25,height:26,display:"grid",placeItems:"center",color:"#a2a8b1"}} onClick={()=>{setCommand(null);setOpen(!open);setPanel("")}}><Icon kind="plus" size={19}/></button>
  <input ref={picker} type="file" multiple hidden onChange={e=>{setAttachments(old=>[...old,...Array.from(e.target.files||[]).map(f=>f.name)]);setNotice("");e.currentTarget.value=""}}/>
  {open&&<div id="speaker-plus-popover" aria-label="Attachments and model" style={popup}>
   <div style={{fontSize:11,color:muted,padding:"5px 9px 3px"}}>Attachments</div>
   <button type="button" onClick={()=>pick("image/*")} style={{...row,justifyContent:"flex-start"}}><Icon kind="photo" size={16}/>Photos</button>
   <button type="button" onClick={()=>pick("")} style={{...row,justifyContent:"flex-start"}}><Icon kind="clip" size={16}/>Files</button>
   <div style={{borderTop:"1px solid #363739",margin:"5px 5px 0",fontSize:11,color:muted,padding:"8px 4px 3px"}}>Model</div>
   <button type="button" aria-pressed={model==="Auto"} style={{...row,background:model==="Auto"?"#2c2d2f":"transparent"}} onClick={()=>{setModel("Auto");setPanel("")}}>Auto{model==="Auto"&&<span aria-hidden="true">✓</span>}</button>
   <button type="button" aria-expanded={panel==="local"} style={row} onClick={()=>setPanel(panel==="local"?"":"local")}>Local models<span style={{color:muted}}>Ollama</span></button>
   {panel==="local"&&<><button type="button" aria-pressed={model==="Local"} style={{...row,paddingLeft:19,background:model==="Local"?"#2c2d2f":"transparent"}} onClick={()=>setModel("Local")}>Use local model{model==="Local"&&<span aria-hidden="true">✓</span>}</button><div style={{fontSize:11,color:muted,padding:"4px 9px"}}>Model selection is preview only.</div></>}
   <button type="button" aria-expanded={panel==="providers"} style={row} onClick={()=>setPanel(panel==="providers"?"":"providers")}>Connected providers<Icon kind="chevron" size={14}/></button>
   {panel==="providers"&&<div style={{fontSize:11,color:muted,padding:"4px 9px 7px"}}>No providers connected in this preview.</div>}
  </div>}
  {command&&<div style={popup} aria-label={commandInfo[command][0]}>
   <div style={{...line,padding:"5px 6px"}}><strong>{commandInfo[command][0]}</strong><button type="button" style={plain} aria-label="Close command" onClick={()=>setCommand(null)}><Icon kind="close" size={16}/></button></div>
   <p style={{margin:"4px 6px 8px",fontSize:12,lineHeight:1.45,color:muted}}>{commandInfo[command][1]}</p>
   {["revise","redirect","question"].includes(command)&&<form onSubmit={e=>{e.preventDefault();if(!value.trim())return;setNotice("Preview only. No request was sent to Griffin.");setCommand(null);setValue("")}} style={{padding:"0 6px 6px"}}>
    <input aria-label="Request for Griffin" value={value} onChange={e=>setValue(e.target.value)} placeholder="Tell Griffin what you need…" style={{width:"100%",boxSizing:"border-box",padding:7,border:"1px solid #46484b",borderRadius:7,background:"#121214",color:ink,font:"inherit",fontSize:12}}/>
    <button type="submit" disabled={!value.trim()} style={{...plain,color:"#a3daff",marginTop:8,fontSize:12,opacity:value.trim()?1:.55}}>Preview request</button>
   </form>}
  </div>}
 </section>
}
function WorkplaceFeed({view,active,names,inspector}:{view:"Group Chat"|"Personal";active:number;names:string[];inspector:boolean}){
 const staticRender=useIsStaticRenderer()
 const [count,setCount]=React.useState(3),[unseen,setUnseen]=React.useState(false),[attachment,setAttachment]=React.useState(false)
 const scroll=React.useRef<HTMLDivElement>(null),following=React.useRef(true)
 const label=(v:string)=>v==="Speaker"?names[0]:names[roster.findIndex(r=>r[0]===v)+1]||v
 const isGroup=view==="Group Chat", name=names[active+1], visible=staticRender?4:count
 React.useEffect(()=>{if(staticRender||count===4)return;const timer=setTimeout(()=>setCount(4),2400);return()=>clearTimeout(timer)},[staticRender,count])
 const bottom=()=>{const el=scroll.current;if(el)el.scrollTop=el.scrollHeight;following.current=true;setUnseen(false)}
 React.useEffect(()=>{setAttachment(false);bottom()},[view,active])
 React.useEffect(()=>{if(!isGroup)return;if(following.current)bottom();else setUnseen(true)},[visible])
 return <main aria-label={isGroup?"Collective group chat":name+" output"} style={{position:"absolute",left:"max(20.84%, 204px)",right:inspector?"max(16.62%, 230px)":"0px",top:124,bottom:active<0&&isGroup?186:20,pointerEvents:"auto"}}>
  <div ref={scroll} onScroll={()=>{const el=scroll.current;if(!el)return;following.current=el.scrollHeight-el.clientHeight-el.scrollTop<=32;if(following.current)setUnseen(false)}} style={{height:"100%",overflowY:"auto",overscrollBehavior:"contain",scrollbarWidth:"none",padding:"0 26px",boxSizing:"border-box"}}>
   <div style={{maxWidth:820,margin:"0 auto",paddingBottom:16}}>
    <header style={{margin:"0 0 22px 43px"}}><strong style={{fontSize:17}}>{isGroup?"Collective":"Personal Output"}</strong><div style={{color:"#9a9da3",fontSize:11,marginTop:4}}>{isGroup?"Research report · Sample conversation":name+" · Sample work log"}</div></header>
    <div style={{display:"grid",gap:17,maxWidth:695}}>
    {isGroup?<>
     {collectiveSample.slice(0,visible).map((m,i)=><article key={i} style={{display:"flex",alignItems:"flex-start",gap:10}}><div style={{paddingTop:8}}><Avatar kind={m.kind} size={32}/></div><div style={{minWidth:0}}>
      <div style={{margin:"0 0 4px 2px",color:m.kind==="Speaker"?"#a3daff":"#d4d9df",fontSize:13,fontWeight:650}}>{label(m.from)}</div>
      <div style={{borderRadius:12,background:"#111b24",color:"#edf3fa",padding:"8px 11px",fontSize:14,lineHeight:1.5,width:"fit-content",overflowWrap:"anywhere"}}><span style={{color:"#50d6ff"}}>@{label(m.to)}</span>{" "+m.text}</div>
      {m.attachment&&<><button type="button" aria-expanded={attachment} onClick={()=>setAttachment(!attachment)} style={{...plain,display:"flex",alignItems:"center",gap:7,background:"#16202a",borderRadius:8,padding:"7px 9px",marginTop:5,fontSize:12}}><Icon kind="rules" size={14}/>{m.attachment}</button>{attachment&&<p style={{fontSize:12,color:muted,margin:"6px 2px 0"}}>Sample note: the announcement does not provide a launch date.</p>}</>}
     </div></article>)}
     {visible===3&&<div role="status" style={{color:"#a3daff",fontSize:12,marginLeft:42}}>✦ &nbsp;Synthesizing…</div>}
    </>:active>=4?<p style={{color:muted,marginLeft:43}}>Browser output has its own preview and is not set up here.</p>:personalOutput[active+1].map((entry,i)=><article key={i} style={{display:"flex",gap:10,alignItems:"center"}}><Avatar kind={active<0?"Speaker":"Worker"} size={32}/><div style={{background:"#111b24",color:"#edf3fa",padding:"9px 12px",borderRadius:12,fontSize:14,lineHeight:1.5}}>{entry}</div></article>)}
    </div>
   </div>
  </div>
  {unseen&&isGroup&&<button type="button" onClick={bottom} style={{...plain,position:"absolute",bottom:8,left:"50%",transform:"translateX(-50%)",border:"1px solid #42566a",background:"#18212a",color:"#c6e7ff",padding:"6px 12px",borderRadius:18,fontSize:12}}>New messages ↓</button>}
 </main>
}

type WorkplaceView="Group Chat"|"Personal"|"Output"
type InspectorView="Activity"|"Terminal"|"Library"
type PreviewState="Default"|"Output and Terminal"|"Library"|"Plus menu"|"Personal"
type EventType="request"|"result"|"handoff"
const eventLog:[string,string,EventType,string,string][]=[
 ["14:14:00","evt_001","request","speaker","check launch date"],
 ["14:14:12","evt_002","result","browser_1","date not listed"],
 ["14:14:15","evt_003","handoff","speaker","pass notes to neuron_1"],
 ["14:15:02","evt_004","result","neuron_1","date unconfirmed"],
 ["14:16:01","evt_005","handoff","neuron_1","draft ready for review"],
]
const eventColors:Record<EventType,string>={request:"#6cb7ff",result:"#79dec8",handoff:"#edc675"}
function OutputHistory({inspector}:{inspector:boolean}){
 const staticRender=useIsStaticRenderer()
 const [count,setCount]=React.useState(3),[follow,setFollow]=React.useState(true),[changed,setChanged]=React.useState(false)
 const following=React.useRef(true),feed=React.useRef<HTMLDivElement>(null)
 const shown=staticRender?eventLog.length:count
 const jump=()=>{
  const el=feed.current
  if(el)el.scrollTop=el.scrollHeight
  following.current=true;setFollow(true);setChanged(false)
 }
 React.useEffect(()=>{
  if(staticRender||count===eventLog.length)return
  const timer=setTimeout(()=>setCount(n=>Math.min(eventLog.length,n+1)),1000)
  return()=>clearTimeout(timer)
 },[staticRender,count])
 React.useEffect(()=>{
  if(following.current)jump();else setChanged(true)
 },[shown])
 return <main aria-label="Output chat history" style={{position:"absolute",left:"max(20.84%, 204px)",right:inspector?"max(16.62%, 230px)":"0px",top:135,bottom:24,pointerEvents:"auto",padding:"0 clamp(20px, 3.35vw, 64px)",display:"flex",flexDirection:"column",boxSizing:"border-box",font:"14px ui-monospace, SFMono-Regular, Consolas, monospace"}}>
  <header style={{display:"flex",alignItems:"center",gap:14,marginBottom:18,flexShrink:0}}>
   <span>Chat history</span>
   <span style={{color:follow?"#a8df9d":"#b7b7b7",display:"inline-flex",alignItems:"center",gap:6}}><span aria-hidden="true" style={{width:8,height:8,borderRadius:"50%",background:follow?"#8bd779":"#858585"}}/>{follow?"Following":"Paused"}</span>
   {!follow&&<button type="button" style={{...plain,color:"#a3daff",fontSize:12}} onClick={jump}>{changed?"New events ↓":"Jump to latest ↓"}</button>}
  </header>
  <div ref={feed} role="log" aria-label="Chat events" tabIndex={0} onScroll={()=>{const el=feed.current;if(!el)return;following.current=el.scrollHeight-el.clientHeight-el.scrollTop<=24;setFollow(following.current);if(following.current)setChanged(false)}} style={{flex:1,minHeight:0,overflowY:"auto",scrollbarWidth:"none",overscrollBehavior:"contain"}}>
   {eventLog.slice(0,shown).map(([time,id,kind,author,message])=><div key={id} style={{display:"grid",gridTemplateColumns:"10ch 9ch 9ch minmax(0,1fr)",gap:"0 .6ch",lineHeight:1.9}}>
    <time style={{color:"#999ba1"}}>{time}</time><span style={{color:"#c3a8ec"}}>{id}</span><span style={{color:eventColors[kind]}}>{kind}</span><span style={{color:"#e8dfcb",overflowWrap:"anywhere"}}>{author}: {message}</span>
   </div>)}
  </div>
 </main>
}
function TerminalPreview(){
 return <section aria-label="Read-only terminal sample" style={{margin:"6px 15px 17px",display:"flex",flexDirection:"column",flex:1,minHeight:0,border:"1px solid #343537",borderRadius:12,overflow:"hidden",background:"linear-gradient(155deg,#121213,#171719)"}}>
  <header style={{...line,borderBottom:"1px solid #303034",padding:"12px",gap:7,fontSize:12}}><strong>Windows PowerShell</strong><span style={{color:muted,fontSize:10,textAlign:"right"}}>Read-only · Sample</span></header>
  <pre tabIndex={0} style={{margin:0,padding:12,flex:1,minHeight:0,overflow:"auto",scrollbarWidth:"none",whiteSpace:"pre-wrap",overflowWrap:"anywhere",font:"12px/1.75 ui-monospace, SFMono-Regular, Consolas, monospace",color:"#d5e1e9"}}><span style={{color:"#ecc46e"}}>PS&gt; </span><span style={{color:"#a1d9ee"}}>Get-ChildItem</span>{" -File .\\outputs\n\nsource-notes.md\ndraft-report.md\n\nExit code: "}<span style={{color:"#9bd771"}}>0</span></pre>
 </section>
}
const sampleRunFiles=[["source-notes.md","files"],["draft-report.md","files"]] as const
const sampleLibraryFiles=[["preview.png","media"],["research-notes.md","files"],["final-report.md","files"]] as const
function WorkplaceLibrary(){
 const [query,setQuery]=React.useState(""),[filter,setFilter]=React.useState("All"),[selected,setSelected]=React.useState("")
 const matching=sampleLibraryFiles.filter(([filename,type])=>(filter==="All"||filter.toLowerCase()===type)&&filename.toLowerCase().includes(query.trim().toLowerCase()))
 const fileRow=(filename:string,type:string)=><button key={filename} type="button" aria-pressed={selected===filename} onClick={()=>setSelected(selected===filename?"":filename)} style={{...plain,display:"flex",alignItems:"center",gap:9,padding:"8px 10px",width:"100%",textAlign:"left",border:"1px solid #38393a",borderRadius:10,background:selected===filename?"#24272b":"#181819",fontSize:13}}><Icon kind={type==="media"?"photo":"rules"} size={16}/><span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{filename}</span></button>
 return <section aria-label="Library" style={{display:"grid",gap:7}}>
  <strong style={{margin:"6px 0 4px"}}>This run</strong>
  {sampleRunFiles.map(([n,t])=>fileRow(n,t))}
  <div style={{borderTop:"1px solid #3a3a3a",margin:"9px 0 2px",paddingTop:12}}><strong>Library</strong></div>
  <label style={{display:"flex",alignItems:"center",gap:8,border:"1px solid #444",borderRadius:20,padding:"6px 10px",color:muted}}><Icon kind="search" size={14}/><input aria-label="Search library" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search" style={{width:"100%",minWidth:0,border:0,background:"transparent",color:ink,font:"inherit",fontSize:12}}/></label>
  <div role="group" aria-label="Filter library files" style={{display:"flex",gap:6,margin:"3px 0 6px"}}>{["All","Media","Files"].map(v=><button key={v} type="button" aria-pressed={filter===v} style={{...plain,borderRadius:99,padding:"5px 10px",fontSize:12,color:filter===v?"#151515":ink,background:filter===v?"#d3d3d3":"#282828"}} onClick={()=>setFilter(v)}>{v}</button>)}</div>
  {matching.length?matching.map(([n,t])=>fileRow(n,t)):<span style={{color:muted,fontSize:12}}>No matching files.</span>}
  {selected&&<p role="status" style={{fontSize:12,color:muted,margin:"5px 0"}}>{selected} · Sample file, not connected</p>}
 </section>
}

const monitorDesktopArt = {
 browser:{url:"https://framerusercontent.com/images/eHxp0MMJudNIaa6zrbAdYb0s8.jpeg",x:325,y:115,w:883,h:511,alt:"Silver Browser desktop with Chrome on its taskbar"},
 neuron:{url:"https://framerusercontent.com/images/zA2BrnvPa215GVoo1IDMuhDlA.jpeg",x:325,y:116,w:880,h:507,alt:"Dark Neuron desktop with Windows Store on its taskbar"},
}
const monitorArtFor=(agent:string)=>agent.startsWith("Browser Neuron ")?"browser":"neuron"

type MonitorTab="Connections"|"Output"|"Terminal"
const monitorWindowNext=(state:string,action:string)=>{
 if(action==="expand")return state==="expanded"?"normal":"expanded"
 if(action==="minimize")return state==="expanded"?"normal":"minimized"
 if(action==="restore")return "normal"
 return state
}
function MonitorChrome({expanded,onToggle,onMinus,onMinimize}:{expanded:boolean;onToggle:()=>void;onMinus:()=>void;onMinimize:()=>void}){
 const controls=[
  {label:expanded?"Exit full screen":"Full screen",action:onToggle,shape:expanded?"M3 3l4 4H4m3 0V4m6 9-4-4h3m-3 0v3":"M3 7V3h4M3 3l4 4m6 2v4H9m4 0L9 9"},
  {label:expanded?"Minimize to normal view":"Minimize",action:onMinus,shape:"M4 8h8"},
  {label:expanded?"Restore window":"Maximize window",action:onToggle,shape:expanded?"M5 5V3h8v8h-2M3 5h8v8H3z":"M4 4h8v8H4z"},
  {label:"X: minimize monitor",action:onMinimize,shape:"m4 4 8 8m0-8-8 8"},
 ]
 return <div aria-label="Virtual Monitor window controls" style={{display:"flex",height:32,alignItems:"stretch"}}>
 {controls.map(({label,action,shape},i)=><button key={i} title={label} aria-label={label} type="button" onClick={action} style={{...plain,display:"grid",placeItems:"center",width:36,height:32,background:"transparent",borderRadius:3,color:"#ededed",cursor:"pointer",outlineOffset:-2}}><svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={shape}/></svg></button>)}
 </div>
}
function MonitorDesktopSurface({agent,watching,wide=false}:{agent:string;watching:boolean;wide?:boolean}){
 const art=monitorDesktopArt[monitorArtFor(agent)];
 return <div aria-label="Virtual desktop preview" style={{flex:"0 0 auto",alignSelf:"center",width:wide?"min(76.7cqw, calc(160cqh - 133px))":"min(100%, calc(160dvh - 275px))",aspectRatio:art.w+" / "+art.h,minHeight:0,position:"relative",background:"#15171c",borderRadius:5,overflow:"hidden"}}>
  <img src={art.url} alt={art.alt} draggable={false} style={{position:"absolute",width:(1536/art.w*100)+"%",height:(729/art.h*100)+"%",maxWidth:"none",left:(-art.x/art.w*100)+"%",top:(-art.y/art.h*100)+"%",userSelect:"none",pointerEvents:"none"}}/>
  {!watching&&<span role="status" style={{position:"absolute",left:10,top:10,background:"#141414",color:"white",fontSize:11,padding:"5px 8px",borderRadius:12}}>Control mode · Preview</span>}
 </div>
}
function MonitorMode({watching,setWatching}:{watching:boolean;setWatching:(v:boolean)=>void}){
 const choice:React.CSSProperties={...plain,display:"inline-flex",alignItems:"center",gap:5,border:0,borderRadius:15,padding:"4px 8px",font:"11px Inter,system-ui,sans-serif",cursor:"pointer",outlineOffset:1}
 const selected:React.CSSProperties={background:"#222",color:"#fff"}
 const idle:React.CSSProperties={background:"#fff",color:"#383838"}
 return <div role="group" aria-label="Monitor mode" style={{display:"inline-flex",alignSelf:"center",alignItems:"center",padding:3,borderRadius:20,background:"#fff",border:"1px solid #777",gap:1,flexShrink:0}}>
 <button type="button" style={{...choice,...(watching?idle:selected)}} aria-pressed={watching} onClick={()=>setWatching(true)}><svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/></svg>Watching</button><button type="button" style={{...choice,...(watching?selected:idle)}} aria-pressed={!watching} onClick={()=>setWatching(false)}>Take control</button>
 </div>
}

function MonitorDesktop({onBack,initial="Browser Neuron 1",inspectFocus=false,style}:{onBack:()=>void;initial?:string;inspectFocus?:boolean;style?:React.CSSProperties}){
 const [windowMode,setWindowMode]=React.useState(inspectFocus?"expanded":"normal"),[agent,setAgent]=React.useState(initial),[tab,setTab]=React.useState<MonitorTab>("Connections"),[rail,setRail]=React.useState(true),[menu,setMenu]=React.useState(false),[watch,setWatch]=React.useState(true),[note,setNote]=React.useState(""),[connections,setConnections]=React.useState([true,true,true]),[search,setSearch]=React.useState("")
 const focus=windowMode==="expanded",minimized=windowMode==="minimized";
 const changeWindow=(action:string)=>setWindowMode(current=>monitorWindowNext(current,action));
 const pip=React.useRef<Window|null>(null)
 React.useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==="Escape")setWindowMode("normal")};window.addEventListener("keydown",key);return()=>{window.removeEventListener("keydown",key);pip.current?.close()}},[])
 const float=async()=>{const api=(window as Window & {documentPictureInPicture?:{requestWindow:(o:{width:number;height:number})=>Promise<Window>}}).documentPictureInPicture;if(!api){setNote("Picture-in-Picture isn’t available in this browser.");return}try{if(pip.current&&!pip.current.closed){pip.current.close();return}const w=await api.requestWindow({width:480,height:300});pip.current=w;w.document.title="Griffin Virtual Monitor";Object.assign(w.document.body.style,{margin:"0",background:"#080808",color:"#eee",font:"13px system-ui",display:"flex",flexDirection:"column",height:"100vh"});const screen=w.document.createElement("div");const art=monitorDesktopArt[monitorArtFor(agent)];Object.assign(screen.style,{flex:"1",backgroundImage:"url("+art.url+")",backgroundSize:(1536/art.w*100)+"% "+(729/art.h*100)+"%",backgroundPosition:(art.x/(1536-art.w)*100)+"% "+(art.y/(729-art.h)*100)+"%"});const label=w.document.createElement("div");label.style.padding="9px 12px";label.textContent=agent+" · Preview only";w.document.body.append(screen,label);w.addEventListener("pagehide",()=>{pip.current=null},{once:true});setNote("")}catch{setNote("This preview can’t open Picture-in-Picture here.")}}
 const btn:React.CSSProperties={...plain,color:"#f5f5f5",font:"inherit",padding:"7px 10px",borderRadius:12,background:"transparent",cursor:"pointer"}
 const pill:React.CSSProperties={...btn,borderRadius:22,background:"#191919",border:"1px solid #333"}
 const row:React.CSSProperties={display:"flex",alignItems:"center",justifyContent:"space-between",gap:7}
 const panel:React.CSSProperties={border:"1px solid #343434",background:"#222",borderRadius:16,padding:"12px 13px"}
 const side:React.CSSProperties={minWidth:0,display:"flex",flexDirection:"column",background:"linear-gradient(150deg,#171717,#111)",borderRadius:9,overflow:"hidden",padding:"14px 12px 12px"}
 const nav=[["⌂","Home"],["⊞","Workforce"],["▱","Projects"],["🧩","Connections"],["⋯","More"]]
 const showNav=(n:string)=>{if(n==="Workforce"){onBack();return}if(n==="Connections"){setTab("Connections");return}if(n==="Home"){if(window.location.pathname.endsWith("/workforce"))window.location.assign("/");else onBack();return}setNote(n+" isn’t connected in this preview.")}
 if(minimized)return <div aria-label="Minimized Virtual Monitor" style={{...style,position:"relative",width:"100%",height:"100%",background:"#151515",display:"grid",placeItems:"center",pointerEvents:"auto"}}>
  <div style={{...row,flexDirection:"column",gap:14}}><button type="button" style={pill} onClick={()=>changeWindow("restore")}><Icon kind="monitor"/> Restore Virtual Monitor</button><button type="button" style={btn} onClick={float}>Picture-in-Picture</button><button type="button" style={btn} onClick={onBack}>Back</button>{note&&<span role="status" style={{color:"#eee",fontSize:12}}>{note}</span>}</div>
 </div>
 if(focus)return <div aria-label="Expanded Virtual Monitor" style={{...style,position:"relative",width:"100%",height:"100%",minHeight:0,overflow:"hidden",background:"#161616",...{containerType:"size"},display:"flex",flexDirection:"column",alignItems:"stretch",gap:6,pointerEvents:"auto"}}>
  <header style={{display:"flex",position:"relative",justifyContent:"flex-end",flexShrink:0}}><span aria-hidden="true" style={{position:"absolute",left:"50%",top:"50%",transform:"translate(-50%, -50%)",display:"flex",pointerEvents:"none"}}><Avatar kind={monitorArtFor(agent)==="browser"?"Browser":"Worker"} size={38}/></span><MonitorChrome expanded onToggle={()=>changeWindow("expand")} onMinus={()=>changeWindow("minimize")} onMinimize={()=>changeWindow("minimize")}/></header>
  <MonitorDesktopSurface agent={agent} watching={watch} wide/>
  <MonitorMode watching={watch} setWatching={setWatch}/>
 </div>
 return <div aria-label="Virtual Monitor" style={{...style,position:"relative",boxSizing:"border-box",width:"100%",height:"100%",minHeight:0,display:"grid",gridTemplateColumns:focus?"minmax(0,1fr)":rail?"minmax(176px,18%) minmax(0,1fr) minmax(218px,19%)":"minmax(0,1fr) minmax(218px,19%)",gap:focus?0:16,padding:focus?0:10,overflow:"hidden",background:"#000",color:"#f4f4f4",font:"14px Inter, system-ui, sans-serif",pointerEvents:"auto"}}>
 {!focus&&rail&&<aside aria-label="Griffin menu" style={side}><div style={{...row,marginBottom:14}}><label style={{...pill,display:"flex",alignItems:"center",gap:7,flex:1,minWidth:0}}><Icon kind="search"/><input aria-label="Search menu" placeholder="Search" value={search} onChange={e=>setSearch(e.target.value)} style={{minWidth:0,width:"100%",border:0,background:"transparent",color:"white",font:"inherit"}}/></label><button type="button" style={btn} onClick={()=>setRail(false)} aria-label="Collapse menu">«</button></div><div style={{overflowY:"auto",flex:1,scrollbarWidth:"none"}}>
 {nav.filter(([,n])=>n.toLowerCase().includes(search.toLowerCase())).map(([i,n])=><button type="button" key={n} style={{...btn,display:"flex",gap:12,width:"100%",alignItems:"center",textAlign:"left",fontWeight:650,padding:"10px 9px"}} onClick={()=>showNav(n)}><span aria-hidden="true" style={{width:21,textAlign:"center",fontSize:18}}>{i==="🧩"?"♧":i}</span>{n}</button>)}
 {!search&&<><p style={{paddingLeft:9,margin:"22px 0 7px",fontWeight:650}}>Pinned</p><div style={{lineHeight:2,paddingLeft:9}}>Desktop layout<br/>Memory Vault plan</div><p style={{paddingLeft:9,margin:"22px 0 7px",fontWeight:650}}>Recents</p><div style={{lineHeight:2,paddingLeft:9}}>Home sidebar design<br/>Agent Chat preview<br/>Local model setup</div></>}
 </div><footer style={{...row,paddingTop:9}}><button type="button" style={{...pill,background:"#fff",color:"#111",fontWeight:650}} onClick={()=>setNote("New chat isn’t connected in this preview.")}>✎ New</button><span style={{...pill,display:"flex",gap:9,padding:"6px 9px"}}><span title="Virtual Monitor"><Icon kind="monitor"/></span><button type="button" style={{...btn,padding:0,display:"grid"}} onClick={()=>setNote("Settings aren’t connected in this preview.")} aria-label="Settings"><Icon kind="footerSettings"/></button></span><span style={{...pill,background:"#42515c"}}>M</span></footer></aside>}
 <main style={{minWidth:0,minHeight:0,position:"relative",display:"flex",flexDirection:"column",gap:focus?8:12,padding:focus?"9px 12px 10px":"4px 0 10px"}}>
 <header style={{...row,position:"relative",minHeight:38,justifyContent:"flex-end"}}><span aria-hidden="true" style={{position:"absolute",left:"50%",top:"50%",transform:"translate(-50%, -50%)",display:"flex",pointerEvents:"none"}}><Avatar kind={monitorArtFor(agent)==="browser"?"Browser":"Worker"} size={38}/></span>
 {!focus&&!rail&&<button style={{...pill,position:"absolute",left:0}} onClick={()=>setRail(true)} aria-label="Expand menu">»</button>}
 <MonitorChrome expanded={false} onToggle={()=>changeWindow("expand")} onMinus={()=>changeWindow("minimize")} onMinimize={()=>changeWindow("minimize")}/></header>
 {!focus&&<div style={{...row,justifyContent:"center",position:"relative",height:25,color:"#bfbfbf"}}>{rail&&<button style={{...pill,position:"absolute",left:0,fontSize:12}} onClick={onBack}>‹ Back to Workplace</button>}</div>}
 <MonitorDesktopSurface agent={agent} watching={watch}/>
 <MonitorMode watching={watch} setWatching={setWatch}/>
 {note&&<button onClick={()=>setNote("")} style={{...pill,position:"absolute",bottom:54,left:"50%",transform:"translateX(-50%)",maxWidth:"88%",zIndex:4}}>{note} ×</button>}
 </main>
 {!focus&&<aside aria-label="Monitor inspector" style={side}>
 <div style={{flex:1,overflowY:"auto",scrollbarWidth:"none",padding:"2px 2px 10px"}}>
 {tab==="Connections"?<><div style={row}><strong style={{fontSize:16}}>Connections</strong><button type="button" style={{...btn,padding:"4px 0",color:"#45abff",fontSize:11}} onClick={()=>setConnections([false,false,false])}>Disconnect All</button></div><div style={{...panel,marginTop:12,padding:"2px 10px"}}>
 {["Cloud","Main-DESKTOP","Laptop"].map((name,i)=><div key={name} style={{...row,borderBottom:"1px solid #303030",padding:"12px 0"}}><span style={{...row,justifyContent:"flex-start"}}><Icon kind={i===0?"cloud":"monitor"} size={17}/><span>{name}<small style={{display:"block",marginTop:3,color:"#b7b7b7"}}><span style={{color:connections[i]&&i!==2?"#2ccd67":"#858585"}}>● </span>{connections[i]&&i!==2?"Connected":"Offline"}</small></span></span><button type="button" role="switch" aria-checked={connections[i]} aria-label={name+" mock connection"} onClick={()=>setConnections(old=>old.map((v,j)=>j===i?!v:v))} style={{...btn,display:"flex",justifyContent:connections[i]?"flex-end":"flex-start",width:36,height:19,flexShrink:0,padding:2,background:connections[i]?"#25bb58":"#575757",borderRadius:20}}><span style={{width:15,height:15,background:"white",borderRadius:"50%"}}/></button></div>)}
 <button type="button" style={{...btn,padding:"11px 0",color:"#45abff"}} onClick={()=>setNote("Adding connections isn’t available in this preview.")}>＋ Add connection</button></div>
 <h3 style={{margin:"22px 0 3px",fontSize:16}}>Virtual Computer</h3><div style={{position:"relative"}}><button type="button" title="Switch computer" aria-label="Switch virtual computer" aria-expanded={menu} onClick={()=>setMenu(!menu)} style={{...btn,fontSize:11,color:"#b3b3b3",padding:"3px 0",textAlign:"left"}}>{agent==="Main Computer"?"Shared Neuron computer":agent+"’s isolated computer"} ⌄</button>{menu&&<div style={{...panel,position:"absolute",top:"100%",left:0,zIndex:5,minWidth:160}}>{["Main Computer","Browser Neuron 1","Browser Neuron 2"].map(n=><button key={n} type="button" aria-pressed={n===agent} style={{...btn,display:"block",textAlign:"left"}} onClick={()=>{setAgent(n);setWatch(true);setMenu(false)}}>{n}</button>)}</div>}</div><div style={{...panel,...row,marginTop:13}}>Disk space <span style={{color:"#aaa"}}>Normal</span></div><button type="button" style={{...panel,...btn,textAlign:"left",width:"100%",background:"#252525",padding:"11px 13px",marginTop:9,color:"#ffb1b7"}} onClick={()=>setNote("No computer was reset. This is a preview.")}>Reset computer<small style={{display:"block",marginTop:5,lineHeight:1.5,color:"#b4b4b4"}}>Rebuild from the last saved snapshot. Recent changes may be lost.</small></button></>:<><strong style={{fontSize:16}}>{tab}</strong><p style={{color:"#aaa",lineHeight:1.5}}>{tab==="Output"?"Results and files from "+agent+" will appear here.":"Read-only command history for "+agent+". No live session connected."}</p></>}
 </div><div role="tablist" aria-label="Monitor panels" style={{...pill,display:"grid",gridTemplateColumns:"1.25fr 1fr 1fr",padding:3,gap:1}}>
 {(["Connections","Output","Terminal"] as const).map(t=><button key={t} role="tab" aria-selected={t===tab} type="button" style={{...btn,fontSize:11,borderRadius:22,padding:"7px 3px",background:t===tab?"#3b3b3b":"transparent"}} onClick={()=>setTab(t)}>{t}</button>)}
 </div></aside>}
 </div>
}

interface Props{style?:React.CSSProperties;virtualMonitor?:boolean;previewState?:PreviewState;onExitMonitor?:()=>void;inspectMonitorFocus?:boolean;inspectMonitorComputer?:"Main Computer"|"Browser Neuron 1"|"Browser Neuron 2"}
/** @framerSupportedLayoutWidth any
 * @framerSupportedLayoutHeight any
 * @framerIntrinsicWidth 1919
 * @framerIntrinsicHeight 1079
 */
export default function SpeakerChatReference({style,virtualMonitor=false,previewState="Default",onExitMonitor,inspectMonitorFocus=false,inspectMonitorComputer="Browser Neuron 1"}:Props){
 const [monitorOpen,setMonitorOpen]=React.useState(virtualMonitor)
 const [active,setActive]=React.useState(-1),[risk,setRisk]=React.useState<Risk>("High"),[unread,markUnread]=React.useState([1,3,4]);
 const [names,setNames]=React.useState(["Speaker",...roster.map(r=>r[0])]),[rename,setRename]=React.useState(false),[query,setQuery]=React.useState<string|null>(null);
 const [suggested,setSuggested]=React.useState(true),[tab,setTab]=React.useState<InspectorView|"Outputs">(previewState==="Output and Terminal"?"Terminal":previewState==="Library"?"Library":"Activity"),[rulesOpen,setRulesOpen]=React.useState(false),[rules,setRules]=React.useState(""),[computer,setComputer]=React.useState(false),[inspector,setInspector]=React.useState(true)
 const [permissionsOpen,setPermissionsOpen]=React.useState(false)
 const [railOpen,setRailOpen]=React.useState(true)
 const reopen=React.useRef<HTMLButtonElement>(null),collapse=React.useRef<HTMLButtonElement>(null)
 const toggleRail=(expand:boolean)=>{setRailOpen(expand);requestAnimationFrame(()=>{(expand?collapse:reopen).current?.focus()})}
 const [view,setView]=React.useState<WorkplaceView>(previewState==="Output and Terminal"?"Output":previewState==="Personal"?"Personal":"Group Chat")
 const name=names[active+1], speaker=active<0, kind:Kind=speaker?"Speaker":roster[active][2]
 const changeView=(next:WorkplaceView)=>{setView(next);if(next==="Output"&&tab==="Activity")setTab("Terminal")}
 const select=(i:number) => {setActive(i);setView(i<0?"Group Chat":"Personal");markUnread(old=>old.filter(x=>x!==i));setRename(false);setTab("Activity");setRulesOpen(false);setComputer(false);setInspector(true)}
 if(monitorOpen)return <MonitorDesktop style={style} inspectFocus={inspectMonitorFocus} initial={kind==="Browser"?roster[active][0]:virtualMonitor&&!onExitMonitor?inspectMonitorComputer:"Main Computer"} onBack={()=>{if(onExitMonitor)onExitMonitor();else setMonitorOpen(false)}}/>
 const side:React.CSSProperties={height:"100%",position:"relative",minWidth:0,background:railColor,boxSizing:"border-box",overflow:"hidden",pointerEvents:"auto"}
 return <div style={{...style,position:"relative",width:"100%",height:"100%",overflow:"hidden",background:"#000",color:ink,font:"14px Inter, system-ui, sans-serif",pointerEvents:"none"}}>
  {!virtualMonitor&&!railOpen&&<button ref={reopen} aria-label="Expand Workplace sidebar" aria-expanded={false} type="button" onClick={()=>toggleRail(true)} style={{...plain,position:"absolute",left:13,top:15,zIndex:4,width:42,height:39,borderRadius:8,background:railColor,display:"grid",placeItems:"center",pointerEvents:"auto"}}><SidebarGlyph expanded={false}/></button>}
  {(virtualMonitor||railOpen)&&<aside id="workplace-agent-rail" aria-label="Agents" style={{...side,width:"20.84%",minWidth:204,display:"flex",flexDirection:"column"}}>
   {virtualMonitor?<><div style={{display:"flex",justifyContent:"flex-end",gap:10,padding:"12px 16px 0"}}>
    <button aria-label="Search agents" style={circle} onClick={()=>setQuery(query===null?"":null)}><Icon kind="search"/></button>
    <button aria-label="Add agent (not connected in preview)" disabled style={{...circle,cursor:"default"}}><Icon kind="plus"/></button>
   </div>
   {query!==null&&<input aria-label="Filter agents" value={query} onChange={e=>setQuery(e.target.value)} autoFocus style={{margin:"9px 16px 0",background:"#202124",color:ink,border:"1px solid #4a4c50",borderRadius:9,padding:8,outlineOffset:2}}/>}
   <button onClick={()=>select(-1)} aria-pressed={speaker} style={{...plain,position:"relative",width:96,height:92,margin:"22px auto 14px",flexShrink:0,borderRadius:15,background:speaker?"#252525":"#1c1c1c",border:"1px solid "+(speaker?"#3b3b3b":"#2c2c2c"),display:"grid",justifyItems:"center",alignContent:"center",gap:3}}>
     <span title="Pinned" style={{position:"absolute",top:8,right:8,color:"#d0d2d5"}}><Icon kind="pin" size={13}/></span><Avatar kind="Speaker" size={58}/><span style={{fontSize:13,maxWidth:78,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{names[0]}</span>
   </button></>:<>
    <div style={{height:76,flexShrink:0,padding:"0 15px 0 17px",display:"flex",alignItems:"center",gap:6}}>
     <label style={{height:38,minWidth:0,flex:1,display:"flex",alignItems:"center",gap:10,padding:"0 12px",border:"1px solid #5d5d5d",borderRadius:20,boxSizing:"border-box",color:"#f3f3f3"}}>
      <span style={{display:"grid",flexShrink:0}}><Icon kind="search" size={17}/></span><input aria-label="Search agents" placeholder="Search" value={query??""} onChange={e=>setQuery(e.target.value)} style={{font:"15px Inter, system-ui, sans-serif",minWidth:0,width:"100%",background:"transparent",border:0,color:ink,outlineOffset:3,padding:0}}/>
     </label>
     <button ref={collapse} type="button" aria-label="Collapse Workplace sidebar" aria-expanded={true} aria-controls="workplace-agent-rail" onClick={()=>toggleRail(false)} style={{...plain,width:36,height:42,borderRadius:8,flexShrink:0,display:"grid",placeItems:"center",color:"#ebebeb"}}><SidebarGlyph expanded/></button>
    </div>
    <button type="button" onClick={()=>select(-1)} aria-pressed={speaker} style={{...plain,display:"flex",alignItems:"center",gap:12,padding:"0 13px 0 8px",margin:"5px 12px 8px",height:50,flexShrink:0,background:speaker?"#262626":"transparent",borderRadius:10,textAlign:"left"}}>
     <Avatar kind="Speaker" size={40}/><strong style={{flex:1,minWidth:0,whiteSpace:"nowrap",textOverflow:"ellipsis",overflow:"hidden"}}>{names[0]}</strong><span title="Pinned" style={{display:"grid",color:"#d4d4d4"}}><Icon kind="pin" size={14}/></span>
    </button>
   </>}
   <div style={{overflowY:"auto",overscrollBehavior:"contain",scrollbarWidth:"none",flex:1,padding:virtualMonitor?"0 9px":"0 12px"}}>
    {roster.map((r,i)=>(!query||names[i+1].toLowerCase().includes(query.toLowerCase()))&&<button key={r[0]} onClick={()=>select(i)} aria-pressed={active===i} style={{...plain,display:"flex",alignItems:"center",gap:12,width:"100%",height:58,padding:"0 11px 0 5px",textAlign:"left",background:active===i?"#242424":"transparent",borderRadius:10}}>
     <Avatar kind={r[2]} size={46}/><span style={{minWidth:0,flex:1}}><strong style={{display:"block",fontSize:14,overflow:"hidden",whiteSpace:"nowrap",textOverflow:"ellipsis"}}>{names[i+1]}</strong><span style={{display:"block",color:muted,fontSize:13,marginTop:3,overflow:"hidden",whiteSpace:"nowrap",textOverflow:"ellipsis"}}>{r[1]}</span></span>
     {unread.includes(i)&&<span aria-label="Unread" style={{width:8,height:8,borderRadius:"50%",background:"#24b8f1",flexShrink:0}}/>}
    </button>)}
   </div>
   {virtualMonitor?<footer style={{...line,padding:"12px 16px",flexShrink:0}}><span style={{display:"flex",alignItems:"center",gap:8}}><span style={{...circle,background:"#415562",color:"white",border:0}}>M</span>Mike</span><span style={{display:"flex",gap:8}}><button aria-label="Workspace presets (visual only)" disabled style={circle}><Icon kind="grid"/></button><button aria-label="Import (visual only)" disabled style={{...circle,background:"#1685ed",borderColor:"transparent"}}><Icon kind="cloud"/></button></span></footer>:<WorkplaceRailFooter onMonitor={()=>setMonitorOpen(true)}/>}
  </aside>}
  {!virtualMonitor && (view==="Output"?<OutputHistory inspector={inspector}/>:<WorkplaceFeed view={view} active={active} names={names} inspector={inspector}/>)}
  {!virtualMonitor && speaker && view==="Group Chat" && <div style={{position:"absolute",left:"max(20.84%, 204px)",right:inspector?"max(16.62%, 230px)":"0px",bottom:20,padding:"0 24px",pointerEvents:"auto",zIndex:2}}><SpeakerCommandBox startOpen={previewState==="Plus menu"}/></div>}
  {!virtualMonitor && <div style={{position:"absolute",top:68,left:"52.1%",transform:"translateX(-50%)",display:"flex",width:"min(350px,33%)",gap:3,padding:3,background:"#161616",border:"1px solid #2b2b2b",borderRadius:20,pointerEvents:"auto",boxSizing:"border-box"}} role="group" aria-label="Workplace view">
   {(["Group Chat","Personal","Output"] as const).map(v=><button type="button" key={v} aria-pressed={view===v} onClick={()=>changeView(v)} style={{...plain,flex:1,minWidth:0,whiteSpace:"nowrap",fontSize:13,padding:"7px 4px",borderRadius:16,background:view===v?"#383838":"transparent",color:view===v?ink:muted}}>{v}</button>)}
  </div>}
  {!virtualMonitor && <div aria-label="Active chat" style={{...line,position:"absolute",left:"52.1%",top:10,transform:"translateX(-50%)",height:40,borderRadius:22,padding:"0 13px",background:"#222",boxSizing:"border-box"}}><Avatar kind={kind} size={24}/><span>{name}</span></div>}
  {!virtualMonitor && <button aria-label="Share (not connected in preview)" disabled style={{...plain,position:"absolute",right:"17.3%",top:13,background:"#222",borderRadius:21,padding:"8px 15px",fontSize:13,pointerEvents:"auto",cursor:"default"}}>Share</button>}
  {!inspector&&<button aria-label="Show agent details" onClick={()=>setInspector(true)} style={{...circle,position:"absolute",right:18,top:12,pointerEvents:"auto"}}><Icon kind="plus"/></button>}
  {inspector&&<aside aria-label="Agent settings" style={{...side,position:"absolute",right:0,top:0,width:"16.62%",minWidth:230,background:virtualMonitor?"radial-gradient(ellipse at 0% 46%, #1d1f23 0, #151515 60%)":railColor,display:"flex",flexDirection:"column"}}>
   <div style={{display:"flex",justifyContent:"flex-end",padding:"12px 14px 0",gap:11,alignItems:"center"}}>
    <button aria-label="Close agent details" style={circle} onClick={()=>setInspector(false)}><Icon kind="close"/></button>
    <span aria-hidden="true" style={{color:"#aaa",letterSpacing:4}}>│ − □ ×</span>
   </div>
   <div style={{textAlign:"center",padding:"12px 12px 9px"}}><Avatar kind={kind} size={74}/>
    <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:8,marginTop:7,minHeight:30}}>
      {rename?<input aria-label="Edit agent name" autoFocus value={name} maxLength={26} onChange={e=>{const next=e.target.value;setNames(old=>old.map((n,i)=>i===active+1?next:n))}} onBlur={()=>{if(!name.trim())setNames(old=>old.map((n,i)=>i===active+1?speaker?"Speaker":roster[active][0]:n));setRename(false)}} onKeyDown={e=>{if(e.key==="Enter"||e.key==="Escape")e.currentTarget.blur()}} style={{width:"min(140px,70%)",background:"#242424",color:ink,border:"1px solid #555",borderRadius:7,padding:5}}/>:<><span style={{fontSize:18}}>{name}</span><button aria-label="Edit agent name" style={plain} onClick={()=>setRename(true)}><Icon kind="edit" size={16}/></button></>}
    </div>
    <div role="tablist" aria-label="Agent details" style={{display:"flex",justifyContent:"center",marginTop:14,gap:5}}>
     {(virtualMonitor?["Activity","Outputs","Library"] as const:["Activity","Terminal","Library"] as const).map(x=><button key={x} type="button" role="tab" aria-selected={x===tab} onClick={()=>setTab(x)} style={{...plain,background:x===tab?"#292929":"transparent",borderRadius:99,color:x===tab?ink:muted,padding:"5px 9px",fontSize:12}}>{x}</button>)}
    </div>
   </div>
   {!virtualMonitor&&tab==="Terminal"?<TerminalPreview/>:<div style={{padding:"0 15px 15px",overflowY:"auto",scrollbarWidth:"none",overscrollBehavior:"contain",display:"flex",flexDirection:"column",gap:!virtualMonitor&&tab==="Activity"?0:13}}>
    {tab==="Outputs"?<div role="tabpanel" aria-label={name+" outputs"}><Card><strong style={{display:"block",marginBottom:6}}>Chat outputs</strong><span style={{color:muted,fontSize:13}}>No outputs yet for {name}.</span></Card></div>:tab==="Library"?(virtualMonitor?<Card><span style={{color:muted}}>No files in this preview.</span></Card>:<WorkplaceLibrary key={active}/>):<>
    <div style={{...line,color:muted,fontSize:13,padding:"7px 5px 0"}}><span>Suggested</span><button style={{...plain,fontSize:12}} onClick={()=>setSuggested(!suggested)}>{suggested?"Hide":"Show"}</button></div>
    {suggested&&<InspectorSection flat={!virtualMonitor}><button style={{...plain,...line,width:"100%",textAlign:"left"}} aria-expanded={rulesOpen} onClick={()=>setRulesOpen(!rulesOpen)}><span style={{display:"flex",alignItems:"center",gap:10}}><Icon kind="rules"/>{speaker?"Speaker Rules":"Neuron Rules"}</span><Icon kind="chevron" size={14}/></button>{rulesOpen&&<textarea aria-label="Rules in preview" value={rules} onChange={e=>setRules(e.target.value)} placeholder="Write rules for this preview…" style={{marginTop:10,width:"100%",boxSizing:"border-box",resize:"vertical",background:"#161618",color:ink,border:"1px solid #555",borderRadius:8,padding:6,font:"inherit"}}/>}</InspectorSection>}
    <InspectorSection flat={!virtualMonitor}><div style={line}><strong style={{fontSize:14}}>Risk Profile</strong>{speaker&&<button type="button" style={{...plain,display:"inline-flex",alignItems:"center",gap:5,fontSize:11,color:"#bbc3cc"}} aria-expanded={permissionsOpen} onClick={()=>setPermissionsOpen(!permissionsOpen)}><svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M12 3 4 6v5c0 5 3 8 8 10 5-2 8-5 8-10V6z"/></svg>Permissions</button>}</div>{speaker&&permissionsOpen&&<p style={{fontSize:12,color:muted,margin:"8px 0"}}>No pending approval requests in this preview.</p>}<div role="group" aria-label="Risk Profile" style={{display:"flex",gap:2,marginTop:9,padding:2,borderRadius:18,border:virtualMonitor?"1px solid #424247":0,background:virtualMonitor?"#151516":"transparent"}}>
     {(["High","Medium","Low"] as Risk[]).map(x=><button key={x} aria-pressed={risk===x} style={{...plain,flex:1,fontSize:12,padding:"5px 3px",borderRadius:16,background:risk===x?(virtualMonitor?"linear-gradient(#68686b,#414146)":"#393939"):"transparent"}} onClick={()=>setRisk(x)}>{x}</button>)}
    </div><div style={{fontSize:12.5,color:muted,marginTop:10,minHeight:18}}>{riskCopy[risk]}</div><div style={{textAlign:"right",marginTop:4}}><button style={{...plain,fontSize:12,color:"#cbd0d4"}} onClick={()=>setRisk("High")}>Reset</button></div></InspectorSection>
    <InspectorSection flat={!virtualMonitor}><div style={{display:"grid",gap:virtualMonitor?10:0}}>{pref.filter(([key])=>speaker||key!=="Voice"||virtualMonitor).map(([key,...opts])=>virtualMonitor?<label key={key} style={line}><span>{key}</span><select aria-label={key} defaultValue={opts[0]} style={{background:"#242426",color:ink,border:"1px solid #45454a",borderRadius:16,padding:"4px 7px",fontSize:12,maxWidth:"58%"}}>{opts.map(opt=><option key={opt}>{opt}</option>)}</select></label>:<label key={key} style={{...line,minHeight:35}}><span>{key}</span><span style={{display:"inline-flex",alignItems:"center",gap:5,maxWidth:"62%"}}><select aria-label={key} defaultValue={opts[0]} style={{background:"transparent",color:ink,colorScheme:"dark",border:0,borderRadius:4,padding:"4px 1px",fontSize:12,maxWidth:"100%",appearance:"none",textAlign:"right",cursor:"pointer"}}>{opts.map(opt=><option key={opt} style={{background:"#232323"}}>{opt}</option>)}</select><span aria-hidden="true" style={{display:"grid",pointerEvents:"none"}}><Icon kind="chevron" size={12}/></span></span></label>)}</div></InspectorSection>
    <InspectorSection flat={!virtualMonitor} last><button style={{...plain,...line,width:"100%",textAlign:"left"}} aria-label="Open Virtual Monitor" onClick={()=>setMonitorOpen(true)}><span><strong>{speaker?"Main Computer":"Computer"}</strong><span style={{display:"block",fontSize:12,color:muted,marginTop:4}}>Asleep</span></span><span style={virtualMonitor?{...circle,borderRadius:10,background:"#444448"}:{display:"grid",placeItems:"center",width:24,height:24}}><Icon kind="monitor" size={20}/></span></button>{computer&&<p style={{fontSize:12,color:muted,marginBottom:0}}>No computer is connected to this preview.</p>}</InspectorSection>
    </>}
   </div>}
  </aside>}
 </div>
}

addPropertyControls(SpeakerChatReference,{virtualMonitor:{type:ControlType.Boolean,title:"Virtual Monitor",defaultValue:false},inspectMonitorFocus:{type:ControlType.Boolean,title:"Inspect expanded monitor",defaultValue:false,hidden:p=>!p.virtualMonitor},inspectMonitorComputer:{type:ControlType.Enum,title:"Inspect monitor computer",options:["Main Computer","Browser Neuron 1","Browser Neuron 2"],defaultValue:"Browser Neuron 1",hidden:p=>!p.virtualMonitor},previewState:{type:ControlType.Enum,title:"Preview state",options:["Default","Output and Terminal","Library","Plus menu","Personal"],defaultValue:"Default",hidden:(p)=>p.virtualMonitor}})
