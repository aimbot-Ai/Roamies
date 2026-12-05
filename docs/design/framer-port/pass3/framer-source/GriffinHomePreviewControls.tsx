import * as React from "react"
import { addPropertyControls, ControlType, useIsStaticRenderer } from "framer"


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
            WebkitBackdropFilter:"blur(10px)",backdropFilter:map ? "url(#"+id+") blur(7px)" : "blur(10px)",
            background:"linear-gradient(155deg,rgba(240,248,255,.15),rgba(141,156,177,.055) 37%,rgba(16,24,36,.24) 74%,rgba(210,229,255,.09))",
            border:"1px solid rgba(231,240,255,.22)",boxSizing:"border-box",
            boxShadow:"inset 0 1px 1px rgba(245,251,255,.24), inset 0 -1px 2px rgba(206,226,255,.14),0 5px 15px rgba(0,0,0,.20)"}}/>
        {children}
    </div>
}
const glyphs = {
    menu: "M5 7h14M5 12h14M5 17h14",
    search: "M16.3 16.3 22 22M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z",
    computer: "M4 4.5h16a2 2 0 0 1 2 2v9.7a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2ZM8.4 18.2v3.5h7.2v-3.5",
    plus: "M12 4v16M4 12h16",
    mic: "M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 11v1a7 7 0 0 0 14 0v-1M12 19v3",
}
function Glyph({kind, size}: {kind:keyof typeof glyphs | "dots"; size:number}) {
    return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={kind==="menu" ? 1.6 : 1.85} strokeLinecap="round" strokeLinejoin="round" style={{display:"block",flexShrink:0}}>
        {kind==="dots" ? [4,12,20].map(x=><circle key={x} cx={x} cy={12} r={2.15} fill="currentColor" stroke="none"/>) : <path d={glyphs[kind]}/>}
    </svg>
}
const glassCenter: React.CSSProperties = {position:"relative",width:"100%",height:"100%",display:"flex",alignItems:"center",justifyContent:"center"}


type ChatMessage = { role: "user" | "griffin"; text: string }
const replyActions = [
    { label:"Copy", d:"M8 7V6a3 3 0 0 1 3-3h7a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-1M6 8h8a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3Z" },
    { label:"Dislike", d:"M16.5 4H19a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2.5M17 7v4a4 4 0 0 1-.8 2.4l-4.6 6.4a2 2 0 0 1-3.5-1.8l1.3-4H6.2A3.2 3.2 0 0 1 3 10.1l1.1-3.7A3.3 3.3 0 0 1 7.3 4H14a3 3 0 0 1 3 3Z" },
    { label:"Share", d:"M4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5M12 15V3m-4 4 4-4 4 4" },
    { label:"Read aloud", d:"M3 8h4l6-5v18l-6-5H3zM16 9a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12" },
    { label:"More", d:"" },
]
function ReplyActions({text}: {text:string}) {
    const [copied,setCopied]=React.useState(false),[down,setDown]=React.useState(false),[picker,setPicker]=React.useState(false),[reaction,setReaction]=React.useState("")
    const more=React.useRef<HTMLButtonElement>(null)
    const copy=async()=>{try{await navigator.clipboard.writeText(text);setCopied(true)}catch{}}
    const choose=(label:string)=>{
        if(label==="Copy")void copy()
        else if(label==="Dislike")setDown(v=>!v)
        else if(label==="Share"){if(navigator.share)void navigator.share({text}).catch(()=>{});else void copy()}
        else if(label==="Read aloud"&&"speechSynthesis" in window){window.speechSynthesis.cancel();window.speechSynthesis.speak(new SpeechSynthesisUtterance(text))}
        else if(label==="More")setPicker(v=>!v)
    }
    const actionButton:React.CSSProperties={width:36,height:36,padding:0,border:0,borderRadius:7,background:"transparent",color:"inherit",display:"grid",placeItems:"center",cursor:"pointer"}
    return <div style={{margin:"3px 0 0 8px",color:"#a9adb1"}}>
      <div aria-label="Reply actions" style={{display:"flex",alignItems:"center",gap:2}}>
        {replyActions.map(({label,d})=><button key={label} type="button" ref={label==="More"?more:undefined} aria-label={label==="More"?"Emoji reactions":label==="Dislike"?"Thumbs down":label==="Copy"&&copied?"Copied":label} title={label==="More"?"Emoji reactions":label==="Copy"&&copied?"Copied":label} aria-pressed={label==="Dislike"?down:undefined} aria-expanded={label==="More"?picker:undefined} onClick={()=>choose(label)} style={{...actionButton,color:label==="Dislike"&&down?"#79ccff":"inherit"}}>
            {label==="More"?<Glyph kind="dots" size={16}/>:<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={label==="Copy"&&copied?"m5 12 4 4 10-10":d}/></svg>}
        </button>)}
        {reaction&&<button type="button" title="Remove reaction" aria-label="Remove reaction" onClick={()=>setReaction("")} style={actionButton}>{reaction}</button>}
      </div>
      {picker&&<div aria-label="Choose a reaction" style={{display:"flex",width:"fit-content",flexWrap:"wrap",gap:1,padding:3,marginTop:4,borderRadius:17,background:"#121c2a",border:"1px solid #34455d"}} onKeyDown={e=>{if(e.key==="Escape"){setPicker(false);more.current?.focus()}}}>{["👍","❤️","😂","😮","🙌","🔥"].map(emoji=><button type="button" key={emoji} aria-label={"React "+emoji} onClick={()=>{setReaction(old=>old===emoji?"":emoji);setPicker(false);more.current?.focus()}} style={actionButton}>{emoji}</button>)}</div>}
    </div>
}

interface Props {style?: React.CSSProperties; headline?: string; animate?: boolean; previewConversation?: boolean; thinkingOrb?: React.ReactNode; previewPending?: boolean}

/**
 * @framerSupportedLayoutWidth any
 * @framerSupportedLayoutHeight any
 * @framerIntrinsicWidth 1672
 * @framerIntrinsicHeight 940
 */
export default function GriffinHomePreviewControls({style, headline = "What are we building today?", animate = true, thinkingOrb, previewPending = false}: Props) {
    const [frame, setFrame] = React.useState<string | null>(null)
    const [value, setValue] = React.useState("")
    const [messages,setMessages] = React.useState<ChatMessage[]>([])
    const [pending,setPending] = React.useState(false)
    const timer = React.useRef<number | null>(null)
    const replyBusy = React.useRef(false)
    React.useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current) }, [])
    const [chatReady,setChatReady] = React.useState(false)
    const snapshot = React.useRef<{messages:ChatMessage[];value:string}>({messages:[],value:""})
    snapshot.current={messages,value}
    React.useEffect(()=>{
        const rememberPrevious=(previous:{messages:ChatMessage[];value:string})=>{
            if(previous.messages.length){
                try{const history=JSON.parse(sessionStorage.getItem("griffin-preview-chat-history")||"[]");sessionStorage.setItem("griffin-preview-chat-history",JSON.stringify([...history,previous]))}catch{}
            }
        }
        const newChat=()=>{
            rememberPrevious(snapshot.current)
            if(timer.current!==null)window.clearTimeout(timer.current)
            timer.current=null;replyBusy.current=false;following.current=true
            setValue("");setMessages([]);setPending(false);setJump(false)
        }
        try{
            const saved=JSON.parse(sessionStorage.getItem("griffin-preview-current-chat")||"null")
            const fresh=sessionStorage.getItem("griffin-preview-start-fresh")==="1"
            sessionStorage.removeItem("griffin-preview-start-fresh")
            if(saved&&Array.isArray(saved.messages)){
                if(fresh)rememberPrevious(saved)
                else {setMessages(saved.messages);setValue(typeof saved.value==="string"?saved.value:"")}
            }
        }catch{}
        setChatReady(true)
        window.addEventListener("griffin-preview-new-chat",newChat)
        return ()=>window.removeEventListener("griffin-preview-new-chat",newChat)
    },[])
    React.useEffect(()=>{
        if(chatReady){try{sessionStorage.setItem("griffin-preview-current-chat",JSON.stringify({messages,value}))}catch{}}
    },[chatReady,messages,value])
    const conversation = messages
    const showOrb = pending || previewPending
    const chatting = conversation.length > 0 || showOrb
    const scrollRef = React.useRef<HTMLDivElement>(null)
    const following=React.useRef(true)
    const [jump,setJump]=React.useState(false)
    const follow=()=>{const el=scrollRef.current;if(el){el.scrollTop=el.scrollHeight;following.current=true;setJump(false)}}
    React.useEffect(() => {if(following.current)follow();else setJump(true)}, [conversation.length, showOrb])
    const submit = (e: React.FormEvent) => {
        e.preventDefault()
        const text = value.trim()
        if (!text || replyBusy.current) return
        replyBusy.current = true
        following.current=true
        setMessages(old => [...old,{role:"user",text}])
        setValue("")
        setPending(true)
        // Framer demonstration only. The app will use the actual reply lifecycle.
        timer.current = window.setTimeout(() => {
            setMessages(old => [...old,{role:"griffin",text:/demo|plan|review/i.test(text)?"For the demo, I’d test one complete run: send a message, watch the Speaker hand off the task, then open the result with its sources.":"I got your message. This is a mock reply; the live Griffin model isn’t connected in Framer."}])
            replyBusy.current = false
            timer.current = null
            setPending(false)
        }, 2300)
    }

    const staticRender = useIsStaticRenderer()
    React.useEffect(() => {
        if (!animate || staticRender || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !headline) return
        let tick = 0
        let timer = 0
        const next = () => {
            if (tick <= headline.length) {
                setFrame(headline.slice(0, tick++))
                timer = window.setTimeout(next, 47)
            } else {
                timer = window.setTimeout(() => {
                    setFrame(null)
                    tick = 0
                    timer = window.setTimeout(next, 2800)
                }, 2300)
            }
        }
        timer = window.setTimeout(next, 2800)
        return () => window.clearTimeout(timer)
    }, [animate, staticRender, headline])
    const art: React.CSSProperties = { position:"absolute", left:0, right:0, backgroundImage:"url(https://framerusercontent.com/images/gjrYUjSfd8HFCc3SI2dMVMsOHs.png)", backgroundSize:"100% 940px", backgroundRepeat:"no-repeat", pointerEvents:"none" }
    return <div style={{ ...style, position: "relative", width: "100%", height: "100%", overflow:"hidden", background:"#000", pointerEvents: "none" }}>
        <div aria-hidden="true" style={{ ...art, top:0, height:112, backgroundPosition:"center top",clipPath:"inset(0 0 80px 0)" }} />
        <div aria-hidden="true" style={{ ...art, top:0, height:112, backgroundPosition:"center top",clipPath:"inset(32px 11% 0 8%)" }} />
        {!chatting && <div aria-hidden="true" style={{ ...art, bottom:0, height:295, backgroundPosition:"center bottom",clipPath:"inset(0 0 109px 0)" }} />}
        <GlassSurface position={{left:"0.96%",width:"2.5%",top:45,height:41}} radius={10}><div style={glassCenter}><Glyph kind="menu" size={17}/></div></GlassSurface>
        <GlassSurface position={{left:"4.51%",width:"2.55%",top:45,height:41}} radius={20}><div style={glassCenter}><Glyph kind="search" size={27}/></div></GlassSurface>
        <GlassSurface position={{left:"91.7%",width:"7.42%",top:41,height:51}} radius={26}>
            <div style={{...glassCenter,justifyContent:"space-evenly"}}>
                <span style={{position:"relative",display:"grid",placeItems:"center"}}><Glyph kind="computer" size={32}/><span style={{position:"absolute",width:8,height:8,borderRadius:"50%",background:"#29ed83",bottom:3,right:-1}}/></span>
                <Glyph kind="dots" size={26}/>
            </div>
        </GlassSurface>
        <GlassSurface position={{left:"32.3%",width:"35.4%",bottom:52,height:54}} radius={27}>
            <div style={{...glassCenter,justifyContent:"space-between",padding:"0 18px",boxSizing:"border-box"}}><Glyph kind="plus" size={27}/><Glyph kind="mic" size={27}/></div>
        </GlassSurface>
        {chatting && <div className="griffin-home-transcript" ref={scrollRef} onScroll={e=>{const el=e.currentTarget;following.current=el.scrollHeight-el.scrollTop-el.clientHeight<36;setJump(!following.current)}} role="log" aria-label="Griffin conversation" style={{
            position:"absolute",top:116,bottom:123,left:"50%",transform:"translateX(-50%)",width:"min(760px, calc(100% - 52px))",
            overflowY:"auto", overscrollBehavior:"contain", scrollbarWidth:"none",pointerEvents:"auto",
            boxSizing:"border-box",padding:"10px 8px 16px",fontFamily:"Inter, system-ui, sans-serif"}}>
            <div style={{display:"flex",flexDirection:"column",gap:22}}>
                {conversation.map((m,i) => <div key={i} style={{alignSelf:m.role==="user"?"flex-end":"flex-start",maxWidth:"min(84%, 64ch)",minWidth:0}}>
                    <div aria-label={m.role==="user"?"You":"Griffin"} style={{width:"fit-content",maxWidth:"100%",boxSizing:"border-box",
                        background:m.role==="user"?"#05acec":"#032236",color:m.role==="user"?"#ffffff":"#a9dfff",fontSize:17,lineHeight:1.45,
                        padding:m.role==="user"?"10px 17px":"10px 16px",borderRadius:22,whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{m.text}</div>
                    {m.role==="griffin" && <ReplyActions text={m.text}/>}
                </div>)}
                {showOrb && <div role="status" aria-label="Thinking…" style={{alignSelf:"flex-start",display:"inline-flex",alignItems:"center",height:40,paddingRight:13,borderRadius:24,background:"#1c1c1c",fontSize:14,color:"#d4dbe2",position:"relative"}}>
                  <span aria-hidden="true" style={{width:42,height:40,overflow:"hidden",position:"relative",borderRadius:24,display:"block"}}><span className="griffin-chat-live-orb" style={{display:"block",width:164,height:40,pointerEvents:"none"}}>{(Array.isArray(thinkingOrb)?thinkingOrb.length>0&&thinkingOrb:thinkingOrb)||<span style={{display:"grid",height:"100%",width:38,placeItems:"center"}}>···</span>}</span></span>
                  <span aria-hidden="true">Thinking…</span>
                </div>}
            </div>
        </div>}
        {chatting&&jump&&<button type="button" onClick={follow} style={{position:"absolute",bottom:127,left:"50%",transform:"translateX(-50%)",border:"1px solid #344453",borderRadius:18,padding:"6px 12px",background:"#17222e",color:"#edf5ff",pointerEvents:"auto",cursor:"pointer"}}>Latest message</button>}
        {!chatting && frame !== null && <div aria-hidden="true" style={{
            position: "absolute", bottom: 210, left: "25%", width: "50%", height: 55,
            background: "#000", color: "#f4f4f4", display: "grid", placeItems: "center",
            fontFamily: "Georgia, serif", fontSize: 35, whiteSpace: "nowrap",
        }}>{frame}</div>}
        <style>{".griffin-home-glass-input::placeholder{color:#b5b5b5;opacity:1}.griffin-home-transcript::-webkit-scrollbar{display:none}.griffin-chat-live-orb > *{position:relative!important;inset:auto!important;width:164px!important;height:40px!important}"}</style>
        <form onSubmit={submit}>
        <input className="griffin-home-glass-input" type="text" value={value} placeholder="Message Griffin" aria-label="Message Griffin (preview)" autoComplete="off"
            onChange={e => setValue(e.target.value)}
            style={{ position: "absolute", left: "36.2%", bottom: 62, width: "27.7%", height: 38,
                boxSizing: "border-box", padding: "0 8px", border: 0, borderRadius: 4,
                textAlign: "center", background: "transparent", color: "#f4f4f4",
                fontFamily: "Georgia, serif", fontSize: 20, pointerEvents: "auto" }} />
        {value.trim() && <button type="submit" aria-label="Send" title="Send" disabled={pending} style={{position:"absolute",right:"33.2%",bottom:60,width:38,height:38,border:0,borderRadius:"50%",pointerEvents:"auto",cursor:pending?"default":"pointer",background:"#dcefff",color:"#102438",display:"grid",placeItems:"center",opacity:pending?.55:1}}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5m-5 5 5-5 5 5"/></svg></button>}
        </form>
    </div>
}
addPropertyControls(GriffinHomePreviewControls, {
    headline: { type: ControlType.String, title: "Alternate headline", defaultValue: "What are we building today?" },
    animate: { type: ControlType.Boolean, title: "Animate greeting", defaultValue: true },
    previewConversation: { type: ControlType.Boolean, title: "Legacy sample chat", defaultValue: false, hidden: () => true },
    previewPending: { type: ControlType.Boolean, title: "Inspect Thinking indicator", defaultValue: false },
    thinkingOrb: { type: ControlType.ComponentInstance, title: "Thinking Orb" },
})
